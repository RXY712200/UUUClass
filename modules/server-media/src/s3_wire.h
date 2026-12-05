#ifndef UUUCLASS_S3_WIRE_H
#define UUUCLASS_S3_WIRE_H

#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace uuuclass::s3 {

constexpr std::array<uint8_t, 4> kMagic = {'U', 'S', '3', '1'};
constexpr size_t kHeaderSize = 64;
constexpr uint32_t kMaxPayloadBytes = 2 * 1024 * 1024;
constexpr uint16_t kMaxQueueFrames = 120;

enum class FrameType : uint8_t {
    Hello = 1,
    Ready = 2,
    Video = 3,
    KeyframeRequest = 4,
    Stop = 5,
};

enum FrameFlags : uint8_t {
    kFlagIdr = 1u << 0,
    kFlagSps = 1u << 1,
    kFlagPps = 1u << 2,
};

struct Frame {
    FrameType type = FrameType::Hello;
    uint8_t flags = 0;
    uint64_t sequence = 0;
    int64_t timestamp_us = 0;
    std::array<uint8_t, 32> sha256{};
    std::vector<uint8_t> payload;
};

struct DecodeResult {
    bool ok = false;
    std::string error;
    size_t consumed = 0;
};

uint32_t read_u32(const uint8_t* data);
uint64_t read_u64(const uint8_t* data);
int64_t read_i64(const uint8_t* data);
void write_u32(uint8_t* data, uint32_t value);
void write_u64(uint8_t* data, uint64_t value);
void write_i64(uint8_t* data, int64_t value);

std::vector<uint8_t> encode(const Frame& frame);
DecodeResult decode(const uint8_t* data, size_t size, Frame& frame);

bool validate_video_payload(const std::vector<uint8_t>& payload, std::string& error,
                            bool& has_idr, bool& has_sps, bool& has_pps);

} // namespace uuuclass::s3

#endif
