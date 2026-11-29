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
#include <cerrno>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <string>
#include <vector>

#include "s3_wire.h"

namespace {
struct Worker {
    std::string id;
    pid_t pid = -1;
    int in = -1;
    int out = -1;
    bool alive = false;
    std::string buffer;
    uint64_t received = 0;
    std::string last_hash;
};

bool write_all(int fd, const uint8_t* data, size_t size) {
    size_t done = 0;
    while (done < size) {
        const ssize_t n = write(fd, data + done, size - done);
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

bool spawn_worker(Worker& w, const std::string& path, const std::string& config) {
    int in_pipe[2], out_pipe[2];
    if (pipe(in_pipe) != 0 || pipe(out_pipe) != 0) return false;
    w.pid = fork();
    if (w.pid == 0) {
        dup2(in_pipe[0], 0);
        dup2(out_pipe[1], 1);
        close(in_pipe[0]); close(in_pipe[1]);
        close(out_pipe[0]); close(out_pipe[1]);
        if (config.empty()) {
            execl(path.c_str(), path.c_str(), "--offline", "--id", w.id.c_str(), nullptr);
        } else {
            execl(path.c_str(), path.c_str(), "--config", config.c_str(), "--id", w.id.c_str(), nullptr);
        }
        _exit(127);
    }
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
        // The SDK may write version banner lines before the worker READY.
        if (line.rfind("READY", 0) == 0) { saw_ready = true; break; }
    }
    if (!saw_ready) {
        kill(w.pid, SIGKILL); waitpid(w.pid, nullptr, 0);
        return false;
    }
    w.alive = true;
    return true;
}

void stop_worker(Worker& w) {
    if (w.in >= 0) { close(w.in); w.in = -1; }
    if (w.pid > 0) {
        // Bounded cleanup: do not wait indefinitely for a worker that did not
        // observe EOF or is stuck in SDK teardown.
        kill(w.pid, SIGTERM);
        int status = 0;
        for (int i = 0; i < 20; ++i) {
            const pid_t r = waitpid(w.pid, &status, WNOHANG);
            if (r == w.pid) break;
            usleep(100000);
        }
        if (waitpid(w.pid, &status, WNOHANG) == 0) kill(w.pid, SIGKILL);
        waitpid(w.pid, &status, 0);
        w.alive = false;
    }
    if (w.out >= 0) { close(w.out); w.out = -1; }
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
    int port = 19449;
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
    }
    if (cert.empty() || key.empty() || ca.empty() || worker1.empty() || worker2.empty()) {
        std::cerr << "usage: --cert --key --ca --worker1 --worker2 [--worker1-config --worker2-config] [--port] [--client-cn]\n";
        return 2;
    }

    Worker w1{"worker-1"}, w2{"worker-2"};
    // Start workers sequentially; the SDK initialization path is not assumed
    // thread/process-safe just because two binaries exist.
    if (!spawn_worker(w1, worker1, worker1_config)) {
        std::cerr << "worker-1 READY failed\n";
        stop_worker(w1);
        return 3;
    }
    if (!spawn_worker(w2, worker2, worker2_config)) {
        std::cerr << "worker-2 READY failed\n";
        stop_worker(w1); stop_worker(w2);
        return 3;
    }
    std::cout << "supervisor: both workers READY\n";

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
        hello.type != uuuclass::s3::FrameType::Hello) return 14;

    auto ready = uuuclass::s3::encode([] {
        uuuclass::s3::Frame f; f.type = uuuclass::s3::FrameType::Ready; return f;
    }());
    if (SSL_write(ssl, ready.data(), static_cast<int>(ready.size())) <= 0) return 15;

    uint64_t last_sequence = 0;
    bool synchronized = false;
    uint64_t accepted = 0;
    while (true) {
        if (!read_exact_ssl(ssl, header.data(), header.size())) break;
        const uint32_t size = uuuclass::s3::read_u32(header.data() + 24);
        if (size > uuuclass::s3::kMaxPayloadBytes) break;
        std::vector<uint8_t> bytes(header.begin(), header.end());
        bytes.resize(bytes.size() + size);
        if (size && !read_exact_ssl(ssl, bytes.data() + uuuclass::s3::kHeaderSize, size)) break;
        uuuclass::s3::Frame frame;
        const auto parsed = uuuclass::s3::decode(bytes.data(), bytes.size(), frame);
        if (!parsed.ok) break;
        if (frame.type == uuuclass::s3::FrameType::Stop) break;
        if (frame.type != uuuclass::s3::FrameType::Video) break;
        if (frame.sequence <= last_sequence) break;
        bool idr = false, sps = false, pps = false;
        std::string au_error;
        if (!uuuclass::s3::validate_video_payload(frame.payload, au_error, idr, sps, pps)) break;
        if (idr && (!sps || !pps)) break;
        if (!idr && !synchronized) break;
        if (idr) synchronized = true;
        last_sequence = frame.sequence;
        for (Worker* w : {&w1, &w2}) {
            if (!w->alive) continue;
            if (!write_all(w->in, bytes.data(), bytes.size())) { w->alive = false; continue; }
            std::string ack;
            if (!read_line(*w, ack, 2000)) { w->alive = false; continue; }
            // ACK <seq> <hash>; reject malformed or mismatched worker output.
            unsigned long long seq = 0;
            char hash[65]{};
            if (std::sscanf(ack.c_str(), "ACK %llu %64s", &seq, hash) != 2 ||
                seq != frame.sequence || std::string(hash) != [] (const std::array<uint8_t, 32>& h) {
                    static const char* d = "0123456789abcdef"; std::string s;
                    for (auto b : h) { s += d[b >> 4]; s += d[b & 15]; } return s;
                }(frame.sha256)) {
                w->alive = false;
                continue;
            }
            w->received++;
            w->last_hash = hash;
        }
        accepted++;
    }
    SSL_shutdown(ssl); SSL_free(ssl); close(client); SSL_CTX_free(ctx);
    const uint64_t r1 = w1.received, r2 = w2.received;
    stop_worker(w1); stop_worker(w2);
    std::cout << "supervisor: accepted=" << accepted << " worker1=" << r1 << " worker2=" << r2 << "\n";
    return (accepted > 0 && r1 > 0 && r2 > 0) ? 0 : 16;
}
