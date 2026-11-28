#ifndef UUUCLASS_S3_QUEUE_H
#define UUUCLASS_S3_QUEUE_H

#include "s3_wire.h"

#include <cstddef>
#include <cstdint>
#include <deque>
#include <string>

namespace uuuclass::s3 {

class BoundedQueue {
public:
    BoundedQueue(size_t max_frames, size_t max_bytes);
    bool push(Frame frame, std::string& error);
    bool pop(Frame& frame);
    size_t size() const { return queue_.size(); }
    size_t bytes() const { return bytes_; }
    uint64_t dropped_frames() const { return dropped_frames_; }
    bool needs_keyframe() const { return needs_keyframe_; }
    void clear_keyframe_request() { needs_keyframe_ = false; }
    void clear();

private:
    std::deque<Frame> queue_;
    size_t max_frames_;
    size_t max_bytes_;
    size_t bytes_ = 0;
    uint64_t dropped_frames_ = 0;
    bool needs_keyframe_ = false;
};

} // namespace uuuclass::s3

#endif
