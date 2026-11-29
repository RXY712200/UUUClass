// S.4 native one-ingress/two-worker supervisor (offline no-room mode).
// TLS 1.3 mTLS loopback -> bounded source validation -> two native worker
// processes. Each worker has its own stdin/stdout and can fail independently.
// Live RTC publication is performed by the worker's documented engine path.

#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

#include <openssl/err.h>
#include <openssl/evp.h>
#include <openssl/ssl.h>
#include <openssl/x509.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <csignal>
#include <cstdint>
#include <cstring>
#include <deque>
#include <fstream>
#include <iostream>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "s3_wire.h"

namespace {
struct Job {
    std::shared_ptr<std::vector<uint8_t>> bytes;
    uint64_t sequence = 0;
    std::array<uint8_t, 32> sha256{};
    bool idr = false;
};
struct Worker {
    std::string id;
    pid_t pid = -1;
    int in = -1;
    int out = -1;
    std::atomic<bool> alive{false};
    std::atomic<bool> stop{false};
    std::string buffer;
    std::atomic<uint64_t> received{0};
    std::atomic<uint64_t> dropped{0};
    std::string last_hash;
    std::mutex mutex;
    std::condition_variable ready;
    std::deque<Job> queue;
    std::thread writer;
    size_t max_queue = 8;
    std::atomic<bool> needs_keyframe{false};
};

bool write_all(int fd, const uint8_t* data, size_t size) {
    size_t done = 0;
    while (done < size) {
        pollfd p{fd, POLLOUT, 0};
        if (poll(&p, 1, 2000) <= 0) return false;
        const ssize_t n = write(fd, data + done, size - done);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return false;
        done += static_cast<size_t>(n);
    }
    return true;
}

bool read_line(Worker& w, std::string& line, int timeout_ms) {
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeout_ms);
    while (true) {
        const auto nl = w.buffer.find('\n');
        if (nl != std::string::npos) {
            line = w.buffer.substr(0, nl);
            w.buffer.erase(0, nl + 1);
            return true;
        }
        const int remain = static_cast<int>(std::chrono::duration_cast<std::chrono::milliseconds>(
            deadline - std::chrono::steady_clock::now()).count());
        if (remain <= 0) return false;
        pollfd p{w.out, POLLIN, 0};
        if (poll(&p, 1, remain) <= 0) return false;
        char buf[512];
        const ssize_t n = read(w.out, buf, sizeof(buf));
        if (n <= 0) return false;
        w.buffer.append(buf, static_cast<size_t>(n));
    }
}

std::array<uint8_t, 32> sha256_bytes(const uint8_t* data, size_t size) {
    std::array<uint8_t, 32> out{};
    EVP_MD_CTX* ctx = EVP_MD_CTX_new();
    unsigned int len = 0;
    if (ctx && EVP_DigestInit_ex(ctx, EVP_sha256(), nullptr) == 1 &&
        EVP_DigestUpdate(ctx, data, size) == 1 &&
        EVP_DigestFinal_ex(ctx, out.data(), &len) == 1) {
        EVP_MD_CTX_free(ctx); return out;
    }
    if (ctx) EVP_MD_CTX_free(ctx);
    return out;
}
std::string hex_hash(const std::array<uint8_t, 32>& h) {
    static const char* d = "0123456789abcdef"; std::string s;
    for (auto b : h) { s += d[b >> 4]; s += d[b & 15]; }
    return s;
}

void worker_writer(Worker* w) {
    while (true) {
        Job job;
        {
            std::unique_lock<std::mutex> lock(w->mutex);
            w->ready.wait(lock, [&] { return w->stop.load() || !w->queue.empty(); });
            if (w->stop.load() && w->queue.empty()) break;
            job = std::move(w->queue.front());
            w->queue.pop_front();
        }
        if (!w->alive.load()) break;
        if (!write_all(w->in, job.bytes->data(), job.bytes->size())) { w->alive.store(false); break; }
        std::string ack;
        if (!read_line(*w, ack, 3000)) { w->alive.store(false); break; }
        unsigned long long seq = 0; char hash[65]{};
        if (std::sscanf(ack.c_str(), "ACK %llu %64s", &seq, hash) != 2 ||
            seq != job.sequence || std::string(hash) != hex_hash(job.sha256)) {
            std::cerr << "worker " << w->id << " bad ACK: " << ack << "\n";
            w->alive.store(false); break;
        }
        w->received.fetch_add(1);
        w->last_hash = hash;
        if (job.idr) w->needs_keyframe.store(false);
    }
}

bool enqueue(Worker& w, const std::vector<uint8_t>& bytes, uint64_t sequence,
             const std::array<uint8_t, 32>& hash, bool idr) {
    if (!w.alive.load()) return false;
    std::lock_guard<std::mutex> lock(w.mutex);
    if (w.queue.size() >= w.max_queue) {
        w.dropped.fetch_add(1);
        w.needs_keyframe.store(true);
        return false;
    }
    auto copy = std::make_shared<std::vector<uint8_t>>(bytes);
    w.queue.push_back(Job{std::move(copy), sequence, hash, idr});
    w.ready.notify_one();
    return true;
}

bool spawn_worker(Worker& w, const std::string& path, const std::string& config,
                  bool live, int delay_ms) {
    int in_pipe[2], out_pipe[2];
    if (pipe(in_pipe) != 0 || pipe(out_pipe) != 0) return false;
    w.pid = fork();
    if (w.pid == 0) {
        setpgid(0, 0);
        dup2(in_pipe[0], 0);
        dup2(out_pipe[1], 1);
        close(in_pipe[0]); close(in_pipe[1]);
        close(out_pipe[0]); close(out_pipe[1]);
        std::string delay = std::to_string(delay_ms);
        if (live) {
            execl(path.c_str(), path.c_str(), "--live", "--allow-live", "--config", config.c_str(),
                  "--id", w.id.c_str(), "--delay-ms", delay.c_str(), nullptr);
        } else {
            execl(path.c_str(), path.c_str(), "--offline", "--id", w.id.c_str(),
                  "--delay-ms", delay.c_str(), nullptr);
        }
        _exit(127);
    }
    setpgid(w.pid, w.pid);
    close(in_pipe[0]); close(out_pipe[1]);
    w.in = in_pipe[1]; w.out = out_pipe[0];
    fcntl(w.out, F_SETFL, fcntl(w.out, F_GETFL, 0) | O_NONBLOCK);
    std::string line;
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(15);
    bool saw_ready = false;
    while (std::chrono::steady_clock::now() < deadline) {
        const int remain = static_cast<int>(std::chrono::duration_cast<std::chrono::milliseconds>(
            deadline - std::chrono::steady_clock::now()).count());
        if (!read_line(w, line, std::max(1, remain))) break;
        std::cerr << "worker " << w.id << " line=" << line << "\n";
        if (line.rfind("READY", 0) == 0) { saw_ready = true; break; }
    }
    if (!saw_ready) {
        kill(w.pid, SIGKILL); waitpid(w.pid, nullptr, 0);
        return false;
    }
    w.alive.store(true);
    w.writer = std::thread(worker_writer, &w);
    return true;
}

void stop_worker(Worker& w) {
    w.stop.store(true);
    w.alive.store(false);
    w.ready.notify_all();
    if (w.writer.joinable()) w.writer.join();
    if (w.in >= 0) { close(w.in); w.in = -1; }
    if (w.pid > 0) {
        kill(w.pid, SIGTERM);
        int status = 0;
        for (int i = 0; i < 20; ++i) {
            const pid_t r = waitpid(w.pid, &status, WNOHANG);
            if (r == w.pid) break;
            usleep(100000);
        }
        if (waitpid(w.pid, &status, WNOHANG) == 0) kill(w.pid, SIGKILL);
        waitpid(w.pid, &status, 0);
    }
    if (w.out >= 0) { close(w.out); w.out = -1; }
}

bool read_mem(uint64_t& total_kb, uint64_t& available_kb) {
    std::ifstream in("/proc/meminfo");
    std::string key; uint64_t value = 0; std::string unit;
    total_kb = 0; available_kb = 0;
    while (in >> key >> value >> unit) {
        if (key == "MemTotal:") total_kb = value;
        if (key == "MemAvailable:") available_kb = value;
    }
    return total_kb > 0 && available_kb > 0;
}
bool memory_gate(const char* phase, uint64_t floor_kb, bool require_start_ratio) {
    uint64_t total = 0, avail = 0;
    if (!read_mem(total, avail)) { std::cerr << "memory " << phase << " missing\n"; return false; }
    const double ratio = static_cast<double>(avail) / static_cast<double>(total);
    std::cerr << "memory " << phase << " total_kb=" << total << " available_kb=" << avail
              << " ratio=" << ratio << "\n";
    if (avail < floor_kb) { std::cerr << "memory floor violated\n"; return false; }
    if (require_start_ratio && ratio < 0.35) { std::cerr << "memory start ratio below 35%\n"; return false; }
    return true;
}
bool read_exact_ssl(SSL* ssl, uint8_t* data, size_t size) {
    size_t done = 0;
    while (done < size) {
        const int n = SSL_read(ssl, data + done, static_cast<int>(size - done));
        if (n <= 0) return false;
        done += static_cast<size_t>(n);
    }
    return true;
}
} // namespace

int main(int argc, char** argv) {
    std::string cert, key, ca, worker1, worker2, worker1_config, worker2_config, client_cn = "teacher-test";
    int port = 19449, delay1_ms = 0, delay2_ms = 0, max_seconds = 60;
    uint64_t floor_kb = 200 * 1024;
    bool allow_live = false;
    for (int i = 1; i < argc; ++i) {
        if (!std::strcmp(argv[i], "--cert") && i + 1 < argc) cert = argv[++i];
        else if (!std::strcmp(argv[i], "--key") && i + 1 < argc) key = argv[++i];
        else if (!std::strcmp(argv[i], "--ca") && i + 1 < argc) ca = argv[++i];
        else if (!std::strcmp(argv[i], "--worker1") && i + 1 < argc) worker1 = argv[++i];
        else if (!std::strcmp(argv[i], "--worker2") && i + 1 < argc) worker2 = argv[++i];
        else if (!std::strcmp(argv[i], "--worker1-config") && i + 1 < argc) worker1_config = argv[++i];
        else if (!std::strcmp(argv[i], "--worker2-config") && i + 1 < argc) worker2_config = argv[++i];
        else if (!std::strcmp(argv[i], "--port") && i + 1 < argc) port = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--client-cn") && i + 1 < argc) client_cn = argv[++i];
        else if (!std::strcmp(argv[i], "--allow-live")) allow_live = true;
        else if (!std::strcmp(argv[i], "--worker1-delay-ms") && i + 1 < argc) delay1_ms = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--worker2-delay-ms") && i + 1 < argc) delay2_ms = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--floor-kb") && i + 1 < argc) floor_kb = std::strtoull(argv[++i], nullptr, 10);
        else if (!std::strcmp(argv[i], "--seconds") && i + 1 < argc) max_seconds = std::atoi(argv[++i]);
    }
    if (cert.empty() || key.empty() || ca.empty() || worker1.empty() || worker2.empty()) {
        std::cerr << "usage: --cert --key --ca --worker1 --worker2 [--worker1-config --worker2-config] [--port] [--client-cn]\n";
        return 2;
    }

    signal(SIGPIPE, SIG_IGN);
    const bool live = !worker1_config.empty() || !worker2_config.empty();
    if (live) {
        const char* env = std::getenv("UUUCLASS_S4_LIVE");
        if (!allow_live || !env || std::string(env) != "1") {
            std::cerr << "live refused: requires --allow-live and UUUCLASS_S4_LIVE=1\n";
            return 3;
        }
        if (worker1_config.empty() || worker2_config.empty() ||
            access(worker1_config.c_str(), R_OK) != 0 || access(worker2_config.c_str(), R_OK) != 0) {
            std::cerr << "live refused: two readable configs required\n";
            return 3;
        }
        if (max_seconds <= 0 || max_seconds > 60) { std::cerr << "live refused: deadline\n"; return 3; }
    }
    Worker w1{"worker-1"}, w2{"worker-2"};
    // Start workers sequentially; the SDK initialization path is not assumed
    // thread/process-safe just because two binaries exist.
    if (!memory_gate("before-worker-1", floor_kb, true) ||
        !spawn_worker(w1, worker1, worker1_config, live, delay1_ms)) {
        std::cerr << "worker-1 READY failed\n";
        stop_worker(w1);
        return 3;
    }
    if (!memory_gate("after-worker-1", floor_kb, false) ||
        !memory_gate("before-worker-2", floor_kb, true) ||
        !spawn_worker(w2, worker2, worker2_config, live, delay2_ms)) {
        std::cerr << "worker-2 READY failed\n";
        stop_worker(w1); stop_worker(w2);
        return 3;
    }
    if (!memory_gate("after-worker-2", floor_kb, false)) {
        stop_worker(w1); stop_worker(w2); return 3;
    }
    std::cout << "supervisor: both workers READY live=" << (live ? "1" : "0") << "\n";

    SSL_CTX* ctx = SSL_CTX_new(TLS_server_method());
    if (!ctx) return 4;
    SSL_CTX_set_min_proto_version(ctx, TLS1_3_VERSION);
    if (SSL_CTX_use_certificate_file(ctx, cert.c_str(), SSL_FILETYPE_PEM) != 1 ||
        SSL_CTX_use_PrivateKey_file(ctx, key.c_str(), SSL_FILETYPE_PEM) != 1 ||
        SSL_CTX_check_private_key(ctx) != 1 ||
        SSL_CTX_load_verify_locations(ctx, ca.c_str(), nullptr) != 1) {
        std::cerr << "TLS inputs invalid\n";
        SSL_CTX_free(ctx); stop_worker(w1); stop_worker(w2); return 5;
    }
    SSL_CTX_set_verify(ctx, SSL_VERIFY_PEER | SSL_VERIFY_FAIL_IF_NO_PEER_CERT, nullptr);
    const int listener = socket(AF_INET, SOCK_STREAM, 0);
    int one = 1;
    setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons(static_cast<uint16_t>(port));
    if (bind(listener, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 ||
        listen(listener, 1) != 0) {
        std::cerr << "bind failed\n";
        close(listener); SSL_CTX_free(ctx); stop_worker(w1); stop_worker(w2); return 6;
    }
    pollfd pfd{listener, POLLIN, 0};
    if (poll(&pfd, 1, 30000) <= 0) { close(listener); SSL_CTX_free(ctx); stop_worker(w1); stop_worker(w2); return 7; }
    const int client = accept(listener, nullptr, nullptr);
    close(listener);
    if (client < 0) { SSL_CTX_free(ctx); stop_worker(w1); stop_worker(w2); return 8; }
    timeval tv{2, 0};
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
    SSL* ssl = SSL_new(ctx);
    SSL_set_fd(ssl, client);
    if (SSL_accept(ssl) != 1) { std::cerr << "TLS accept failed\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_worker(w1); stop_worker(w2); return 9; }
    X509* peer = SSL_get_peer_certificate(ssl);
    char cn[256]{};
    if (!peer) return 10;
    X509_NAME_get_text_by_NID(X509_get_subject_name(peer), NID_commonName, cn, sizeof(cn));
    X509_free(peer);
    if (client_cn != cn) { std::cerr << "client CN mismatch\n"; return 11; }

    std::array<uint8_t, uuuclass::s3::kHeaderSize> header{};
    if (!read_exact_ssl(ssl, header.data(), header.size())) return 12;
    const uint32_t hello_size = uuuclass::s3::read_u32(header.data() + 24);
    std::vector<uint8_t> hello_bytes(header.begin(), header.end());
    hello_bytes.resize(hello_bytes.size() + hello_size);
    if (hello_size && !read_exact_ssl(ssl, hello_bytes.data() + uuuclass::s3::kHeaderSize, hello_size)) return 13;
    uuuclass::s3::Frame hello;
    if (!uuuclass::s3::decode(hello_bytes.data(), hello_bytes.size(), hello).ok ||
        hello.type != uuuclass::s3::FrameType::Hello || hello.payload.size() != 16) {
        std::cerr << "HELLO malformed\n"; return 14;
    }
    if (hello.sha256 != sha256_bytes(hello.payload.data(), hello.payload.size())) {
        std::cerr << "HELLO hash mismatch\n"; return 14;
    }
    const uint32_t width = uuuclass::s3::read_u32(hello.payload.data());
    const uint32_t height = uuuclass::s3::read_u32(hello.payload.data() + 4);
    const uint32_t fps = uuuclass::s3::read_u32(hello.payload.data() + 8);
    if (width != 1920 || height != 1080 || fps < 5 || fps > 30 || hello.payload[15] != 0) {
        std::cerr << "HELLO fields rejected\n"; return 14;
    }

    auto ready = uuuclass::s3::encode([] {
        uuuclass::s3::Frame f; f.type = uuuclass::s3::FrameType::Ready; return f;
    }());
    if (SSL_write(ssl, ready.data(), static_cast<int>(ready.size())) <= 0) return 15;

    uint64_t last_sequence = 0;
    int64_t last_timestamp = -1;
    bool synchronized = false;
    uint64_t accepted = 0;
    bool protocol_failed = false;
    const auto run_deadline = std::chrono::steady_clock::now() + std::chrono::seconds(max_seconds);
    while (std::chrono::steady_clock::now() < run_deadline) {
        if (!memory_gate("runtime", floor_kb, false)) { protocol_failed = true; break; }
        if (!read_exact_ssl(ssl, header.data(), header.size())) break;
        const uint32_t size = uuuclass::s3::read_u32(header.data() + 24);
        if (size > uuuclass::s3::kMaxPayloadBytes) { std::cerr << "oversize frame\n"; protocol_failed = true; break; }
        std::vector<uint8_t> bytes(header.begin(), header.end());
        bytes.resize(bytes.size() + size);
        if (size && !read_exact_ssl(ssl, bytes.data() + uuuclass::s3::kHeaderSize, size)) break;
        uuuclass::s3::Frame frame;
        const auto parsed = uuuclass::s3::decode(bytes.data(), bytes.size(), frame);
        if (!parsed.ok) { std::cerr << "wire decode failed: " << parsed.error << "\n"; protocol_failed = true; break; }
        if (frame.type == uuuclass::s3::FrameType::Stop) break;
        if (frame.type != uuuclass::s3::FrameType::Video) { std::cerr << "unexpected frame type\n"; protocol_failed = true; break; }
        if (frame.sequence <= last_sequence) { std::cerr << "sequence regression\n"; protocol_failed = true; break; }
        if (frame.timestamp_us <= last_timestamp) { std::cerr << "timestamp regression\n"; protocol_failed = true; break; }
        if (frame.sha256 != sha256_bytes(frame.payload.data(), frame.payload.size())) {
            std::cerr << "dispatch hash mismatch\n"; protocol_failed = true; break;
        }
        bool idr = false, sps = false, pps = false;
        std::string au_error;
        if (!uuuclass::s3::validate_video_payload(frame.payload, au_error, idr, sps, pps)) {
            std::cerr << "AU invalid: " << au_error << "\n"; protocol_failed = true; break;
        }
        if (idr && (!sps || !pps)) { std::cerr << "IDR without SPS/PPS\n"; protocol_failed = true; break; }
        if (!idr && !synchronized) { std::cerr << "inter frame before IDR\n"; protocol_failed = true; break; }
        const uint8_t expected_flags = (idr ? uuuclass::s3::kFlagIdr : 0) |
            (sps ? uuuclass::s3::kFlagSps : 0) | (pps ? uuuclass::s3::kFlagPps : 0);
        if (frame.flags != expected_flags) { std::cerr << "flag mismatch\n"; protocol_failed = true; break; }
        if (idr) synchronized = true;
        last_sequence = frame.sequence;
        last_timestamp = frame.timestamp_us;
        for (Worker* w : {&w1, &w2}) {
            if (!w->alive.load()) continue;
            enqueue(*w, bytes, frame.sequence, frame.sha256, idr);
        }
        if (w1.needs_keyframe.exchange(false) || w2.needs_keyframe.exchange(false)) {
            auto kf = uuuclass::s3::encode([] {
                uuuclass::s3::Frame f; f.type = uuuclass::s3::FrameType::KeyframeRequest; return f;
            }());
            if (SSL_write(ssl, kf.data(), static_cast<int>(kf.size())) <= 0) { protocol_failed = true; break; }
            std::cerr << "keyframe requested after bounded queue drop\n";
        }
        accepted++;
    }
    SSL_shutdown(ssl); SSL_free(ssl); close(client); SSL_CTX_free(ctx);
    // Give healthy writer queues a bounded chance to drain before termination.
    const auto drain_deadline = std::chrono::steady_clock::now() + std::chrono::seconds(2);
    while (std::chrono::steady_clock::now() < drain_deadline) {
        bool busy = false;
        for (Worker* w : {&w1, &w2}) {
            std::lock_guard<std::mutex> lock(w->mutex);
            if (!w->queue.empty()) busy = true;
        }
        if (!busy) break;
        usleep(50000);
    }
    const uint64_t r1 = w1.received.load();
    const uint64_t r2 = w2.received.load();
    const uint64_t d1 = w1.dropped.load();
    const uint64_t d2 = w2.dropped.load();
    const bool alive1 = w1.alive.load();
    const bool alive2 = w2.alive.load();
    stop_worker(w1); stop_worker(w2);
    std::cout << "supervisor: accepted=" << accepted << " worker1=" << r1 << " worker2=" << r2
              << " dropped1=" << d1 << " dropped2=" << d2
              << " alive1=" << alive1 << " alive2=" << alive2
              << " protocol_failed=" << protocol_failed << "\n";
    return (accepted > 0 && r1 == accepted && r2 == accepted && alive1 && alive2 && !protocol_failed) ? 0 : 16;
}
