#include "s3_queue.h"

namespace uuuclass::s3 {

BoundedQueue::BoundedQueue(size_t max_frames, size_t max_bytes)
    : max_frames_(max_frames), max_bytes_(max_bytes) {}

bool BoundedQueue::push(Frame frame, std::string& error) {
    if (frame.payload.size() > kMaxPayloadBytes) {
        error = "frame exceeds maximum payload";
        return false;
    }
    std::lock_guard<std::mutex> lock(mutex_);
    if (max_frames_ == 0 || max_bytes_ == 0) {
        error = "queue has zero capacity";
        return false;
    }
    const bool is_idr = (frame.flags & kFlagIdr) != 0;

    // After a dependency drop, only an IDR may restart the queue. Inter frames
    // are intentionally discarded rather than queued without their references.
    if (needs_keyframe_ && !is_idr) {
        ++dropped_frames_;
        return true;
    }
    if (needs_keyframe_ && is_idr) {
        needs_keyframe_ = false;
    }

    if (queue_.size() >= max_frames_ || bytes_ + frame.payload.size() > max_bytes_) {
        dropped_frames_ += queue_.size();
        queue_.clear();
        bytes_ = 0;
        needs_keyframe_ = !is_idr;
        if (!is_idr) {
            ++dropped_frames_;
            return true;
        }
    }
    if (frame.payload.size() > max_bytes_) {
        error = "frame cannot fit queue byte limit";
        needs_keyframe_ = true;
        return false;
    }
    bytes_ += frame.payload.size();
    queue_.push_back(std::move(frame));
    return true;
}

bool BoundedQueue::pop(Frame& frame) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (queue_.empty()) return false;
    frame = std::move(queue_.front());
    bytes_ -= frame.payload.size();
    queue_.pop_front();
    return true;
}

size_t BoundedQueue::size() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return queue_.size();
}

size_t BoundedQueue::bytes() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return bytes_;
}

uint64_t BoundedQueue::dropped_frames() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return dropped_frames_;
}

bool BoundedQueue::needs_keyframe() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return needs_keyframe_;
}

void BoundedQueue::clear_keyframe_request() {
    std::lock_guard<std::mutex> lock(mutex_);
    needs_keyframe_ = false;
}

void BoundedQueue::clear() {
    std::lock_guard<std::mutex> lock(mutex_);
    queue_.clear();
    bytes_ = 0;
}

} // namespace uuuclass::s3
