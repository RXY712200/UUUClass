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
    return true;
}

std::vector<std::vector<uint8_t>> split_access_units(const std::vector<uint8_t>& data) {
    std::vector<std::vector<uint8_t>> units;
    std::vector<size_t> starts;
    for (size_t i = 0; i + 3 < data.size(); ++i) {
        if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) {
            starts.push_back(i);
            i += 3;
        }
    }
    for (size_t i = 0; i < starts.size(); ++i) {
        const size_t begin = starts[i];
        const size_t end = (i + 1 < starts.size()) ? starts[i + 1] : data.size();
        if (end > begin + 4) units.emplace_back(data.begin() + begin, data.begin() + end);
    }
    return units;
}

bool contains_idr(const std::vector<uint8_t>& unit) {
    for (size_t i = 0; i + 4 < unit.size(); ++i) {
        if (unit[i] == 0 && unit[i + 1] == 0 && unit[i + 2] == 0 && unit[i + 3] == 1) {
            const int nal_type = unit[i + 4] & 0x1f;
            if (nal_type == 5) return true;
        }
    }
    return false;
}

class EngineEvents final : public bytertc::IRTCEngineEventHandler {
public:
    void onError(int code) override { std::cerr << "engine error code=" << code << "\n"; }
    void onWarning(int code) override { std::cerr << "engine warning code=" << code << "\n"; }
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
    RoomEvents(bytertc::IRTCEngine* engine, std::atomic<int>* state)
        : engine_(engine), state_(state) {}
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
        }
        engine_->requestRemoteVideoKeyFrame(stream_id);
        std::cout << "receiver: remote encoded stream configured\n";
    }
private:
    bytertc::IRTCEngine* engine_;
    std::atomic<int>* state_;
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

int run_publisher(const Config& config, const std::string& fixture, int max_seconds) {
    std::ifstream input(fixture, std::ios::binary);
    if (!input) {
        std::cerr << "publisher: fixture cannot be opened\n";
        return 2;
    }
    std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(input)), std::istreambuf_iterator<char>());
    const auto units = split_access_units(bytes);
    if (units.empty()) {
        std::cerr << "publisher: fixture has no Annex-B access units\n";
        return 2;
    }
    std::cout << "publisher: fixture access_units=" << units.size() << "\n";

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
    RoomEvents room_events(engine, &room_state);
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
    room->publishStreamVideo(true);

    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
    while (!encoder_events.started.load() && std::chrono::steady_clock::now() < deadline) {
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
    }
    if (!encoder_events.started.load()) {
        std::cerr << "publisher: onStart not received within 10 seconds\n";
        room->leaveRoom();
        engine->destroyRTCEngine();
        return 7;
    }

    constexpr int fps = 15;
    const auto frame_interval = std::chrono::microseconds(1'000'000 / fps);
    const auto end = std::chrono::steady_clock::now() + std::chrono::seconds(max_seconds);
    size_t index = 0;
    int pushed = 0;
    while (std::chrono::steady_clock::now() < end && encoder_events.started.load()) {
        const auto& unit = units[index % units.size()];
        std::vector<uint8_t> copy = unit;
        auto* owned = new uint8_t[copy.size()];
        std::memcpy(owned, copy.data(), copy.size());
        bytertc::EncodedVideoFrameBuilder builder;
        builder.codec_type = bytertc::kVideoCodecTypeH264;
        builder.picture_type = contains_idr(copy) ? bytertc::kVideoPictureTypeI : bytertc::kVideoPictureTypeP;
        builder.rotation = bytertc::kVideoRotation0;
        builder.data = owned;
        builder.size = static_cast<int>(copy.size());
        builder.width = 1920;
        builder.height = 1080;
        builder.timestamp_us = static_cast<int64_t>(index) * 1'000'000 / fps;
        builder.timestamp_dts_us = builder.timestamp_us;
        builder.memory_deleter = [](uint8_t* data, int, void*) -> int {
            delete[] data;
            return 0;
        };
        bytertc::IEncodedVideoFrame* frame = bytertc::buildEncodedVideoFrame(builder);
        if (frame == nullptr) {
            delete[] owned;
            std::cerr << "publisher: buildEncodedVideoFrame returned null\n";
            break;
        }
        const int push_status = engine->pushExternalEncodedVideoFrame(0, frame);
        frame->release();
        if (push_status != 0) {
            std::cerr << "publisher: push failed status=" << push_status << "\n";
            break;
        }
        ++index;
        ++pushed;
        std::this_thread::sleep_for(frame_interval);
    }
    std::cout << "publisher: pushed_frames=" << pushed << "\n";
    room->publishStreamVideo(false);
    room->leaveRoom();
    engine->setExternalVideoEncoderEventHandler(nullptr);
    engine->destroyRTCEngine();
    return 0;
}

int run_receiver(const Config& config, const std::string& output_path, int max_seconds) {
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
    RoomEvents room_events(engine, &room_state);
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
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(max_seconds);
    while (std::chrono::steady_clock::now() < deadline) {
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
    }
    std::cout << "receiver: encoded_frames=" << encoded_frames.load() << "\n";
    room->leaveRoom();
    engine->registerRemoteEncodedVideoFrameObserver(nullptr);
    engine->destroyRTCEngine();
    output.flush();
    return encoded_frames.load() > 0 ? 0 : 7;
}

void usage() {
    std::cout << "usage: --check|--publisher|--receiver --config <path> [--fixture <h264>] [--output <h264>] [--allow-live]\n";
}

} // namespace

int main(int argc, char** argv) {
    bool check = false;
    bool publisher = false;
    bool receiver = false;
    bool allow_live = false;
    std::string config_path;
    std::string fixture;
    std::string output;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        if (arg == "--check") check = true;
        else if (arg == "--publisher") publisher = true;
        else if (arg == "--receiver") receiver = true;
        else if (arg == "--allow-live") allow_live = true;
        else if (arg == "--config" && i + 1 < argc) config_path = argv[++i];
        else if (arg == "--fixture" && i + 1 < argc) fixture = argv[++i];
        else if (arg == "--output" && i + 1 < argc) output = argv[++i];
        else { usage(); return 2; }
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
    if (!allow_live || std::getenv("UUUCLASS_S2_LIVE") == nullptr) {
        std::cerr << "live run refused: pass --allow-live and set UUUCLASS_S2_LIVE=1\n";
        return 4;
    }
    if (publisher) {
        if (fixture.empty()) { usage(); return 2; }
        return run_publisher(config, fixture, config.max_seconds);
    }
    if (output.empty()) { usage(); return 2; }
    return run_receiver(config, output, config.max_seconds);
}
