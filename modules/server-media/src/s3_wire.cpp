#include "s3_wire.h"

#include <cstring>

namespace uuuclass::s3 {

uint32_t read_u32(const uint8_t* data) {
    return static_cast<uint32_t>(data[0]) |
           (static_cast<uint32_t>(data[1]) << 8) |
           (static_cast<uint32_t>(data[2]) << 16) |
           (static_cast<uint32_t>(data[3]) << 24);
}

uint64_t read_u64(const uint8_t* data) {
    uint64_t value = 0;
    for (int i = 0; i < 8; ++i) value |= static_cast<uint64_t>(data[i]) << (i * 8);
    return value;
}

int64_t read_i64(const uint8_t* data) {
    return static_cast<int64_t>(read_u64(data));
}

void write_u32(uint8_t* data, uint32_t value) {
    for (int i = 0; i < 4; ++i) data[i] = static_cast<uint8_t>((value >> (i * 8)) & 0xff);
}

void write_u64(uint8_t* data, uint64_t value) {
    for (int i = 0; i < 8; ++i) data[i] = static_cast<uint8_t>((value >> (i * 8)) & 0xff);
}

void write_i64(uint8_t* data, int64_t value) {
    write_u64(data, static_cast<uint64_t>(value));
}

std::vector<uint8_t> encode(const Frame& frame) {
    std::vector<uint8_t> out(kHeaderSize + frame.payload.size());
    std::memcpy(out.data(), kMagic.data(), kMagic.size());
    out[4] = static_cast<uint8_t>(frame.type);
    out[5] = frame.flags;
    out[6] = 0;
    out[7] = 0;
    write_u64(out.data() + 8, frame.sequence);
    write_i64(out.data() + 16, frame.timestamp_us);
    write_u32(out.data() + 24, static_cast<uint32_t>(frame.payload.size()));
    std::memcpy(out.data() + 28, frame.sha256.data(), frame.sha256.size());
    // bytes 60..63 reserved
    if (!frame.payload.empty()) {
        std::memcpy(out.data() + kHeaderSize, frame.payload.data(), frame.payload.size());
    }
    return out;
}

DecodeResult decode(const uint8_t* data, size_t size, Frame& frame) {
    if (size < kHeaderSize) return {false, "truncated header", 0};
    if (std::memcmp(data, kMagic.data(), kMagic.size()) != 0) return {false, "bad magic", 0};
    const uint8_t type = data[4];
    if (type < static_cast<uint8_t>(FrameType::Hello) || type > static_cast<uint8_t>(FrameType::Stop)) {
        return {false, "unknown frame type", 0};
    }
    const uint32_t payload_size = read_u32(data + 24);
    if (payload_size > kMaxPayloadBytes) return {false, "payload too large", 0};
    if (size < kHeaderSize + payload_size) return {false, "truncated payload", 0};
    frame.type = static_cast<FrameType>(type);
    frame.flags = data[5];
    frame.sequence = read_u64(data + 8);
    frame.timestamp_us = read_i64(data + 16);
    std::memcpy(frame.sha256.data(), data + 28, frame.sha256.size());
    frame.payload.assign(data + kHeaderSize, data + kHeaderSize + payload_size);
    return {true, {}, kHeaderSize + payload_size};
}

bool validate_video_payload(const std::vector<uint8_t>& payload, std::string& error,
                            bool& has_idr, bool& has_sps, bool& has_pps) {
    has_idr = false;
    has_sps = false;
    has_pps = false;
    bool has_vcl = false;
    size_t i = 0;
    while (i + 3 < payload.size()) {
        size_t nal = 0;
        if (payload[i] == 0 && payload[i + 1] == 0 && payload[i + 2] == 0 && payload[i + 3] == 1) {
            nal = i + 4;
        } else if (payload[i] == 0 && payload[i + 1] == 0 && payload[i + 2] == 1) {
            nal = i + 3;
        } else {
            ++i;
            continue;
        }
        if (nal >= payload.size()) break;
        const int type = payload[nal] & 0x1f;
        if (type == 1) has_vcl = true;
        if (type == 5) {
            has_vcl = true;
            has_idr = true;
        }
        if (type == 7) has_sps = true;
        if (type == 8) has_pps = true;
        i = nal + 1;
    }
    if (!has_vcl) {
        error = "video access unit has no VCL slice";
        return false;
    }
    if (!has_sps || !has_pps) {
        error = "video access unit is missing SPS or PPS";
        return false;
    }
    return true;
}

} // namespace uuuclass::s3
