#include "s3_queue.h"

namespace uuuclass::s3 {

BoundedQueue::BoundedQueue(size_t max_frames, size_t max_bytes)
    : max_frames_(max_frames), max_bytes_(max_bytes) {}

bool BoundedQueue::push(Frame frame, std::string& error) {
    if (frame.payload.size() > kMaxPayloadBytes) {
        error = "frame exceeds maximum payload";
        return false;
    }
    if (max_frames_ == 0 || max_bytes_ == 0) {
        error = "queue has zero capacity";
        return false;
    }
    while (!queue_.empty() && (queue_.size() >= max_frames_ || bytes_ + frame.payload.size() > max_bytes_)) {
        bytes_ -= queue_.front().payload.size();
        queue_.pop_front();
        ++dropped_frames_;
        needs_keyframe_ = true;
    }
    if (queue_.size() >= max_frames_ || bytes_ + frame.payload.size() > max_bytes_) {
        error = "queue cannot fit one frame";
        return false;
    }
    bytes_ += frame.payload.size();
    queue_.push_back(std::move(frame));
    return true;
}

bool BoundedQueue::pop(Frame& frame) {
    if (queue_.empty()) return false;
    frame = std::move(queue_.front());
    bytes_ -= frame.payload.size();
    queue_.pop_front();
    return true;
}

void BoundedQueue::clear() {
    queue_.clear();
    bytes_ = 0;
}

} // namespace uuuclass::s3
