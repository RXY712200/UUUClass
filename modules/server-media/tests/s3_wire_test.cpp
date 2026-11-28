#include "s3_queue.h"
#include "s3_wire.h"

#include <cassert>
#include <cstdint>
#include <iostream>
#include <thread>
#include <vector>

using namespace uuuclass::s3;

static std::vector<uint8_t> make_au(bool idr, bool with_sps_pps) {
    std::vector<uint8_t> au;
    auto append = [&](std::initializer_list<uint8_t> bytes) {
        au.insert(au.end(), bytes.begin(), bytes.end());
    };
    if (with_sps_pps) {
        append({0, 0, 0, 1, 0x67}); // SPS
        append({0, 0, 0, 1, 0x68}); // PPS
    }
    append({0, 0, 0, 1, static_cast<uint8_t>(idr ? 0x65 : 0x41)}); // IDR/non-IDR slice
    au.push_back(0x88);
    return au;
}

int main() {
    uint8_t le[8] = {0x08, 0x07, 0x06, 0x05, 0x04, 0x03, 0x02, 0x01};
    assert(read_u64(le) == 0x0102030405060708ULL);
    assert(read_i64(le) == static_cast<int64_t>(0x0102030405060708ULL));

    Frame in;
    in.type = FrameType::Video;
    in.flags = kFlagIdr | kFlagSps | kFlagPps;
    in.sequence = 42;
    in.timestamp_us = 1234567;
    in.sha256.fill(0xAB);
    in.payload = make_au(true, true);
    const auto bytes = encode(in);
    assert(bytes.size() == kHeaderSize + in.payload.size());

    Frame out;
    auto result = decode(bytes.data(), bytes.size(), out);
    assert(result.ok);
    assert(result.consumed == bytes.size());
    assert(out.type == FrameType::Video);
    assert(out.flags == in.flags);
    assert(out.sequence == 42);
    assert(out.timestamp_us == 1234567);
    assert(out.sha256 == in.sha256);
    assert(out.payload == in.payload);

    result = decode(bytes.data(), bytes.size() - 1, out);
    assert(!result.ok && result.error == "truncated payload");
    result = decode(bytes.data(), 10, out);
    assert(!result.ok && result.error == "truncated header");

    auto bad_magic = bytes;
    bad_magic[0] = 'X';
    result = decode(bad_magic.data(), bad_magic.size(), out);
    assert(!result.ok && result.error == "bad magic");

    auto bad_type = bytes;
    bad_type[4] = 99;
    result = decode(bad_type.data(), bad_type.size(), out);
    assert(!result.ok && result.error == "unknown frame type");

    auto oversize = bytes;
    write_u32(oversize.data() + 24, kMaxPayloadBytes + 1);
    result = decode(oversize.data(), oversize.size(), out);
    assert(!result.ok && result.error == "payload too large");

    std::string error;
    bool idr = false, sps = false, pps = false;
    assert(validate_video_payload(make_au(true, true), error, idr, sps, pps));
    assert(idr && sps && pps);
    assert(validate_video_payload(make_au(false, true), error, idr, sps, pps));
    assert(!idr && sps && pps);
    assert(validate_video_payload(make_au(false, false), error, idr, sps, pps));
    assert(!idr && !sps && !pps);

    Frame hello;
    hello.type = FrameType::Hello;
    const auto hello_bytes = encode(hello);
    result = decode(hello_bytes.data(), hello_bytes.size(), out);
    assert(result.ok && out.type == FrameType::Hello && out.payload.empty());

    BoundedQueue queue(2, 1024);
    Frame first;
    first.flags = kFlagIdr;
    first.payload = std::vector<uint8_t>(300, 1);
    Frame second;
    second.payload = std::vector<uint8_t>(300, 2);
    Frame third;
    third.payload = std::vector<uint8_t>(300, 3);
    assert(queue.push(first, error));
    assert(queue.push(second, error));
    assert(queue.push(third, error));
    assert(queue.size() == 0);
    assert(queue.dropped_frames() == 3);
    assert(queue.needs_keyframe());
    assert(queue.bytes() == 0);

    Frame recovery;
    recovery.flags = kFlagIdr;
    recovery.payload = std::vector<uint8_t>(200, 4);
    assert(queue.push(recovery, error));
    assert(queue.size() == 1);
    assert(!queue.needs_keyframe());
    Frame popped;
    assert(queue.pop(popped));
    assert(popped.payload[0] == 4);
    assert(!queue.pop(popped));

    BoundedQueue too_small(1, 100);
    Frame large;
    large.payload = std::vector<uint8_t>(101, 0);
    assert(too_small.push(large, error));
    assert(too_small.size() == 0);
    assert(too_small.needs_keyframe());
    Frame oversized_frame;
    oversized_frame.payload = std::vector<uint8_t>(kMaxPayloadBytes + 1, 0);
    assert(!too_small.push(oversized_frame, error));
    assert(error == "frame exceeds maximum payload");

    BoundedQueue concurrent(8, 4096);
    std::thread writer([&]() {
        for (int i = 0; i < 200; ++i) {
            Frame f;
            f.flags = (i % 10 == 0) ? kFlagIdr : 0;
            f.payload = std::vector<uint8_t>(20, static_cast<uint8_t>(i));
            std::string e;
            concurrent.push(std::move(f), e);
        }
    });
    std::thread reader([&]() {
        Frame f;
        int count = 0;
        for (int i = 0; i < 200; ++i) {
            if (concurrent.pop(f)) ++count;
            std::this_thread::yield();
        }
    });
    writer.join();
    reader.join();
    assert(concurrent.size() <= 8);
    assert(concurrent.bytes() <= 4096);

    std::cout << "s3_wire_test: PASS\n";
    return 0;
}
