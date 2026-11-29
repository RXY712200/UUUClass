// uuu-class S.1 compile-only probe.
//
// This file intentionally does not contain a replacement RTC stack. It checks
// that the official Volcengine RTC Linux/Windows headers expose the encoded-video
// path required by the server-first architecture.
//
// Build (Linux, no link):
//   g++ -std=c++17 -fsyntax-only -I"$SDK/include" probes/encoded_frame_probe.cpp
//
// Build (object only, Linux):
//   g++ -std=c++17 -c -I"$SDK/include" probes/encoded_frame_probe.cpp -o build/encoded_frame_probe.o

#include <cstdint>
#include <cstring>
#include <vector>

#include "bytertc_engine.h"
#include "rtc/bytertc_video_defines.h"
#include "rtc/bytertc_video_frame.h"

namespace {

class EncoderEvents final : public bytertc::IExternalVideoEncoderEventHandler {
public:
    void onStart(const char* stream_id, const bytertc::StreamInfo& stream_info) override {
        (void)stream_id;
        (void)stream_info;
        started = true;
    }

    void onStop(const char* stream_id, const bytertc::StreamInfo& stream_info) override {
        (void)stream_id;
        (void)stream_info;
        started = false;
    }

    void onRateUpdate(const char* stream_id, const bytertc::StreamInfo& stream_info,
                      int32_t video_index, bytertc::VideoRateInfo info) override {
        (void)stream_id;
        (void)stream_info;
        (void)video_index;
        (void)info;
    }

    void onRequestKeyFrame(const char* stream_id, const bytertc::StreamInfo& stream_info,
                           int32_t video_index) override {
        (void)stream_id;
        (void)stream_info;
        (void)video_index;
        key_frame_requested = true;
    }

    void onActiveVideoLayer(const char* stream_id, const bytertc::StreamInfo& stream_info,
                            int32_t video_index, bool active) override {
        (void)stream_id;
        (void)stream_info;
        (void)video_index;
        (void)active;
    }

    bool started = false;
    bool key_frame_requested = false;
};

class EngineEvents final : public bytertc::IRTCEngineEventHandler {
public:
    void onError(int err_code) override { last_error = err_code; }
    int last_error = 0;
};

int release_annex_b(uint8_t* data, int size, void* user_opaque) {
    (void)size;
    (void)user_opaque;
    delete[] data;
    return 0;
}

} // namespace

int main() {
    // The engine lifecycle is the only place where a real AppId would enter.
    bytertc::EngineConfig config;
    EngineEvents engine_events;
    EncoderEvents encoder_events;

    bytertc::IRTCEngine* engine = bytertc::IRTCEngine::createRTCEngine(config, &engine_events);
    if (engine == nullptr) {
        return 1;
    }

    // Custom encoded input requires this source type before room join.
    const int source_status = engine->setVideoSourceType(bytertc::kVideoSourceTypeEncodedWithoutAutoSimulcast);
    const int handler_status = engine->setExternalVideoEncoderEventHandler(&encoder_events);

    // Build one Annex-B H.264 frame. The payload is a placeholder; this probe
    // never claims that arbitrary bytes are valid media.
    const uint8_t annex_b[] = {0x00, 0x00, 0x00, 0x01, 0x67};
    uint8_t* owned = new uint8_t[sizeof(annex_b)];
    std::memcpy(owned, annex_b, sizeof(annex_b));
    bytertc::EncodedVideoFrameBuilder builder;
    builder.codec_type = bytertc::kVideoCodecTypeH264;
    builder.picture_type = bytertc::kVideoPictureTypeI;
    builder.rotation = bytertc::kVideoRotation0;
    builder.data = owned;
    builder.size = static_cast<int>(sizeof(annex_b));
    builder.width = 1920;
    builder.height = 1080;
    builder.timestamp_us = 0;
    builder.timestamp_dts_us = 0;
    builder.memory_deleter = release_annex_b;
    bytertc::IEncodedVideoFrame* frame = bytertc::buildEncodedVideoFrame(builder);
    if (frame != nullptr) {
        const int push_status = engine->pushExternalEncodedVideoFrame(0, frame);
        (void)push_status;
        frame->release();
    } else {
        delete[] owned;
    }

    engine->setExternalVideoEncoderEventHandler(nullptr);
    engine->destroyRTCEngine();
    return source_status + handler_status;
}
