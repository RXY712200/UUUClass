// uuu-class S.3 Linux encoded relay.
//
// TLS 1.3 mutual-auth ingest -> bounded queue -> official Linux RTC SDK publish.
// The relay never decodes or re-encodes video.
//
// Build: see scripts/build-s3-linux.sh.
// This file is Linux-only; it is not compiled on the Windows S.2 host.

#include <arpa/inet.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

#include <openssl/err.h>
#include <openssl/evp.h>
#include <openssl/ssl.h>
#include <openssl/x509.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "bytertc_engine.h"
#include "bytertc_room.h"
#include "bytertc_room_event_handler.h"
#include "rtc/bytertc_video_defines.h"
#include "rtc/bytertc_video_frame.h"
#include "s3_queue.h"
#include "s3_wire.h"

namespace {

struct Config {
    std::string app_id;
    std::string room_id;
    std::string publisher_user_id;
    std::string publisher_token;
    std::string tls_cert;
    std::string tls_key;
    std::string tls_ca;
    std::string allowed_client_cn;
    int port = 9443;
    int max_seconds = 60;
    size_t max_queue_frames = 120;
    size_t max_queue_bytes = 16 * 1024 * 1024;
};

std::string trim(std::string s) {
    const auto b = s.find_first_not_of(" \t\r\n");
    if (b == std::string::npos) return {};
    const auto e = s.find_last_not_of(" \t\r\n");
    return s.substr(b, e - b + 1);
}

bool load_config(const std::string& path, Config& c, std::string& error) {
    std::ifstream in(path);
    if (!in) { error = "config cannot be opened"; return false; }
    std::map<std::string, std::string> m;
    std::string line;
    while (std::getline(in, line)) {
        line = trim(line);
        if (line.empty() || line[0] == '#') continue;
        const auto eq = line.find('=');
        if (eq == std::string::npos) { error = "config line without ="; return false; }
        m[trim(line.substr(0, eq))] = trim(line.substr(eq + 1));
    }
    c.app_id = m["APP_ID"];
    c.room_id = m["ROOM_ID"];
    c.publisher_user_id = m["PUBLISHER_USER_ID"];
    c.publisher_token = m["PUBLISHER_TOKEN"];
    c.tls_cert = m["TLS_CERT"];
    c.tls_key = m["TLS_KEY"];
    c.tls_ca = m["TLS_CA"];
    c.allowed_client_cn = m["ALLOWED_CLIENT_CN"];
    if (m.count("PORT")) c.port = std::atoi(m["PORT"].c_str());
    if (m.count("MAX_SECONDS")) c.max_seconds = std::atoi(m["MAX_SECONDS"].c_str());
    if (m.count("MAX_QUEUE_FRAMES")) c.max_queue_frames = std::stoul(m["MAX_QUEUE_FRAMES"]);
    if (m.count("MAX_QUEUE_BYTES")) c.max_queue_bytes = std::stoul(m["MAX_QUEUE_BYTES"]);
    if (c.app_id.empty() || c.room_id.empty() || c.publisher_user_id.empty() ||
        c.publisher_token.empty() || c.tls_cert.empty() || c.tls_key.empty() ||
        c.tls_ca.empty() || c.allowed_client_cn.empty()) {
        error = "missing required config value";
        return false;
    }
    if (c.port <= 0 || c.port > 65535 || c.max_seconds < 5 || c.max_seconds > 60) {
        error = "invalid port or MAX_SECONDS";
        return false;
    }
    if (c.max_queue_frames == 0 || c.max_queue_frames > uuuclass::s3::kMaxQueueFrames ||
        c.max_queue_bytes == 0 || c.max_queue_bytes > 16 * 1024 * 1024) {
        error = "invalid queue cap (max frames 1..120, max bytes <=16 MiB)";
        return false;
    }
    return true;
}

std::array<uint8_t, 32> sha256(const uint8_t* data, size_t size) {
    std::array<uint8_t, 32> out{};
    EVP_MD_CTX* ctx = EVP_MD_CTX_new();
    unsigned int length = 0;
    if (ctx != nullptr && EVP_DigestInit_ex(ctx, EVP_sha256(), nullptr) == 1 &&
        EVP_DigestUpdate(ctx, data, size) == 1 &&
        EVP_DigestFinal_ex(ctx, out.data(), &length) == 1 && length == out.size()) {
        EVP_MD_CTX_free(ctx);
        return out;
    }
    if (ctx != nullptr) EVP_MD_CTX_free(ctx);
    return out;
}

class TlsPeer {
public:
    explicit TlsPeer(SSL* ssl) : ssl_(ssl) {}
    bool read_exact(uint8_t* data, size_t size) {
        size_t done = 0;
        while (done < size) {
            const int n = SSL_read(ssl_, data + done, static_cast<int>(size - done));
            if (n <= 0) return false;
            done += static_cast<size_t>(n);
        }
        return true;
    }
    bool send_all(const uint8_t* data, size_t size) {
        size_t done = 0;
        while (done < size) {
            const int n = SSL_write(ssl_, data + done, static_cast<int>(size - done));
            if (n <= 0) return false;
            done += static_cast<size_t>(n);
        }
        return true;
    }
    bool send_control(uuuclass::s3::FrameType type) {
        uuuclass::s3::Frame frame;
        frame.type = type;
        static const uint8_t empty = 0;
        frame.sha256 = sha256(&empty, 0);
        const auto bytes = uuuclass::s3::encode(frame);
        std::lock_guard<std::mutex> lock(mu_);
        return send_all(bytes.data(), bytes.size());
    }
private:
    SSL* ssl_;
    std::mutex mu_;
};

class EncoderEvents final : public bytertc::IExternalVideoEncoderEventHandler {
public:
    EncoderEvents() = default;
    void onStart(const char*, const bytertc::StreamInfo&) override { started_.store(true); }
    void onStop(const char*, const bytertc::StreamInfo&) override { started_.store(false); }
    void onRateUpdate(const char*, const bytertc::StreamInfo&, int32_t, bytertc::VideoRateInfo) override {}
    void onRequestKeyFrame(const char*, const bytertc::StreamInfo&, int32_t) override {
        keyframe_requested_.store(true);
    }
    void onActiveVideoLayer(const char*, const bytertc::StreamInfo&, int32_t, bool) override {}
    std::atomic<bool> started_{false};
    std::atomic<bool> keyframe_requested_{false};
};

class EngineEvents final : public bytertc::IRTCEngineEventHandler {
public:
    void onError(int code) override { error_.store(code); }
    void onWarning(int) override {}
    std::atomic<int> error_{0};
};

class RoomEvents final : public bytertc::IRTCRoomEventHandler {
public:
    void onRoomStateChanged(const char*, const char*, int state, const char*) override {
        state_.store(state);
    }
    std::atomic<int> state_{-1};
};

} // namespace

int main(int argc, char** argv) {
    std::string config_path;
    bool check_only = false;
    bool allow_live = false;
    bool offline_ingest = false;
    bool loopback_bind = false;
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "--config") == 0 && i + 1 < argc) config_path = argv[++i];
        else if (std::strcmp(argv[i], "--check") == 0) check_only = true;
        else if (std::strcmp(argv[i], "--allow-live") == 0) allow_live = true;
        else if (std::strcmp(argv[i], "--offline-ingest") == 0) offline_ingest = true;
        else if (std::strcmp(argv[i], "--loopback-bind") == 0) loopback_bind = true;
    }
    if (config_path.empty()) {
        std::cerr << "usage: s3_relay --config <path> [--check] [--allow-live]\n";
        return 2;
    }
    Config config;
    std::string error;
    if (!load_config(config_path, config, error)) {
        std::cerr << "config invalid: " << error << "\n";
        return 3;
    }
    if (check_only) {
        for (const auto& path : {config.tls_cert, config.tls_key, config.tls_ca}) {
            std::ifstream file(path);
            if (!file) { std::cerr << "check: missing TLS input file\n"; return 4; }
        }
        std::cout << "relay check: config and TLS files present; no socket or RTC initialization\n";
        return 0;
    }
    if (!offline_ingest) {
        const char* live = std::getenv("UUUCLASS_S3_LIVE");
        if (!allow_live || live == nullptr || std::strcmp(live, "1") != 0) {
            std::cerr << "live run refused: pass --allow-live and set UUUCLASS_S3_LIVE=1 exactly\n";
            return 4;
        }
    }
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(config.max_seconds);

    SSL_CTX* ctx = SSL_CTX_new(TLS_server_method());
    if (ctx == nullptr) { std::cerr << "SSL_CTX_new failed\n"; return 4; }
    SSL_CTX_set_min_proto_version(ctx, TLS1_3_VERSION);
    if (SSL_CTX_use_certificate_file(ctx, config.tls_cert.c_str(), SSL_FILETYPE_PEM) != 1 ||
        SSL_CTX_use_PrivateKey_file(ctx, config.tls_key.c_str(), SSL_FILETYPE_PEM) != 1 ||
        SSL_CTX_check_private_key(ctx) != 1 ||
        SSL_CTX_load_verify_locations(ctx, config.tls_ca.c_str(), nullptr) != 1) {
        std::cerr << "TLS certificate/key/CA load failed\n";
        SSL_CTX_free(ctx);
        return 5;
    }
    SSL_CTX_set_verify(ctx, SSL_VERIFY_PEER | SSL_VERIFY_FAIL_IF_NO_PEER_CERT, nullptr);

    const int listener = socket(AF_INET, SOCK_STREAM, 0);
    if (listener < 0) { std::cerr << "socket failed\n"; SSL_CTX_free(ctx); return 6; }
    int one = 1;
    setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl((offline_ingest || loopback_bind) ? INADDR_LOOPBACK : INADDR_ANY);
    addr.sin_port = htons(static_cast<uint16_t>(config.port));
    if (bind(listener, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 || listen(listener, 1) != 0) {
        std::cerr << "bind/listen failed\n";
        close(listener); SSL_CTX_free(ctx);
        return 7;
    }
    std::cout << "relay: listening on TLS port " << config.port << "\n";
    const auto remaining = std::chrono::duration_cast<std::chrono::milliseconds>(
        deadline - std::chrono::steady_clock::now()).count();
    if (remaining <= 0) { std::cerr << "accept deadline expired\n"; close(listener); SSL_CTX_free(ctx); return 8; }
    pollfd pfd{listener, POLLIN, 0};
    const int poll_status = poll(&pfd, 1, static_cast<int>(remaining));
    if (poll_status <= 0) { std::cerr << "accept timeout\n"; close(listener); SSL_CTX_free(ctx); return 8; }
    const int client = accept(listener, nullptr, nullptr);
    close(listener);
    if (client < 0) { std::cerr << "accept failed\n"; SSL_CTX_free(ctx); return 8; }
    if (std::chrono::steady_clock::now() >= deadline) {
        std::cerr << "deadline expired before TLS handshake\n"; close(client); SSL_CTX_free(ctx); return 8;
    }
    timeval tv{1, 0};
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

    SSL* ssl = SSL_new(ctx);
    SSL_set_fd(ssl, client);
    if (SSL_accept(ssl) != 1) {
        std::cerr << "TLS handshake failed\n";
        SSL_free(ssl); close(client); SSL_CTX_free(ctx);
        return 9;
    }
    X509* peer_cert = SSL_get_peer_certificate(ssl);
    if (peer_cert == nullptr) { std::cerr << "client certificate missing\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 10; }
    char cn[256]{};
    X509_NAME_get_text_by_NID(X509_get_subject_name(peer_cert), NID_commonName, cn, sizeof(cn));
    X509_free(peer_cert);
    if (config.allowed_client_cn != cn) {
        std::cerr << "client CN rejected\n";
        SSL_free(ssl); close(client); SSL_CTX_free(ctx);
        return 11;
    }
    TlsPeer peer(ssl);

    uuuclass::s3::Frame hello;
    std::vector<uint8_t> header(uuuclass::s3::kHeaderSize);
    if (!peer.read_exact(header.data(), header.size())) {
        std::cerr << "HELLO header read failed\n";
        SSL_free(ssl); close(client); SSL_CTX_free(ctx);
        return 12;
    }
    uint32_t hello_size = uuuclass::s3::read_u32(header.data() + 24);
    if (hello_size > uuuclass::s3::kMaxPayloadBytes) {
        std::cerr << "HELLO size invalid\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 13;
    }
    std::vector<uint8_t> hello_bytes(header.begin(), header.end());
    hello_bytes.resize(uuuclass::s3::kHeaderSize + hello_size);
    if (hello_size > 0 && !peer.read_exact(hello_bytes.data() + uuuclass::s3::kHeaderSize, hello_size)) {
        std::cerr << "HELLO payload read failed\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 14;
    }
    const auto hello_result = uuuclass::s3::decode(hello_bytes.data(), hello_bytes.size(), hello);
    if (!hello_result.ok || hello.type != uuuclass::s3::FrameType::Hello || hello.payload.size() != 16 ||
        sha256(hello.payload.data(), hello.payload.size()) != hello.sha256 ||
        uuuclass::s3::read_u32(hello.payload.data()) != 1920 ||
        uuuclass::s3::read_u32(hello.payload.data() + 4) != 1080 ||
        uuuclass::s3::read_u32(hello.payload.data() + 8) != 15 ||
        uuuclass::s3::read_u32(hello.payload.data() + 12) != 1) {
        std::cerr << "HELLO invalid\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 15;
    }

    if (offline_ingest) {
        if (!peer.send_control(uuuclass::s3::FrameType::Ready)) {
            std::cerr << "offline READY send failed\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 22;
        }
        std::cout << "relay offline: READY\n";
        uint64_t last_sequence = 0;
        int64_t last_timestamp = -1;
        bool synchronized = false;
        uint64_t videos = 0, idrs = 0;
        bool stopped = false;
        bool failed = false;
        while (std::chrono::steady_clock::now() < deadline) {
            if (!peer.read_exact(header.data(), header.size())) { std::cerr << "offline ingest read failed\n"; failed = true; break; }
            const uint32_t size = uuuclass::s3::read_u32(header.data() + 24);
            if (size > uuuclass::s3::kMaxPayloadBytes) { std::cerr << "offline oversize\n"; failed = true; break; }
            std::vector<uint8_t> bytes(header.begin(), header.end());
            bytes.resize(uuuclass::s3::kHeaderSize + size);
            if (!peer.read_exact(bytes.data() + uuuclass::s3::kHeaderSize, size)) { std::cerr << "offline truncated\n"; failed = true; break; }
            uuuclass::s3::Frame frame;
            const auto parsed = uuuclass::s3::decode(bytes.data(), bytes.size(), frame);
            if (!parsed.ok) { std::cerr << "offline decode: " << parsed.error << "\n"; failed = true; break; }
            if (frame.type == uuuclass::s3::FrameType::Stop) { stopped = true; std::cout << "relay offline: videos=" << videos << " idr=" << idrs << "\n"; break; }
            if (frame.type != uuuclass::s3::FrameType::Video) { std::cerr << "offline unexpected type\n"; failed = true; break; }
            if (frame.sequence <= last_sequence || frame.timestamp_us <= last_timestamp) { std::cerr << "offline non-monotonic\n"; failed = true; break; }
            if (sha256(frame.payload.data(), frame.payload.size()) != frame.sha256) { std::cerr << "offline hash mismatch\n"; failed = true; break; }
            std::string au_error;
            bool idr = false, sps = false, pps = false;
            if (!uuuclass::s3::validate_video_payload(frame.payload, au_error, idr, sps, pps)) { std::cerr << "offline AU: " << au_error << "\n"; failed = true; break; }
            if (idr && (!sps || !pps)) { std::cerr << "offline IDR missing SPS/PPS\n"; failed = true; break; }
            if (!idr && !synchronized) { std::cerr << "offline inter before IDR\n"; failed = true; break; }
            if (idr) { synchronized = true; ++idrs; }
            last_sequence = frame.sequence;
            last_timestamp = frame.timestamp_us;
            ++videos;
        }
        SSL_shutdown(ssl); SSL_free(ssl); close(client); SSL_CTX_free(ctx);
        return (!failed && stopped && videos > 0) ? 0 : 24;
    }

    bytertc::EngineConfig engine_config;
    engine_config.app_id = config.app_id.c_str();
    EngineEvents engine_events;
    EncoderEvents encoder_events;
    bytertc::IRTCEngine* engine = bytertc::IRTCEngine::createRTCEngine(engine_config, &engine_events);
    if (engine == nullptr) { std::cerr << "createRTCEngine failed\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 16; }
    if (engine->setVideoSourceType(bytertc::kVideoSourceTypeEncodedWithoutAutoSimulcast) != 0 ||
        engine->setExternalVideoEncoderEventHandler(&encoder_events) != 0) {
        std::cerr << "encoded source setup failed\n";
        engine->destroyRTCEngine(); SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 17;
    }
    bytertc::IRTCRoom* room = engine->createRTCRoom(config.room_id.c_str());
    if (room == nullptr) { std::cerr << "createRTCRoom failed\n"; engine->destroyRTCEngine(); SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 18; }
    RoomEvents room_events;
    room->setRTCRoomEventHandler(&room_events);
    bytertc::UserInfo user{config.publisher_user_id.c_str(), nullptr};
    bytertc::RTCRoomConfig room_config;
    room_config.is_auto_publish_audio = false;
    room_config.is_auto_publish_video = true;
    room_config.is_auto_subscribe_audio = false;
    room_config.is_auto_subscribe_video = false;
    if (room->joinRoom(config.publisher_token.c_str(), user, true, room_config) != 0) {
        std::cerr << "joinRoom failed\n";
        room->leaveRoom(); engine->destroyRTCEngine(); SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 19;
    }
    if (room->publishStreamVideo(true) != 0) {
        std::cerr << "publishStreamVideo(true) failed\n";
        room->leaveRoom(); engine->destroyRTCEngine(); SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 20;
    }
    const auto start_deadline = std::min(deadline, std::chrono::steady_clock::now() + std::chrono::seconds(10));
    while (!encoder_events.started_.load() && std::chrono::steady_clock::now() < start_deadline &&
           room_events.state_.load() > -2 && engine_events.error_.load() == 0) {
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
    }
    if (!encoder_events.started_.load()) {
        std::cerr << "encoded onStart timeout\n";
        room->publishStreamVideo(false); room->leaveRoom(); engine->destroyRTCEngine();
        SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 21;
    }
    if (!peer.send_control(uuuclass::s3::FrameType::Ready)) {
        std::cerr << "READY send failed\n";
        room->publishStreamVideo(false); room->leaveRoom(); engine->destroyRTCEngine();
        SSL_free(ssl); close(client); SSL_CTX_free(ctx); return 22;
    }
    std::cout << "relay: READY\n";

    uuuclass::s3::BoundedQueue queue(config.max_queue_frames, config.max_queue_bytes);
    std::atomic<bool> stopping{false};
    std::atomic<uint64_t> pushed{0};
    std::atomic<uint64_t> hash_mismatch{0};
    std::atomic<int> push_error{0};

    std::thread writer([&]() {
        while (!stopping.load() && push_error.load() == 0 && std::chrono::steady_clock::now() < deadline) {
            uuuclass::s3::Frame frame;
            if (!queue.pop(frame)) {
                std::this_thread::sleep_for(std::chrono::milliseconds(2));
                continue;
            }
            const auto check = sha256(frame.payload.data(), frame.payload.size());
            if (check != frame.sha256) { hash_mismatch.fetch_add(1); push_error.store(1); break; }
            auto* owned = new uint8_t[frame.payload.size()];
            std::memcpy(owned, frame.payload.data(), frame.payload.size());
            bytertc::EncodedVideoFrameBuilder builder;
            builder.codec_type = bytertc::kVideoCodecTypeH264;
            builder.picture_type = (frame.flags & uuuclass::s3::kFlagIdr) ? bytertc::kVideoPictureTypeI : bytertc::kVideoPictureTypeP;
            builder.rotation = bytertc::kVideoRotation0;
            builder.data = owned;
            builder.size = static_cast<int>(frame.payload.size());
            builder.width = 1920;
            builder.height = 1080;
            builder.timestamp_us = frame.timestamp_us;
            builder.timestamp_dts_us = frame.timestamp_us;
            builder.memory_deleter = [](uint8_t* data, int, void*) -> int { delete[] data; return 0; };
            bytertc::IEncodedVideoFrame* encoded = bytertc::buildEncodedVideoFrame(builder);
            if (encoded == nullptr) { delete[] owned; push_error.store(2); break; }
            const int status = engine->pushExternalEncodedVideoFrame(0, encoded);
            encoded->release();
            if (status != 0) { push_error.store(3); break; }
            pushed.fetch_add(1);
        }
    });

    uint64_t last_sequence = 0;
    int64_t last_timestamp = -1;
    bool got_video = false;
    bool ingest_error = false;
    bool synchronized = false;
    bool keyframe_request_sent = false;
    while (!stopping.load() && push_error.load() == 0 && std::chrono::steady_clock::now() < deadline &&
           room_events.state_.load() > -2 && engine_events.error_.load() == 0) {
        if (!peer.read_exact(header.data(), header.size())) { ingest_error = true; break; }
        if (std::memcmp(header.data(), uuuclass::s3::kMagic.data(), 4) != 0) { std::cerr << "bad ingest magic\n"; ingest_error = true; break; }
        const uint32_t size = uuuclass::s3::read_u32(header.data() + 24);
        if (size > uuuclass::s3::kMaxPayloadBytes) { std::cerr << "ingest payload too large\n"; ingest_error = true; break; }
        std::vector<uint8_t> bytes(header.begin(), header.end());
        bytes.resize(uuuclass::s3::kHeaderSize + size);
        if (!peer.read_exact(bytes.data() + uuuclass::s3::kHeaderSize, size)) { std::cerr << "truncated ingest payload\n"; ingest_error = true; break; }
        uuuclass::s3::Frame frame;
        const auto parsed = uuuclass::s3::decode(bytes.data(), bytes.size(), frame);
        if (!parsed.ok) { std::cerr << "ingest decode failed: " << parsed.error << "\n"; ingest_error = true; break; }
        if (frame.type == uuuclass::s3::FrameType::Stop) break;
        if (frame.type != uuuclass::s3::FrameType::Video) { std::cerr << "unexpected ingest type\n"; ingest_error = true; break; }
        if (frame.sequence <= last_sequence || frame.timestamp_us <= last_timestamp) {
            std::cerr << "non-monotonic ingest sequence/timestamp\n"; ingest_error = true; break;
        }
        if (sha256(frame.payload.data(), frame.payload.size()) != frame.sha256) {
            std::cerr << "ingest SHA256 mismatch\n"; ingest_error = true; break;
        }
        std::string au_error;
        bool idr = false, sps = false, pps = false;
        if (!uuuclass::s3::validate_video_payload(frame.payload, au_error, idr, sps, pps)) {
            std::cerr << "invalid video access unit: " << au_error << "\n"; ingest_error = true; break;
        }
        if (idr && (!sps || !pps)) {
            std::cerr << "IDR access unit is missing SPS/PPS\n"; ingest_error = true; break;
        }
        if (!idr && !synchronized) {
            std::cerr << "inter access unit received before IDR/SPS/PPS synchronization\n"; ingest_error = true; break;
        }
        if (idr) synchronized = true;
        if (idr != ((frame.flags & uuuclass::s3::kFlagIdr) != 0) ||
            sps != ((frame.flags & uuuclass::s3::kFlagSps) != 0) ||
            pps != ((frame.flags & uuuclass::s3::kFlagPps) != 0)) {
            std::cerr << "ingest flags do not match NALs\n"; ingest_error = true; break;
        }
        last_sequence = frame.sequence;
        last_timestamp = frame.timestamp_us;
        got_video = true;
        if (!queue.push(std::move(frame), au_error)) {
            std::cerr << "queue reject: " << au_error << "\n";
            ingest_error = true;
            peer.send_control(uuuclass::s3::FrameType::KeyframeRequest);
            break;
        }
        const bool need_key = encoder_events.keyframe_requested_.exchange(false) || queue.needs_keyframe();
        if (need_key && !keyframe_request_sent) {
            if (!peer.send_control(uuuclass::s3::FrameType::KeyframeRequest)) {
                std::cerr << "keyframe request send failed\n";
                ingest_error = true;
                break;
            }
            keyframe_request_sent = true;
        } else if (!need_key) {
            keyframe_request_sent = false;
        }
    }

    stopping.store(true);
    writer.join();
    const int final_room_state = room_events.state_.load();
    room->publishStreamVideo(false);
    room->leaveRoom();
    engine->setExternalVideoEncoderEventHandler(nullptr);
    engine->destroyRTCEngine();
    SSL_shutdown(ssl);
    SSL_free(ssl);
    close(client);
    SSL_CTX_free(ctx);

    std::cout << "relay: pushed=" << pushed.load() << " dropped=" << queue.dropped_frames()
              << " hash_mismatch=" << hash_mismatch.load()
              << " push_error=" << push_error.load() << " room_state=" << final_room_state
              << " got_video=" << got_video << "\n";
    if (!got_video || pushed.load() < 30 || push_error.load() != 0 ||
        hash_mismatch.load() != 0 || final_room_state != 0 || ingest_error) return 23;
    return 0;
}
