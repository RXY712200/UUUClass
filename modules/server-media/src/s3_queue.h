#ifndef UUUCLASS_S3_QUEUE_H
#define UUUCLASS_S3_QUEUE_H

#include "s3_wire.h"

#include <cstddef>
#include <cstdint>
#include <deque>
#include <mutex>
#include <string>

namespace uuuclass::s3 {

class BoundedQueue {
public:
    BoundedQueue(size_t max_frames, size_t max_bytes);
    bool push(Frame frame, std::string& error);
    bool pop(Frame& frame);
    size_t size() const;
    size_t bytes() const;
    uint64_t dropped_frames() const;
    bool needs_keyframe() const;
    void clear_keyframe_request();
    void clear();

private:
    mutable std::mutex mutex_;
    std::deque<Frame> queue_;
    size_t max_frames_;
    size_t max_bytes_;
    size_t bytes_ = 0;
    uint64_t dropped_frames_ = 0;
    bool needs_keyframe_ = false;
};

} // namespace uuuclass::s3

#endif
