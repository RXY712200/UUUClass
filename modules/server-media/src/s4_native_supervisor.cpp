// S.4 native one-ingress/two-worker supervisor (offline no-room mode).
// TLS 1.3 mTLS loopback -> bounded source validation -> two native worker
// processes. Each worker has its own stdin/stdout and can fail independently.
// Live RTC publication is performed by the worker's documented engine path.

#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <sys/stat.h>
#include <spawn.h>
#include <map>
extern char **environ;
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
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include "s3_wire.h"

namespace {
struct Worker;
void stop_worker(Worker& w);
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
    size_t max_bytes = 8 * 1024 * 1024;
    size_t queued_bytes = 0;
    bool awaiting_idr = false;
    bool needs_idr = true;
    bool recovery_pending = false;
    std::atomic<uint64_t> recovery_idrs{0};
    std::atomic<bool> needs_keyframe{false};
    std::mutex write_mutex;
    int exit_status = -1;
    uint64_t pss_kb = 0, rss_kb = 0, cpu_ticks_start = 0, cpu_ticks_end = 0;
    ~Worker() { stop_worker(*this); }
};

bool write_all(int fd, const uint8_t* data, size_t size) {
    size_t done = 0;
    const auto write_deadline=std::chrono::steady_clock::now()+std::chrono::seconds(2);
    while (done < size) {
        if(std::chrono::steady_clock::now()>=write_deadline)return false;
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
        if (w.buffer.size()>4096) return false;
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
            w->queued_bytes -= job.bytes->size();
        }
        if (!w->alive.load()) break;
        {
            std::lock_guard<std::mutex> lock(w->write_mutex);
            if (!write_all(w->in, job.bytes->data(), job.bytes->size())) { w->alive.store(false); break; }
        }
        std::string ack;
        while (read_line(*w, ack, 3000)) {
            if (ack.rfind("KEYFRAME", 0) == 0) { w->needs_keyframe.store(true); continue; }
            break;
        }
        if (ack.empty()) { w->alive.store(false); break; }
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
    if (!w.alive.load() || w.stop.load()) return false;
    std::lock_guard<std::mutex> lock(w.mutex);
    if ((w.needs_idr || w.awaiting_idr) && !idr) {
        w.dropped.fetch_add(1);
        return false;
    }
    if (idr) {
        // A fresh IDR is the recovery point; discard stale dependent inter AUs.
        if (w.recovery_pending) { w.recovery_idrs.fetch_add(1); w.recovery_pending = false; }
        w.queue.clear();
        w.queued_bytes = 0;
        w.awaiting_idr = false;
        w.needs_idr = false;
    }
    if (w.queue.size() >= w.max_queue || w.queued_bytes + bytes.size() > w.max_bytes) {
        w.dropped.fetch_add(1);
        w.awaiting_idr = true;
        w.recovery_pending = true;
        w.needs_keyframe.store(true);
        w.queue.clear();
        w.queued_bytes = 0;
        return false;
    }
    auto copy = std::make_shared<std::vector<uint8_t>>(bytes);
    w.queued_bytes += copy->size();
    w.queue.push_back(Job{std::move(copy), sequence, hash, idr});
    w.ready.notify_one();
    return true;
}

bool spawn_worker(Worker& w, const std::string& path, const std::string& config,
                  bool live, int delay_ms) {
    int in_pipe[2], out_pipe[2];
    if (pipe2(in_pipe, O_CLOEXEC) != 0 || pipe2(out_pipe, O_CLOEXEC) != 0) return false;
    posix_spawn_file_actions_t actions;
    posix_spawn_file_actions_init(&actions);
    posix_spawn_file_actions_adddup2(&actions,in_pipe[0],0);
    posix_spawn_file_actions_adddup2(&actions,out_pipe[1],1);
    posix_spawn_file_actions_addclose(&actions,in_pipe[1]);
    posix_spawn_file_actions_addclose(&actions,out_pipe[0]);
    std::string delay = std::to_string(delay_ms);
    std::vector<std::string> args{path,live?"--live":"--offline","--id",w.id,"--delay-ms",delay};
    if(live) {args.push_back("--allow-live");args.push_back("--config");args.push_back(config);}
    std::vector<char*> av;for(auto& a:args)av.push_back(a.data());av.push_back(nullptr);
    const int spawned=posix_spawn(&w.pid,path.c_str(),&actions,nullptr,av.data(),environ);
    posix_spawn_file_actions_destroy(&actions);
    if(spawned) { close(in_pipe[0]);close(in_pipe[1]);close(out_pipe[0]);close(out_pipe[1]);w.pid=-1;return false; }
    close(in_pipe[0]); close(out_pipe[1]);
    w.in = in_pipe[1]; w.out = out_pipe[0];
    fcntl(w.in, F_SETFL, fcntl(w.in, F_GETFL, 0) | O_NONBLOCK);
    fcntl(w.out, F_SETFL, fcntl(w.out, F_GETFL, 0) | O_NONBLOCK);
    std::string line;
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(15);
    bool saw_ready = false;
    while (std::chrono::steady_clock::now() < deadline) {
        const int remain = static_cast<int>(std::chrono::duration_cast<std::chrono::milliseconds>(
            deadline - std::chrono::steady_clock::now()).count());
        if (!read_line(w, line, std::max(1, remain))) break;
        std::cerr << "worker " << w.id << " line=" << line << "\n";
        if (line == ("READY " + w.id)) { saw_ready = true; break; }
    }
    if (!saw_ready) {
        kill(w.pid, SIGKILL); waitpid(w.pid, nullptr, 0);
        w.pid=-1; w.exit_status=137; close(w.in);close(w.out);w.in=w.out=-1;
        return false;
    }
    w.alive.store(true);
    w.writer = std::thread(worker_writer, &w);
    return true;
}

void stop_worker(Worker& w) {
    if (w.pid <= 0 && w.in < 0 && w.out < 0) return;
    // First stop the sole writer (one in-flight bounded write/ACK), then wire STOP.
    // Never read/write the worker pipes from two threads at once.
    { std::lock_guard<std::mutex> lock(w.mutex); w.queue.clear();w.queued_bytes=0;w.stop.store(true); }
    w.ready.notify_all();
    if(w.writer.joinable()) w.writer.join();
    if(w.in>=0) {
        auto frame=uuuclass::s3::encode([]{uuuclass::s3::Frame f;f.type=uuuclass::s3::FrameType::Stop;return f;}());
        write_all(w.in,frame.data(),frame.size()); close(w.in);w.in=-1;
    }
    w.alive.store(false);
    if (w.pid > 0) {
        int status = 0;
        const auto grace_until = std::chrono::steady_clock::now() + std::chrono::seconds(3);
        while (std::chrono::steady_clock::now() < grace_until) {
            const pid_t r = waitpid(w.pid, &status, WNOHANG);
            if (r == w.pid) { w.exit_status = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status); break; }
            usleep(100000);
        }
        if (w.exit_status < 0) {
            kill(w.pid, SIGTERM);
            usleep(300000);
            if (waitpid(w.pid, &status, WNOHANG) == w.pid) {
                w.exit_status = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
            } else {
                kill(w.pid, SIGKILL); waitpid(w.pid, &status, 0);
                w.exit_status = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
            }
        }
        w.pid = -1;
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

struct MemoryWatch {
    std::atomic<bool> stop{false};
    std::atomic<bool> low{false};
    std::thread thread;
    MemoryWatch(uint64_t floor_kb, uint64_t total_kb) {
        thread = std::thread([this, floor_kb, total_kb] {
            while (!stop.load()) {
                uint64_t total = 0, avail = 0;
                if (!read_mem(total, avail) || total == 0 || avail < floor_kb ||
                    static_cast<double>(avail) / static_cast<double>(total) < 0.25) {
                    low.store(true);
                }
                for (int i = 0; i < 10 && !stop.load(); ++i) usleep(100000);
            }
        });
    }
    ~MemoryWatch() { stop.store(true); if (thread.joinable()) thread.join(); }
};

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


bool sample_worker_resources(Worker& w, bool start) {
    if (w.pid <= 0) return false;
    {
        std::ifstream sm("/proc/" + std::to_string(w.pid) + "/smaps_rollup");
        std::string key; uint64_t value = 0; std::string unit;
        std::string line;
        while (std::getline(sm,line)) {
            std::istringstream row(line); if(!(row>>key>>value>>unit)) continue;
            if (key == "Pss:") w.pss_kb = value;
            if (key == "Rss:") w.rss_kb = value;
        }
        if (w.rss_kb == 0) {
            std::ifstream status("/proc/" + std::to_string(w.pid) + "/status");
            while (std::getline(status, line)) {
                if (line.rfind("VmRSS:", 0) == 0) {
                    std::istringstream vs(line.substr(6));
                    vs >> w.rss_kb;
                }
            }
        }
    }
    std::ifstream st("/proc/" + std::to_string(w.pid) + "/stat");
    std::string line;
    if (!std::getline(st, line)) return false;
    std::istringstream iss(line);
    std::string token;
    uint64_t ticks = 0;
    for (int field = 1; field <= 15 && iss >> token; ++field) {
        if (field == 14 || field == 15) ticks += std::strtoull(token.c_str(), nullptr, 10);
    }
    if (start) w.cpu_ticks_start = ticks; else w.cpu_ticks_end = ticks;
    return true;
}
bool read_net(uint64_t& rx, uint64_t& tx) {
    std::ifstream in("/sys/class/net/eth0/statistics/rx_bytes");
    if (!(in >> rx)) return false;
    std::ifstream out("/sys/class/net/eth0/statistics/tx_bytes");
    return static_cast<bool>(out >> tx);
}

std::string config_value(const std::string& path, const std::string& key) {
    std::ifstream in(path);
    std::string line;
    while (std::getline(in, line)) {
        const auto eq = line.find('=');
        if (eq == std::string::npos) continue;
        if (line.substr(0, eq) == key) return line.substr(eq + 1);
    }
    return {};
}
bool live_config_ok(const std::vector<std::string>& configs, int max_seconds, bool formal, bool require_pool = true) {
    const char* allowed_env = std::getenv("UUUCLASS_S4_ALLOWED_APP_IDS");
    if (!allowed_env || !*allowed_env) { std::cerr << "live refused: UUUCLASS_S4_ALLOWED_APP_IDS missing\n"; return false; }
    const std::string allowed = allowed_env;
    auto listed = [&](const std::string& id) {
        std::string::size_type pos = 0;
        while (pos <= allowed.size()) {
            const auto comma = allowed.find(',', pos);
            const auto item = allowed.substr(pos, comma == std::string::npos ? std::string::npos : comma - pos);
            if (item == id) return true;
            if (comma == std::string::npos) break;
            pos = comma + 1;
        }
        return false;
    };
    int total_budget = 0;
    std::vector<std::string> ids;
    const bool formal_mode = formal;
    int formal_max_seconds = 3600;
    int formal_total_budget = 100000;
    if (const char* v = std::getenv("UUUCLASS_FORMAL_MAX_SECONDS")) formal_max_seconds = std::atoi(v);
    if (const char* v = std::getenv("UUUCLASS_FORMAL_TOTAL_BUDGET")) formal_total_budget = std::atoi(v);
    if (formal_mode && ((require_pool && configs.size() != 15) || formal_max_seconds < 10 || formal_max_seconds > 3600 || formal_total_budget <= 0)) {
        std::cerr << "live refused: formal 15-slot policy invalid\n"; return false;
    }
    for (const auto& path : configs) {
        if (access(path.c_str(), R_OK) != 0) { std::cerr << "live refused: unreadable config\n"; return false; }
        const std::string id = config_value(path, "APP_ID");
        if (id.empty() || !listed(id)) { std::cerr << "live refused: AppId missing/not allowed\n"; return false; }
        for (const auto& prior : ids) if (prior == id) { std::cerr << "live refused: duplicate AppId\n"; return false; }
        ids.push_back(id);
        const std::string sec = config_value(path, "MAX_SECONDS");
        const std::string bud = config_value(path, "BUDGET_PARTICIPANT_MINUTES");
        const int sec_v = std::atoi(sec.c_str());
        const int bud_v = std::atoi(bud.c_str());
        const int session_cap = formal_mode ? formal_max_seconds : max_seconds;
        if (sec.empty() || bud.empty() || sec_v <= 0 || sec_v > session_cap || bud_v <= 0 ||
            (!formal_mode && bud_v > 8)) {
            std::cerr << "live refused: invalid config budget/scope\n"; return false;
        }
        total_budget += bud_v;
    }
    if ((formal_mode ? total_budget > formal_total_budget : total_budget > 8)) {
        std::cerr << "live refused: aggregate budget above policy\n"; return false;
    }
    return true;
}
bool read_exact_ssl(SSL* ssl, uint8_t* data, size_t size) {
    size_t done = 0;
    while (done < size) {
        const int n = SSL_read(ssl, data + done, static_cast<int>(size - done));
        if (n <= 0) { std::cerr << "S5_TLS_READ_FAILED ssl=" << SSL_get_error(ssl,n) << " errno=" << errno << " bytes=" << done << "/" << size << "\n"; return false; }
        done += static_cast<size_t>(n);
    }
    return true;
}
} // namespace

#include "s5_native.inc"

int main(int argc, char** argv) {
    for(int i=1;i<argc;++i) if(!std::strcmp(argv[i],"--s5-control-fd")) return s5_main(argc,argv);
    std::string cert, key, ca, client_cn = "teacher-test", ready_file;
    std::string worker_binary, worker_configs_csv, worker1_config, worker2_config, control_file, control_ack;
    std::string worker1, worker2;
    int port = 19449, max_seconds = 60, worker_count = 0;
    int delay1_ms = 0, delay2_ms = 0;
    uint64_t floor_kb = 200 * 1024;
    uint64_t startup_reserve_kb = 40 * 1024;
    bool allow_live = false;
    bool formal = false;
    for (int i = 1; i < argc; ++i) {
        if (!std::strcmp(argv[i], "--cert") && i + 1 < argc) cert = argv[++i];
        else if (!std::strcmp(argv[i], "--key") && i + 1 < argc) key = argv[++i];
        else if (!std::strcmp(argv[i], "--ca") && i + 1 < argc) ca = argv[++i];
        else if (!std::strcmp(argv[i], "--worker-binary") && i + 1 < argc) worker_binary = argv[++i];
        else if (!std::strcmp(argv[i], "--worker1") && i + 1 < argc) worker1 = argv[++i];
        else if (!std::strcmp(argv[i], "--worker2") && i + 1 < argc) worker2 = argv[++i];
        else if (!std::strcmp(argv[i], "--worker-configs") && i + 1 < argc) worker_configs_csv = argv[++i];
        else if (!std::strcmp(argv[i], "--worker1-config") && i + 1 < argc) worker1_config = argv[++i];
        else if (!std::strcmp(argv[i], "--worker2-config") && i + 1 < argc) worker2_config = argv[++i];
        else if (!std::strcmp(argv[i], "--workers") && i + 1 < argc) worker_count = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--port") && i + 1 < argc) port = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--client-cn") && i + 1 < argc) client_cn = argv[++i];
        else if (!std::strcmp(argv[i], "--allow-live")) allow_live = true;
        else if (!std::strcmp(argv[i], "--formal")) formal = true;
        else if (!std::strcmp(argv[i], "--worker1-delay-ms") && i + 1 < argc) delay1_ms = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--worker2-delay-ms") && i + 1 < argc) delay2_ms = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--floor-kb") && i + 1 < argc) floor_kb = std::strtoull(argv[++i], nullptr, 10);
        else if (!std::strcmp(argv[i], "--startup-reserve-kb") && i + 1 < argc) startup_reserve_kb = std::strtoull(argv[++i], nullptr, 10);
        else if (!std::strcmp(argv[i], "--seconds") && i + 1 < argc) max_seconds = std::atoi(argv[++i]);
        else if (!std::strcmp(argv[i], "--ready-file") && i + 1 < argc) ready_file = argv[++i];
        else if (!std::strcmp(argv[i], "--control-file") && i + 1 < argc) control_file = argv[++i];
        else if (!std::strcmp(argv[i], "--control-ack") && i + 1 < argc) control_ack = argv[++i];
    }
    if(!control_file.empty() || !control_ack.empty()) { std::cerr<<"legacy file IPC disabled; use private S5 control fd\n";return 2;}
    std::vector<std::string> configs;
    if (!worker_configs_csv.empty()) {
        std::string::size_type pos = 0;
        while (pos <= worker_configs_csv.size()) {
            const auto comma = worker_configs_csv.find(',', pos);
            configs.push_back(worker_configs_csv.substr(pos, comma == std::string::npos ? std::string::npos : comma - pos));
            if (comma == std::string::npos) break;
            pos = comma + 1;
        }
    }
    if (!worker1_config.empty()) configs.push_back(worker1_config);
    if (!worker2_config.empty()) configs.push_back(worker2_config);
    if (worker_binary.empty()) worker_binary = !worker1.empty() ? worker1 : worker2;
    if (configs.empty()) {
        if (worker_count == 0 && control_file.empty()) worker_count = 2;
    } else {
        if (worker_count != 0 && worker_count != static_cast<int>(configs.size())) {
            std::cerr << "worker count/config mismatch\n"; return 2;
        }
        worker_count = static_cast<int>(configs.size());
    }
    if (worker_count < 0 || worker_count > 15) { std::cerr << "worker count must be 0..15\n"; return 2; }
    if (worker_count == 0 && control_file.empty()) { std::cerr << "zero workers requires --control-file\n"; return 2; }
    if (cert.empty() || key.empty() || ca.empty() || worker_binary.empty()) {
        std::cerr << "usage: --cert --key --ca --worker-binary [--workers N | --worker-configs a,b,...] [--port] [--allow-live] [--ready-file]\n";
        return 2;
    }

    signal(SIGPIPE, SIG_IGN);
    const auto supervisor_start = std::chrono::steady_clock::now();
    const bool live = !configs.empty();
    if (live && !control_file.empty()) { std::cerr << "control mode is offline-only\n"; return 3; }
    if (live) {
        const char* env = std::getenv("UUUCLASS_S4_LIVE");
        if (!allow_live || !env || std::string(env) != "1") {
            std::cerr << "live refused: requires --allow-live and UUUCLASS_S4_LIVE=1\n";
            return 3;
        }
        if (max_seconds <= 0 || max_seconds > 60) { std::cerr << "live refused: deadline\n"; return 3; }
        if (!live_config_ok(configs, max_seconds, formal)) return 3;
    }
    if (floor_kb < 200 * 1024) { std::cerr << "floor below fixed 200 MiB refused\n"; return 3; }
    uint64_t watch_total = 0, watch_avail = 0;
    if (!read_mem(watch_total, watch_avail) || watch_avail < floor_kb + startup_reserve_kb) {
        std::cerr << "memory admission failed before startup\n"; return 3;
    }
    MemoryWatch watchdog(floor_kb, watch_total);
    uint64_t net_rx_start = 0, net_tx_start = 0, net_rx_end = 0, net_tx_end = 0;
    read_net(net_rx_start, net_tx_start);

    std::vector<std::unique_ptr<Worker>> workers;
    workers.reserve(static_cast<size_t>(worker_count));
    for (int i = 0; i < worker_count; ++i) {
        auto w = std::make_unique<Worker>();
        w->id = "worker-" + std::to_string(i + 1);
        workers.push_back(std::move(w));
    }
    auto stop_all = [&]() { for (auto& w : workers) stop_worker(*w); };
    auto any_keyframe = [&]() {
        bool need = false;
        for (auto& w : workers) need = w->needs_keyframe.exchange(false) || need;
        return need;
    };
    const auto hard_deadline = supervisor_start + std::chrono::seconds(max_seconds);
    auto start_workers = [&]() -> bool {
        if (!control_file.empty()) return true;
        for (int i = 0; i < worker_count; ++i) {
            if (std::chrono::steady_clock::now() >= hard_deadline) { std::cerr << "hard deadline before worker start\n"; return false; }
            uint64_t total = 0, avail = 0;
            if (watchdog.low.load() || !read_mem(total, avail) || avail < floor_kb + startup_reserve_kb ||
                static_cast<double>(avail) / static_cast<double>(total) < 0.35) {
                std::cerr << "memory reserve/start-ratio admission failed for " << workers[i]->id << "\n";
                return false;
            }
            const int delay = i == 0 ? delay1_ms : (i == 1 ? delay2_ms : 0);
            const std::string cfg = live ? configs[static_cast<size_t>(i)] : std::string();
            if (!spawn_worker(*workers[i], worker_binary, cfg, live, delay)) {
                std::cerr << workers[i]->id << " READY failed\n";
                return false;
            }
            sample_worker_resources(*workers[i], true);
            // Sequential post-READY observation: 5s live, shorter offline.
            usleep(live ? 5 * 1000 * 1000 : 300 * 1000);
            if (watchdog.low.load()) { std::cerr << "memory watchdog low after " << workers[i]->id << "\n"; return false; }
        }
        std::cout << "supervisor: workers READY=" << worker_count << " live=" << (live ? "1" : "0") << "\n";
        return true;
    };
    if (!live && !control_file.empty()) { std::ofstream cf(control_file, std::ios::app); }
    if (!live && !start_workers()) { stop_all(); return 3; }

    SSL_CTX* ctx = SSL_CTX_new(TLS_server_method());
    if (!ctx) { stop_all(); return 4; }
    SSL_CTX_set_min_proto_version(ctx, TLS1_3_VERSION);
    if (SSL_CTX_use_certificate_file(ctx, cert.c_str(), SSL_FILETYPE_PEM) != 1 ||
        SSL_CTX_use_PrivateKey_file(ctx, key.c_str(), SSL_FILETYPE_PEM) != 1 ||
        SSL_CTX_check_private_key(ctx) != 1 ||
        SSL_CTX_load_verify_locations(ctx, ca.c_str(), nullptr) != 1) {
        std::cerr << "TLS inputs invalid\n";
        SSL_CTX_free(ctx); stop_all(); return 5;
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
        close(listener); SSL_CTX_free(ctx); stop_all(); return 6;
    }
    if (!ready_file.empty()) { std::ofstream rf(ready_file); rf << "LISTENER_READY\n"; }
    pollfd pfd{listener, POLLIN, 0};
    const int accept_remaining = static_cast<int>(std::max<int64_t>(1, std::chrono::duration_cast<std::chrono::milliseconds>(hard_deadline - std::chrono::steady_clock::now()).count()));
    if (poll(&pfd, 1, std::min(30000, accept_remaining)) <= 0) { close(listener); SSL_CTX_free(ctx); stop_all(); return 7; }
    const int client = accept(listener, nullptr, nullptr);
    close(listener);
    if (client < 0) { SSL_CTX_free(ctx); stop_all(); return 8; }
    timeval tv{2, 0};
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
    SSL* ssl = SSL_new(ctx);
    SSL_set_fd(ssl, client);
    if (SSL_accept(ssl) != 1) { std::cerr << "TLS accept failed\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 9; }
    X509* peer = SSL_get_peer_certificate(ssl);
    char cn[256]{};
    if (!peer) { SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 10; }
    X509_NAME_get_text_by_NID(X509_get_subject_name(peer), NID_commonName, cn, sizeof(cn));
    X509_free(peer);
    if (client_cn != cn) { std::cerr << "client CN mismatch\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 11; }

    std::array<uint8_t, uuuclass::s3::kHeaderSize> header{};
    if (!read_exact_ssl(ssl, header.data(), header.size())) { SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 12; }
    const uint32_t hello_size = uuuclass::s3::read_u32(header.data() + 24);
    if (hello_size != 16) { std::cerr << "HELLO size rejected\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 13; }
    std::vector<uint8_t> hello_bytes(header.begin(), header.end());
    hello_bytes.resize(hello_bytes.size() + hello_size);
    if (hello_size && !read_exact_ssl(ssl, hello_bytes.data() + uuuclass::s3::kHeaderSize, hello_size)) { SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 13; }
    uuuclass::s3::Frame hello;
    if (!uuuclass::s3::decode(hello_bytes.data(), hello_bytes.size(), hello).ok ||
        hello.type != uuuclass::s3::FrameType::Hello || hello.payload.size() != 16) {
        std::cerr << "HELLO malformed\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 14;
    }
    if (hello.sha256 != sha256_bytes(hello.payload.data(), hello.payload.size())) {
        std::cerr << "HELLO hash mismatch\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 14;
    }
    const uint32_t width = uuuclass::s3::read_u32(hello.payload.data());
    const uint32_t height = uuuclass::s3::read_u32(hello.payload.data() + 4);
    const uint32_t fps = uuuclass::s3::read_u32(hello.payload.data() + 8);
    const uint32_t codec = uuuclass::s3::read_u32(hello.payload.data() + 12);
    if (width != 1920 || height != 1080 || fps < 5 || fps > 30 || codec != 1) {
        std::cerr << "HELLO fields rejected\n"; SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 14;
    }
    if (live && !start_workers()) { SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 3; }

    auto ready = uuuclass::s3::encode([] { uuuclass::s3::Frame f; f.type = uuuclass::s3::FrameType::Ready; return f; }());
    if (SSL_write(ssl, ready.data(), static_cast<int>(ready.size())) <= 0) { SSL_free(ssl); close(client); SSL_CTX_free(ctx); stop_all(); return 15; }

    uint64_t control_offset = 0;
    bool control_stop = false;
    auto poll_control = [&]() {
        if (control_file.empty() || control_stop) return;
        std::ifstream cf(control_file);
        if (!cf) return;
        cf.seekg(static_cast<std::streamoff>(control_offset));
        std::string line;
        auto ack = [&](uint64_t gen, const std::string& op, const std::string& id, const std::string& status) {
            if (control_ack.empty()) return;
            std::ofstream out(control_ack, std::ios::app);
            out << "ACK " << gen << " " << op << " " << id << " " << status << "\n";
        };
        while (std::getline(cf, line)) {
            const auto pos = cf.tellg();
            if (pos >= 0) control_offset = static_cast<uint64_t>(pos);
            std::istringstream iss(line);
            std::string cmd, first, id;
            uint64_t gen = 0;
            iss >> cmd >> first;
            if (first.find_first_not_of("0123456789") == std::string::npos) {
                gen = std::strtoull(first.c_str(), nullptr, 10);
                iss >> id;
            } else {
                id = first;
            }
            if (cmd == "ADD") {
                if (id.empty()) { ack(gen, "ADD", "", "BAD-ID"); continue; }
                if (workers.size() >= 15) { ack(gen, "ADD", id, "CAP"); continue; }
                bool duplicate_alive = false;
                for (auto& existing : workers) {
                    if (existing->id == id) {
                        if (existing->alive.load()) duplicate_alive = true;
                        else { stop_worker(*existing); existing.reset(); }
                    }
                }
                workers.erase(std::remove_if(workers.begin(), workers.end(), [](const auto& p){ return !p; }), workers.end());
                if (duplicate_alive) { ack(gen, "ADD", id, "DUPLICATE"); continue; }
                auto w = std::make_unique<Worker>();
                w->id = id;
                if (!spawn_worker(*w, worker_binary, std::string(), false, 0)) { ack(gen, "ADD", id, "FAIL"); continue; }
                sample_worker_resources(*w, true);
                workers.push_back(std::move(w));
                ack(gen, "ADD", id, "READY");
            } else if (cmd == "DRAIN") {
                bool found = false;
                for (auto& w : workers) if (w->id == id) { sample_worker_resources(*w, false); stop_worker(*w); found = true; }
                ack(gen, "DRAIN", id, found ? "STOPPED" : "UNKNOWN");
            } else if (cmd == "STOP") {
                control_stop = true;
                ack(gen, "STOP", "-", "OK");
            } else {
                ack(gen, "UNKNOWN", id, "ERROR");
            }
        }
        cf.clear(); cf.seekg(0, std::ios::end);
        const auto endpos = cf.tellg();
        if (endpos >= 0) control_offset = static_cast<uint64_t>(endpos);
    };
    uint64_t last_sequence = 0;
    int64_t last_timestamp = -1;
    bool synchronized = false;
    uint64_t accepted = 0;
    bool protocol_failed = false;
    bool stop_received = false;
    const auto run_deadline = supervisor_start + std::chrono::seconds(max_seconds);
    while (std::chrono::steady_clock::now() < run_deadline) {
        poll_control();
        if (control_stop) break;
        if (watchdog.low.load()) { std::cerr << "memory watchdog low during run\n"; protocol_failed = true; break; }
        if (!read_exact_ssl(ssl, header.data(), header.size())) break;
        const uint32_t size = uuuclass::s3::read_u32(header.data() + 24);
        if (size > uuuclass::s3::kMaxPayloadBytes) { std::cerr << "oversize frame\n"; protocol_failed = true; break; }
        std::vector<uint8_t> bytes(header.begin(), header.end());
        bytes.resize(bytes.size() + size);
        if (size && !read_exact_ssl(ssl, bytes.data() + uuuclass::s3::kHeaderSize, size)) break;
        uuuclass::s3::Frame frame;
        const auto parsed = uuuclass::s3::decode(bytes.data(), bytes.size(), frame);
        if (!parsed.ok) { std::cerr << "wire decode failed: " << parsed.error << "\n"; protocol_failed = true; break; }
        if (frame.type == uuuclass::s3::FrameType::Stop) { stop_received = true; break; }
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
        for (auto& w : workers) if (w->alive.load()) enqueue(*w, bytes, frame.sequence, frame.sha256, idr);
        if (any_keyframe()) {
            auto kf = uuuclass::s3::encode([] { uuuclass::s3::Frame f; f.type = uuuclass::s3::FrameType::KeyframeRequest; return f; }());
            if (SSL_write(ssl, kf.data(), static_cast<int>(kf.size())) <= 0) { protocol_failed = true; break; }
            std::cerr << "keyframe requested after bounded queue drop\n";
        }
        accepted++;
    }
    SSL_shutdown(ssl); SSL_free(ssl); close(client); SSL_CTX_free(ctx);
    const auto drain_deadline = std::chrono::steady_clock::now() + std::chrono::seconds(2);
    while (std::chrono::steady_clock::now() < drain_deadline) {
        bool busy = false;
        for (auto& w : workers) { std::lock_guard<std::mutex> lock(w->mutex); if (!w->queue.empty()) busy = true; }
        if (!busy) break;
        usleep(50000);
    }
    bool all_alive = true;
    for (auto& w : workers) { if (!w->alive.load()) all_alive = false; sample_worker_resources(*w, false); }
    read_net(net_rx_end, net_tx_end);
    stop_all();
    bool all_exact = true;
    bool all_exit = true;
    for (auto& w : workers) {
        std::cout << "worker " << w->id << " received=" << w->received.load()
                  << " dropped=" << w->dropped.load()
                  << " recovery=" << w->recovery_idrs.load()
                  << " exit=" << w->exit_status
                  << " pss_kb=" << w->pss_kb << " rss_kb=" << w->rss_kb
                  << " cpu_ticks=" << (w->cpu_ticks_end >= w->cpu_ticks_start ? w->cpu_ticks_end - w->cpu_ticks_start : 0)
                  << "\n";
        if (w->received.load() != accepted) all_exact = false;
        if (w->exit_status != 0) all_exit = false;
    }
    std::cout << "supervisor: net_rx_delta=" << (net_rx_end >= net_rx_start ? net_rx_end - net_rx_start : 0)
              << " net_tx_delta=" << (net_tx_end >= net_tx_start ? net_tx_end - net_tx_start : 0) << "\n";
    std::cout << "supervisor: accepted=" << accepted << " workers=" << worker_count
              << " all_exact=" << all_exact << " all_exit=" << all_exit
              << " stop=" << stop_received << " protocol_failed=" << protocol_failed << "\n";
    if (!control_file.empty()) {
        return (accepted > 0 && stop_received && !protocol_failed) ? 0 : 16;
    }
    return (accepted > 0 && all_exact && all_exit && all_alive && stop_received && !protocol_failed) ? 0 : 16;
}
