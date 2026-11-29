// uuu-class S.2 one-application RTC harness.
//
// Offline roles:
//   s2_rtc_probe.exe --check --config <path>   parse and validate local config only
//
// Live roles (require --allow-live and UUUCLASS_S2_LIVE=1):
//   s2_rtc_probe.exe --publisher --config <path> --fixture <annex-b.h264>
//   s2_rtc_probe.exe --receiver  --config <path> --output <received.h264>
//
// The live path joins one room with one temporary token per role. It is bounded
// by MAX_SECONDS (<= 60) and exits after one finite run. It never prints AppId,
// token, room/user identifiers or frame data.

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
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include "bytertc_engine.h"
#include "bytertc_room_event_handler.h"
#include "rtc/bytertc_video_defines.h"
#include "rtc/bytertc_video_frame.h"

namespace {

struct Config {
    std::string app_id;
    std::string room_id;
    std::string publisher_user_id;
    std::string publisher_token;
    std::string subscriber_user_id;
    std::string subscriber_token;
    int max_seconds = 60;
};

std::string trim(std::string value) {
    const auto begin = value.find_first_not_of(" \t\r\n");
    if (begin == std::string::npos) return {};
    const auto end = value.find_last_not_of(" \t\r\n");
    return value.substr(begin, end - begin + 1);
}

std::string redact_present(const std::string& value) {
    return value.empty() ? "missing" : "present";
}

bool load_config(const std::string& path, Config& config, std::string& error) {
    std::ifstream input(path);
    if (!input) {
        error = "config file cannot be opened";
        return false;
    }
    std::map<std::string, std::string> values;
    std::string line;
    int line_number = 0;
    while (std::getline(input, line)) {
        ++line_number;
        line = trim(line);
        if (line.empty() || line[0] == '#') continue;
        const auto equals = line.find('=');
        if (equals == std::string::npos) {
            error = "config line " + std::to_string(line_number) + " has no '='";
            return false;
        }
        const std::string key = trim(line.substr(0, equals));
        const std::string value = trim(line.substr(equals + 1));
        if (key.empty()) {
            error = "config line " + std::to_string(line_number) + " has empty key";
            return false;
        }
        values[key] = value;
    }
    config.app_id = values["APP_ID"];
    config.room_id = values["ROOM_ID"];
    config.publisher_user_id = values["PUBLISHER_USER_ID"];
    config.publisher_token = values["PUBLISHER_TOKEN"];
    config.subscriber_user_id = values["SUBSCRIBER_USER_ID"];
    config.subscriber_token = values["SUBSCRIBER_TOKEN"];
    if (values.count("MAX_SECONDS")) {
        char* end = nullptr;
        const long parsed = std::strtol(values["MAX_SECONDS"].c_str(), &end, 10);
        if (end == nullptr || *end != '\0' || parsed < 5 || parsed > 60) {
            error = "MAX_SECONDS must be an integer in [5,60]";
            return false;
        }
        config.max_seconds = static_cast<int>(parsed);
    }
    if (config.app_id.empty() || config.room_id.empty() ||
        config.publisher_user_id.empty() || config.publisher_token.empty() ||
        config.subscriber_user_id.empty() || config.subscriber_token.empty()) {
        error = "one or more required keys are missing or empty";
        return false;
    }
    if (config.app_id.find("REPLACE_ME") != std::string::npos ||
        config.publisher_token.find("REPLACE_ME") != std::string::npos ||
        config.subscriber_token.find("REPLACE_ME") != std::string::npos) {
        error = "placeholder values are still present";
        return false;
    }
    if (config.publisher_user_id == config.subscriber_user_id) {
        error = "publisher and subscriber user IDs must differ";
        return false;
    }
    if (config.app_id == "UUUCLASS01") {
        error = "APP_ID must be the actual application identifier, not the application name UUUCLASS01";
        return false;
    }
    return true;
}

struct AccessUnit {
    std::vector<uint8_t> bytes;
    bool idr = false;
    bool sps = false;
    bool pps = false;
    bool vcl = false;
};

struct NalRange {
    size_t begin;
    size_t end;
    int type;
};

std::vector<NalRange> find_nals(const std::vector<uint8_t>& data) {
    std::vector<NalRange> ranges;
    size_t i = 0;
    while (i + 3 < data.size()) {
        size_t header = 0;
        if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) {
            header = i + 4;
        } else if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1) {
            header = i + 3;
        } else {
            ++i;
            continue;
        }
        if (header >= data.size()) break;
        ranges.push_back({i, data.size(), data[header] & 0x1f});
        i = header + 1;
    }
    for (size_t index = 1; index < ranges.size(); ++index) {
        ranges[index - 1].end = ranges[index].begin;
    }
    return ranges;
}

bool build_access_units(const std::vector<uint8_t>& data, std::vector<AccessUnit>& units, std::string& error) {
    const auto nals = find_nals(data);
    if (nals.empty()) {
        error = "no Annex-B NAL units";
        return false;
    }
    bool saw_aud = false;
    AccessUnit current;
    auto finish = [&]() {
        if (!current.bytes.empty()) {
            units.push_back(std::move(current));
            current = AccessUnit{};
        }
    };
    for (const auto& nal : nals) {
        if (nal.type == 9) {
            saw_aud = true;
            // Keep leading SPS/PPS in the first access unit; only finalize an
            // access unit that already contains a VCL slice.
            if (current.vcl) finish();
        }
        current.bytes.insert(current.bytes.end(), data.begin() + nal.begin, data.begin() + nal.end);
        if (nal.type == 5) current.idr = true;
        if (nal.type == 7) current.sps = true;
        if (nal.type == 8) current.pps = true;
        if (nal.type == 1 || nal.type == 5) current.vcl = true;
    }
    finish();
    if (!saw_aud) {
        error = "fixture has no access-unit delimiter (AUD NAL type 9); refusing to split every NAL as a frame";
        return false;
    }
    if (units.empty()) {
        error = "no access units";
        return false;
    }
    size_t idr_count = 0;
    for (const auto& unit : units) {
        if (!unit.vcl) {
            error = "access unit has no VCL slice";
            return false;
        }
        if (unit.idr) ++idr_count;
    }
    if (!units.front().sps || !units.front().pps || !units.front().idr) {
        error = "first access unit must contain SPS, PPS and an IDR slice";
        return false;
    }
    if (idr_count == 0) {
        error = "fixture has no IDR access unit";
        return false;
    }
    return true;
}

class EngineEvents final : public bytertc::IRTCEngineEventHandler {
public:
    void onError(int code) override {
        last_error.store(code);
        std::cerr << "engine error code=" << code << "\n";
    }
    void onWarning(int code) override { std::cerr << "engine warning code=" << code << "\n"; }
    std::atomic<int> last_error{0};
};

class EncoderEvents final : public bytertc::IExternalVideoEncoderEventHandler {
public:
    void onStart(const char* stream_id, const bytertc::StreamInfo&) override {
        (void)stream_id;
        started.store(true);
        std::cout << "publisher: encoded stream start\n";
    }
    void onStop(const char* stream_id, const bytertc::StreamInfo&) override {
        (void)stream_id;
        started.store(false);
        std::cout << "publisher: encoded stream stop\n";
    }
    void onRateUpdate(const char* stream_id, const bytertc::StreamInfo&,
                      int32_t video_index, bytertc::VideoRateInfo) override {
        (void)stream_id;
        (void)video_index;
    }
    void onRequestKeyFrame(const char* stream_id, const bytertc::StreamInfo&,
                           int32_t video_index) override {
        (void)stream_id;
        (void)video_index;
        key_frame_requested.store(true);
        std::cout << "publisher: keyframe requested\n";
    }
    void onActiveVideoLayer(const char* stream_id, const bytertc::StreamInfo&,
                            int32_t video_index, bool active) override {
        (void)stream_id;
        (void)video_index;
        (void)active;
    }
    std::atomic<bool> started{false};
    std::atomic<bool> key_frame_requested{false};
};

class RoomEvents final : public bytertc::IRTCRoomEventHandler {
public:
    RoomEvents(bytertc::IRTCEngine* engine, std::atomic<int>* state, std::atomic<bool>* setup_failed)
        : engine_(engine), state_(state), setup_failed_(setup_failed) {}
    void onRoomStateChanged(const char* room_id, const char* uid, int state, const char*) override {
        (void)room_id;
        (void)uid;
        state_->store(state);
        std::cout << "room: state=" << state << "\n";
    }
    void onUserPublishStreamVideo(const char* stream_id, const bytertc::StreamInfo&, bool is_publish) override {
        if (stream_id == nullptr || !is_publish || configured_.exchange(true)) return;
        const int status = engine_->setVideoDecoderConfig(stream_id, bytertc::kVideoDecoderConfigEncode);
        if (status != 0) {
            std::cerr << "receiver: setVideoDecoderConfig failed status=" << status << "\n";
            setup_failed_->store(true);
            return;
        }
        const int key_status = engine_->requestRemoteVideoKeyFrame(stream_id);
        if (key_status != 0) {
            std::cerr << "receiver: requestRemoteVideoKeyFrame failed status=" << key_status << "\n";
            setup_failed_->store(true);
            return;
        }
        std::cout << "receiver: remote encoded stream configured\n";
    }
private:
    bytertc::IRTCEngine* engine_;
    std::atomic<int>* state_;
    std::atomic<bool>* setup_failed_;
    std::atomic<bool> configured_{false};
};

class EncodedObserver final : public bytertc::IRemoteEncodedVideoFrameObserver {
public:
    EncodedObserver(std::ofstream* output, std::atomic<int>* frames)
        : output_(output), frames_(frames) {}
    void onRemoteEncodedVideoFrame(const char* stream_id,
                                   const bytertc::StreamInfo&,
                                   const bytertc::IEncodedVideoFrame& frame) override {
        if (stream_id == nullptr || output_ == nullptr) return;
        const int size = frame.dataSize();
        if (size > 0 && frame.data() != nullptr) {
            output_->write(reinterpret_cast<const char*>(frame.data()), size);
            frames_->fetch_add(1);
        }
    }
private:
    std::ofstream* output_;
    std::atomic<int>* frames_;
};

int run_publisher(const Config& config, const std::string& fixture, std::chrono::steady_clock::time_point deadline) {
    std::ifstream input(fixture, std::ios::binary);
    if (!input) {
        std::cerr << "publisher: fixture cannot be opened\n";
        return 2;
    }
    std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(input)), std::istreambuf_iterator<char>());
    std::vector<AccessUnit> units;
    std::string grouping_error;
    if (!build_access_units(bytes, units, grouping_error)) {
        std::cerr << "publisher: invalid Annex-B access-unit grouping: " << grouping_error << "\n";
        return 2;
    }
    size_t idr_count = 0;
    size_t sps_count = 0;
    size_t pps_count = 0;
    for (const auto& unit : units) {
        if (unit.idr) ++idr_count;
        if (unit.sps) ++sps_count;
        if (unit.pps) ++pps_count;
    }
    std::cout << "publisher: fixture access_units=" << units.size()
              << " idr=" << idr_count << " sps=" << sps_count << " pps=" << pps_count << "\n";

    bytertc::EngineConfig engine_config;
    engine_config.app_id = config.app_id.c_str();
    EngineEvents engine_events;
    EncoderEvents encoder_events;
    bytertc::IRTCEngine* engine = bytertc::IRTCEngine::createRTCEngine(engine_config, &engine_events);
    if (engine == nullptr) {
        std::cerr << "publisher: createRTCEngine returned null\n";
        return 3;
    }
    const int source_status = engine->setVideoSourceType(bytertc::kVideoSourceTypeEncodedWithoutAutoSimulcast);
    const int handler_status = engine->setExternalVideoEncoderEventHandler(&encoder_events);
    if (source_status != 0 || handler_status != 0) {
        std::cerr << "publisher: encoded source setup failed source=" << source_status
                  << " handler=" << handler_status << "\n";
        engine->destroyRTCEngine();
        return 4;
    }

    bytertc::IRTCRoom* room = engine->createRTCRoom(config.room_id.c_str());
    if (room == nullptr) {
        std::cerr << "publisher: createRTCRoom returned null\n";
        engine->destroyRTCEngine();
        return 5;
    }
    std::atomic<int> room_state{-1};
    std::atomic<bool> setup_failed{false};
    RoomEvents room_events(engine, &room_state, &setup_failed);
    room->setRTCRoomEventHandler(&room_events);
    bytertc::UserInfo user{config.publisher_user_id.c_str(), nullptr};
    bytertc::RTCRoomConfig room_config;
    room_config.is_auto_publish_audio = false;
    room_config.is_auto_publish_video = true;
    room_config.is_auto_subscribe_audio = false;
    room_config.is_auto_subscribe_video = false;
    const int join_status = room->joinRoom(config.publisher_token.c_str(), user, true, room_config);
    if (join_status != 0) {
        std::cerr << "publisher: joinRoom failed status=" << join_status << "\n";
        room->leaveRoom();
        engine->destroyRTCEngine();
        return 6;
    }
    const int publish_status = room->publishStreamVideo(true);
    if (publish_status != 0) {
        std::cerr << "publisher: publishStreamVideo(true) failed status=" << publish_status << "\n";
        room->leaveRoom();
        engine->destroyRTCEngine();
        return 8;
    }

    const auto start_deadline = std::min(deadline, std::chrono::steady_clock::now() + std::chrono::seconds(10));
    while (!encoder_events.started.load() && std::chrono::steady_clock::now() < start_deadline &&
           room_state.load() > -2 && engine_events.last_error.load() == 0) {
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
    }
    if (!encoder_events.started.load()) {
        std::cerr << "publisher: onStart not received; room_state=" << room_state.load()
                  << " engine_error=" << engine_events.last_error.load() << "\n";
        room->publishStreamVideo(false);
        room->leaveRoom();
        engine->destroyRTCEngine();
        return 7;
    }

    constexpr int fps = 15;
    const auto frame_interval = std::chrono::microseconds(1'000'000 / fps);
    std::vector<size_t> idr_indices;
    for (size_t i = 0; i < units.size(); ++i) {
        if (units[i].idr) idr_indices.push_back(i);
    }
    size_t cursor = idr_indices.empty() ? 0 : idr_indices.front();
    size_t pushed = 0;
    bool failed = false;
    while (std::chrono::steady_clock::now() < deadline && encoder_events.started.load() &&
           room_state.load() > -2 && engine_events.last_error.load() == 0) {
        if (encoder_events.key_frame_requested.exchange(false)) {
            bool found = false;
            for (size_t i = 0; i < units.size(); ++i) {
                const size_t candidate = (cursor + i) % units.size();
                if (units[candidate].idr) {
                    cursor = candidate;
                    found = true;
                    break;
                }
            }
            if (!found) {
                std::cerr << "publisher: keyframe requested but fixture has no IDR access unit\n";
                failed = true;
                break;
            }
        }
        const auto& unit = units[cursor];
        auto* owned = new uint8_t[unit.bytes.size()];
        std::memcpy(owned, unit.bytes.data(), unit.bytes.size());
        bytertc::EncodedVideoFrameBuilder builder;
        builder.codec_type = bytertc::kVideoCodecTypeH264;
        builder.picture_type = unit.idr ? bytertc::kVideoPictureTypeI : bytertc::kVideoPictureTypeP;
        builder.rotation = bytertc::kVideoRotation0;
        builder.data = owned;
        builder.size = static_cast<int>(unit.bytes.size());
        builder.width = 1920;
        builder.height = 1080;
        builder.timestamp_us = static_cast<int64_t>(pushed) * 1'000'000 / fps;
        builder.timestamp_dts_us = builder.timestamp_us;
        builder.memory_deleter = [](uint8_t* data, int, void*) -> int {
            delete[] data;
            return 0;
        };
        bytertc::IEncodedVideoFrame* frame = bytertc::buildEncodedVideoFrame(builder);
        if (frame == nullptr) {
            delete[] owned;
            std::cerr << "publisher: buildEncodedVideoFrame returned null\n";
            failed = true;
            break;
        }
        const int push_status = engine->pushExternalEncodedVideoFrame(0, frame);
        frame->release();
        if (push_status != 0) {
            std::cerr << "publisher: pushExternalEncodedVideoFrame failed status=" << push_status << "\n";
            failed = true;
            break;
        }
        ++pushed;
        cursor = (cursor + 1) % units.size();
        std::this_thread::sleep_for(frame_interval);
    }
    if (room_state.load() < -1 || engine_events.last_error.load() != 0) {
        std::cerr << "publisher: stopped on room_state=" << room_state.load()
                  << " engine_error=" << engine_events.last_error.load() << "\n";
        failed = true;
    }
    const int unpublish_status = room->publishStreamVideo(false);
    if (unpublish_status != 0) {
        std::cerr << "publisher: publishStreamVideo(false) failed status=" << unpublish_status << "\n";
        failed = true;
    }
    room->leaveRoom();
    engine->setExternalVideoEncoderEventHandler(nullptr);
    engine->destroyRTCEngine();
    std::cout << "publisher: pushed_frames=" << pushed << "\n";
    return (failed || pushed == 0) ? 9 : 0;
}

int run_receiver(const Config& config, const std::string& output_path, std::chrono::steady_clock::time_point deadline) {
    {
        std::ifstream existing(output_path);
        if (existing.good()) {
            std::cerr << "receiver: output already exists; use a fresh output path\n";
            return 2;
        }
    }
    std::ofstream output(output_path, std::ios::binary);
    if (!output) {
        std::cerr << "receiver: output cannot be opened\n";
        return 2;
    }
    bytertc::EngineConfig engine_config;
    engine_config.app_id = config.app_id.c_str();
    EngineEvents engine_events;
    bytertc::IRTCEngine* engine = bytertc::IRTCEngine::createRTCEngine(engine_config, &engine_events);
    if (engine == nullptr) {
        std::cerr << "receiver: createRTCEngine returned null\n";
        return 3;
    }
    std::atomic<int> encoded_frames{0};
    EncodedObserver observer(&output, &encoded_frames);
    const int observer_status = engine->registerRemoteEncodedVideoFrameObserver(&observer);
    if (observer_status != 0) {
        std::cerr << "receiver: register observer failed status=" << observer_status << "\n";
        engine->destroyRTCEngine();
        return 4;
    }
    bytertc::IRTCRoom* room = engine->createRTCRoom(config.room_id.c_str());
    if (room == nullptr) {
        std::cerr << "receiver: createRTCRoom returned null\n";
        engine->destroyRTCEngine();
        return 5;
    }
    std::atomic<int> room_state{-1};
    std::atomic<bool> setup_failed{false};
    RoomEvents room_events(engine, &room_state, &setup_failed);
    room->setRTCRoomEventHandler(&room_events);
    bytertc::UserInfo user{config.subscriber_user_id.c_str(), nullptr};
    bytertc::RTCRoomConfig room_config;
    room_config.is_auto_publish_audio = false;
    room_config.is_auto_publish_video = false;
    room_config.is_auto_subscribe_audio = false;
    room_config.is_auto_subscribe_video = true;
    const int join_status = room->joinRoom(config.subscriber_token.c_str(), user, true, room_config);
    if (join_status != 0) {
        std::cerr << "receiver: joinRoom failed status=" << join_status << "\n";
        room->leaveRoom();
        engine->destroyRTCEngine();
        return 6;
    }
    while (std::chrono::steady_clock::now() < deadline &&
           room_state.load() > -2 && engine_events.last_error.load() == 0) {
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
    }
    if (room_state.load() < -1 || engine_events.last_error.load() != 0) {
        std::cerr << "receiver: stopped on room_state=" << room_state.load()
                  << " engine_error=" << engine_events.last_error.load() << "\n";
        setup_failed.store(true);
    }
    room->leaveRoom();
    engine->registerRemoteEncodedVideoFrameObserver(nullptr);
    engine->destroyRTCEngine();
    output.flush();
    const auto bytes_written = output.tellp();
    std::cout << "receiver: encoded_frames=" << encoded_frames.load()
              << " bytes=" << bytes_written << "\n";
    if (setup_failed.load()) {
        std::cerr << "receiver: SDK setup failed\n";
        return 7;
    }
    if (encoded_frames.load() == 0 || bytes_written <= 0) {
        std::cerr << "receiver: no encoded frames captured\n";
        return 8;
    }
    return 0;
}

void usage() {
    std::cout << "usage: --check|--check-fixture|--publisher|--receiver [--config <path>] [--fixture <h264>] [--output <h264>] [--allow-live]\n";
}

} // namespace

int main(int argc, char** argv) {
    bool check = false;
    bool check_fixture = false;
    bool publisher = false;
    bool receiver = false;
    bool allow_live = false;
    std::string config_path;
    std::string fixture;
    std::string output;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        if (arg == "--check") check = true;
        else if (arg == "--check-fixture") check_fixture = true;
        else if (arg == "--publisher") publisher = true;
        else if (arg == "--receiver") receiver = true;
        else if (arg == "--allow-live") allow_live = true;
        else if (arg == "--config" && i + 1 < argc) config_path = argv[++i];
        else if (arg == "--fixture" && i + 1 < argc) fixture = argv[++i];
        else if (arg == "--output" && i + 1 < argc) output = argv[++i];
        else { usage(); return 2; }
    }
    if (check_fixture) {
        if (fixture.empty()) { usage(); return 2; }
        std::ifstream input(fixture, std::ios::binary);
        if (!input) { std::cerr << "fixture cannot be opened\n"; return 2; }
        std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(input)), std::istreambuf_iterator<char>());
        std::vector<AccessUnit> units;
        std::string grouping_error;
        if (!build_access_units(bytes, units, grouping_error)) {
            std::cerr << "fixture invalid: " << grouping_error << "\n";
            return 2;
        }
        size_t idr = 0, sps = 0, pps = 0;
        for (const auto& unit : units) {
            idr += unit.idr ? 1 : 0;
            sps += unit.sps ? 1 : 0;
            pps += unit.pps ? 1 : 0;
        }
        std::cout << "fixture valid: access_units=" << units.size()
                  << " idr=" << idr << " sps=" << sps << " pps=" << pps << "\n";
        return 0;
    }
    if (config_path.empty() || (check + publisher + receiver) != 1) {
        usage();
        return 2;
    }
    Config config;
    std::string error;
    if (!load_config(config_path, config, error)) {
        std::cerr << "config invalid: " << error << "\n";
        return 3;
    }
    std::cout << "config valid: app_id=" << redact_present(config.app_id)
              << " publisher_token=" << redact_present(config.publisher_token)
              << " subscriber_token=" << redact_present(config.subscriber_token)
              << " max_seconds=" << config.max_seconds << "\n";
    if (check) return 0;
    const char* live_env = std::getenv("UUUCLASS_S2_LIVE");
    if (!allow_live || live_env == nullptr || std::strcmp(live_env, "1") != 0) {
        std::cerr << "live run refused: pass --allow-live and set UUUCLASS_S2_LIVE=1 exactly\n";
        return 4;
    }
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(config.max_seconds);
    if (publisher) {
        if (fixture.empty()) { usage(); return 2; }
        return run_publisher(config, fixture, deadline);
    }
    if (output.empty()) { usage(); return 2; }
    return run_receiver(config, output, deadline);
}
