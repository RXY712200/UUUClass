// S.4 native worker: one documented RTC publisher per process.
// Offline mode (--offline) does not initialize the SDK or join a room; it reads
// one S.3 wire frame at a time from stdin, recomputes SHA-256, validates the
// access unit and emits an exact ACK line. Live mode uses ordinary
// createRTCEngine/destroyRTCEngine and one room publisher.

#include <openssl/evp.h>

#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <map>
#include <string>
#include <thread>
#include <vector>

#ifndef UUUCLASS_NO_SDK
#include "bytertc_engine.h"
#include "bytertc_room_event_handler.h"
#include "rtc/bytertc_video_defines.h"
#include "rtc/bytertc_video_frame.h"
#endif
#include "s3_wire.h"
#ifdef __linux__
#include <sys/prctl.h>
#include <unistd.h>
#include <signal.h>
#endif

namespace {
struct Config { std::string app_id, room_id, user_id, token; int max_seconds = 0; int budget_minutes = 0; };
std::string trim(std::string s) {
    const auto b = s.find_first_not_of(" \t\r\n");
    if (b == std::string::npos) return {};
    const auto e = s.find_last_not_of(" \t\r\n");
    return s.substr(b, e - b + 1);
}
bool load_config(const std::string& path, Config& c) {
    std::ifstream in(path);
    std::map<std::string, std::string> m;
    std::string line;
    while (std::getline(in, line)) {
        line = trim(line);
        if (line.empty() || line[0] == '#') continue;
        const auto eq = line.find('=');
        if (eq != std::string::npos) m[trim(line.substr(0, eq))] = trim(line.substr(eq + 1));
    }
    c.app_id = m["APP_ID"]; c.room_id = m["ROOM_ID"];
    c.user_id = m["PUBLISHER_USER_ID"]; c.token = m["PUBLISHER_TOKEN"];
    if (!m["MAX_SECONDS"].empty()) c.max_seconds = std::atoi(m["MAX_SECONDS"].c_str());
    if (!m["BUDGET_PARTICIPANT_MINUTES"].empty()) c.budget_minutes = std::atoi(m["BUDGET_PARTICIPANT_MINUTES"].c_str());
    return !c.app_id.empty() && !c.room_id.empty() && !c.user_id.empty() && !c.token.empty();
}
std::array<uint8_t, 32> sha256(const uint8_t* data, size_t size) {
    std::array<uint8_t, 32> out{};
    EVP_MD_CTX* ctx = EVP_MD_CTX_new();
    unsigned int len = 0;
    if (ctx && EVP_DigestInit_ex(ctx, EVP_sha256(), nullptr) == 1 &&
        EVP_DigestUpdate(ctx, data, size) == 1 &&
        EVP_DigestFinal_ex(ctx, out.data(), &len) == 1) {
        EVP_MD_CTX_free(ctx);
        return out;
    }
    if (ctx) EVP_MD_CTX_free(ctx);
    return out;
}
std::string hex(const std::array<uint8_t, 32>& h) {
    static const char* digits = "0123456789abcdef";
    std::string s;
    for (auto b : h) { s += digits[b >> 4]; s += digits[b & 15]; }
    return s;
}
bool read_exact(uint8_t* data, size_t size) {
    size_t done = 0;
    while (done < size) {
        std::cin.read(reinterpret_cast<char*>(data + done), static_cast<std::streamsize>(size - done));
        const auto n = std::cin.gcount();
        if (n <= 0) return false;
        done += static_cast<size_t>(n);
    }
    return true;
}
#ifndef UUUCLASS_NO_SDK
class EngineEvents final : public bytertc::IRTCEngineEventHandler {
public:
    void onError(int code) override { error_.store(code); std::cerr << "worker engine_error=" << code << "\n"; }
    void onWarning(int) override {}
    std::atomic<int> error_{0};
};
class RoomEvents final : public bytertc::IRTCRoomEventHandler {
public:
    void onRoomStateChangedWithReason(const char*, const char*, bytertc::RoomState state, bytertc::RoomStateChangeReason) override {
        room_state_.store(static_cast<int>(state));
    }
    std::atomic<int> room_state_{-1};
};
class EncoderEvents final : public bytertc::IExternalVideoEncoderEventHandler {
public:
    void onStart(const char*, const bytertc::StreamInfo&) override { started_.store(true); }
    void onStop(const char*, const bytertc::StreamInfo&) override { started_.store(false); }
    void onRateUpdate(const char*, const bytertc::StreamInfo&, int32_t, bytertc::VideoRateInfo) override {}
    void onRequestKeyFrame(const char*, const bytertc::StreamInfo&, int32_t) override { keyframe_.store(true); }
    void onActiveVideoLayer(const char*, const bytertc::StreamInfo&, int32_t, bool) override {}
    std::atomic<bool> started_{false};
    std::atomic<bool> keyframe_{false};
};
#endif
} // namespace

int main(int argc, char** argv) {
    bool live = false;
    bool allow_live = false;
    std::string worker_id, config_path;
    int delay_ms = 0;
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "--offline") == 0) live = false;
        else if (std::strcmp(argv[i], "--live") == 0) live = true;
        else if (std::strcmp(argv[i], "--allow-live") == 0) allow_live = true;
        else if (std::strcmp(argv[i], "--id") == 0 && i + 1 < argc) worker_id = argv[++i];
        else if (std::strcmp(argv[i], "--config") == 0 && i + 1 < argc) config_path = argv[++i];
        else if (std::strcmp(argv[i], "--delay-ms") == 0 && i + 1 < argc) delay_ms = std::atoi(argv[++i]);
    }
    if (worker_id.empty()) { std::cerr << "worker id required\n"; return 2; }

#ifdef __linux__
    prctl(PR_SET_PDEATHSIG, SIGKILL);
    if (getppid()==1) return 126;
#endif
#ifdef UUUCLASS_NO_SDK
    if (live) { std::cerr << "SDK-free worker hard rejects live\n"; return 3; }
#else
    Config config;
    bytertc::IRTCEngine* engine = nullptr;
    bytertc::IRTCRoom* room = nullptr;
    EngineEvents engine_events;
    EncoderEvents encoder_events;
    RoomEvents room_events;
    auto live_started = std::chrono::steady_clock::now();
    if (live) {
        const char* env = std::getenv("UUUCLASS_S4_LIVE");
        if (!allow_live || !env || std::string(env) != "1") { std::cerr << "live requires --allow-live and UUUCLASS_S4_LIVE=1\n"; return 3; }
        if (config_path.empty() || !load_config(config_path, config)) { std::cerr << "live config invalid\n"; return 3; }
        const bool formal = std::getenv("UUUCLASS_FORMAL") && std::string(std::getenv("UUUCLASS_FORMAL")) == "1";
        int max_seconds = formal ? std::atoi(std::getenv("UUUCLASS_FORMAL_MAX_SECONDS") ? std::getenv("UUUCLASS_FORMAL_MAX_SECONDS") : "3600") : 60;
        int max_budget = formal ? std::atoi(std::getenv("UUUCLASS_FORMAL_MAX_BUDGET_PER_APP") ? std::getenv("UUUCLASS_FORMAL_MAX_BUDGET_PER_APP") : "100000") : 8;
        if (config.max_seconds <= 0 || config.max_seconds > max_seconds || config.budget_minutes <= 0 || config.budget_minutes > max_budget) {
            std::cerr << "live budget gate failed\n"; return 3;
        }
        bytertc::EngineConfig ec;
        ec.app_id = config.app_id.c_str();
        engine = bytertc::IRTCEngine::createRTCEngine(ec, &engine_events);
        if (!engine) { std::cerr << "createRTCEngine failed\n"; return 4; }
        if (engine->setVideoSourceType(bytertc::kVideoSourceTypeEncodedWithoutAutoSimulcast) != 0 ||
            engine->setExternalVideoEncoderEventHandler(&encoder_events) != 0) {
            engine->destroyRTCEngine(); return 5;
        }
        room = engine->createRTCRoom(config.room_id.c_str());
        if (!room) { engine->destroyRTCEngine(); return 6; }
        room->setRTCRoomEventHandler(&room_events);
        bytertc::UserInfo user{config.user_id.c_str(), nullptr};
        bytertc::RTCRoomConfig rc;
        rc.is_auto_publish_audio = false; rc.is_auto_publish_video = true;
        rc.is_auto_subscribe_audio = false; rc.is_auto_subscribe_video = false;
        if (room->joinRoom(config.token.c_str(), user, true, rc) != 0) {
            room->leaveRoom(); engine->destroyRTCEngine(); return 7;
        }
        if (room->publishStreamVideo(true) != 0) {
            room->leaveRoom(); engine->destroyRTCEngine(); return 8;
        }
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
        while ((room_events.room_state_.load() != 0 || !encoder_events.started_.load()) &&
               std::chrono::steady_clock::now() < deadline && engine_events.error_.load() == 0) {
            std::this_thread::sleep_for(std::chrono::milliseconds(20));
        }
        if (room_events.room_state_.load() != 0 || !encoder_events.started_.load() || engine_events.error_.load() != 0) {
            std::cerr << "worker live readiness failed room_state=" << room_events.room_state_.load()
                      << " encoder=" << encoder_events.started_.load()
                      << " engine_error=" << engine_events.error_.load() << "\n";
            room->leaveRoom(); engine->destroyRTCEngine(); return 9;
        }
    }
    #endif
    std::cout << "READY " << worker_id << "\n" << std::flush;

    uint64_t last_sequence = 0;
    bool synchronized = false;
    bool stop_received = false;
    bool live_timeout = false;
    std::array<uint8_t, uuuclass::s3::kHeaderSize> header{};
    int pushed = 0;
    while (read_exact(header.data(), header.size())) {
        const uint32_t size = uuuclass::s3::read_u32(header.data() + 24);
        if (size > uuuclass::s3::kMaxPayloadBytes) { std::cerr << "worker oversize\n"; break; }
        std::vector<uint8_t> bytes(header.begin(), header.end());
        bytes.resize(uuuclass::s3::kHeaderSize + size);
        if (size && !read_exact(bytes.data() + uuuclass::s3::kHeaderSize, size)) break;
        uuuclass::s3::Frame frame;
        const auto parsed = uuuclass::s3::decode(bytes.data(), bytes.size(), frame);
        if (!parsed.ok) { std::cerr << "worker decode: " << parsed.error << "\n"; break; }
        if (frame.type == uuuclass::s3::FrameType::Stop) { stop_received = true; break; }
        if (frame.type != uuuclass::s3::FrameType::Video) break;
        #ifndef UUUCLASS_NO_SDK
        if (live && room_events.room_state_.load()!=0) { std::cerr << "worker room no longer ready\n";break; }
        if (live && std::chrono::steady_clock::now() - live_started > std::chrono::seconds(config.max_seconds)) {
            std::cerr << "worker live budget exceeded\n"; live_timeout = true; break;
        }
        #endif
        if (frame.sequence <= last_sequence) { std::cerr << "worker sequence\n"; break; }
        const auto digest = sha256(frame.payload.data(), frame.payload.size());
        if (digest != frame.sha256) { std::cerr << "worker hash mismatch\n"; break; }
        std::string au_error;
        bool idr = false, sps = false, pps = false;
        if (!uuuclass::s3::validate_video_payload(frame.payload, au_error, idr, sps, pps)) break;
        if (idr && (!sps || !pps)) break;
        if (!idr && !synchronized) break;
        if (idr) synchronized = true;
        #ifndef UUUCLASS_NO_SDK
        if (live) {
            auto* owned = new uint8_t[frame.payload.size()];
            std::memcpy(owned, frame.payload.data(), frame.payload.size());
            bytertc::EncodedVideoFrameBuilder b;
            b.codec_type = bytertc::kVideoCodecTypeH264;
            b.picture_type = idr ? bytertc::kVideoPictureTypeI : bytertc::kVideoPictureTypeP;
            b.rotation = bytertc::kVideoRotation0;
            b.data = owned; b.size = static_cast<int>(frame.payload.size());
            b.width = 1920; b.height = 1080;
            b.timestamp_us = frame.timestamp_us; b.timestamp_dts_us = frame.timestamp_us;
            b.memory_deleter = [](uint8_t* d, int, void*) { delete[] d; return 0; };
            auto* encoded = bytertc::buildEncodedVideoFrame(b);
            if (!encoded) { delete[] owned; break; }
            if (engine->pushExternalEncodedVideoFrame(0, encoded) != 0) { encoded->release(); break; }
            encoded->release();
        }
        #endif
        last_sequence = frame.sequence;
        if (delay_ms > 0) std::this_thread::sleep_for(std::chrono::milliseconds(delay_ms));
        pushed++;
        std::cout << "ACK " << frame.sequence << " " << hex(digest) << "\n" << std::flush;
        #ifndef UUUCLASS_NO_SDK
        if (live && encoder_events.keyframe_.exchange(false)) std::cout << "KEYFRAME\n" << std::flush;
        #endif
    }
    #ifndef UUUCLASS_NO_SDK
    bool leave_confirmed=!live;
    if (room) {
        room->publishStreamVideo(false);room->leaveRoom();
        const auto leave_deadline=std::chrono::steady_clock::now()+std::chrono::seconds(1);
        while(room_events.room_state_.load()!=2 && std::chrono::steady_clock::now()<leave_deadline)
            std::this_thread::sleep_for(std::chrono::milliseconds(10));
        leave_confirmed=room_events.room_state_.load()==2;
    }
    if (engine) { engine->setExternalVideoEncoderEventHandler(nullptr); engine->destroyRTCEngine(); }
    if (engine_events.error_.load() != 0 || !leave_confirmed) return 10;
    #endif
    std::cerr << "worker " << worker_id << " pushed=" << pushed << "\n";
    if (live_timeout || !stop_received) return 10;
    return 0;
}
