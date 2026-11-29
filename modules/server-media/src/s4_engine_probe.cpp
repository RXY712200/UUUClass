// uuu-class S.4 offline engine-capacity probe.
//
// Loads the official Linux Server SDK and initializes N RTC engines with one
// AppId. It never creates a room, joins a room, publishes media or requests a
// token. Use only for offline resource characterization.
//
// Build on the VPS with scripts/build-s4-linux.sh.

#include <atomic>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <map>
#include <string>
#include <thread>
#include <vector>

#include "bytertc_engine.h"

namespace {

struct EngineEvents final : public bytertc::IRTCEngineEventHandler {
    void onError(int code) override { errors_.fetch_add(1); std::cerr << "engine error=" << code << "\n"; }
    void onWarning(int code) override { std::cerr << "engine warning=" << code << "\n"; }
    std::atomic<int> errors_{0};
};

std::string trim(std::string s) {
    const auto b = s.find_first_not_of(" \t\r\n");
    if (b == std::string::npos) return {};
    const auto e = s.find_last_not_of(" \t\r\n");
    return s.substr(b, e - b + 1);
}

std::string read_app_id(const std::string& path) {
    std::ifstream in(path);
    std::string line;
    while (std::getline(in, line)) {
        line = trim(line);
        if (line.empty() || line[0] == '#') continue;
        const auto eq = line.find('=');
        if (eq == std::string::npos) continue;
        if (trim(line.substr(0, eq)) == "APP_ID") return trim(line.substr(eq + 1));
    }
    return {};
}

} // namespace

int main(int argc, char** argv) {
    std::string config_path;
    int engines_requested = 1;
    int seconds = 10;
    for (int i = 1; i < argc; ++i) {
        if (std::strcmp(argv[i], "--config") == 0 && i + 1 < argc) config_path = argv[++i];
        else if (std::strcmp(argv[i], "--engines") == 0 && i + 1 < argc) engines_requested = std::atoi(argv[++i]);
        else if (std::strcmp(argv[i], "--seconds") == 0 && i + 1 < argc) seconds = std::atoi(argv[++i]);
    }
    if (config_path.empty() || engines_requested < 1 || engines_requested > 13 || seconds < 3 || seconds > 30) {
        std::cerr << "usage: s4_engine_probe --config <appid-config> --engines [1..13] --seconds [3..30]\n";
        return 2;
    }
    const std::string app_id = read_app_id(config_path);
    if (app_id.empty()) { std::cerr << "APP_ID missing\n"; return 3; }

    bytertc::EngineConfig config;
    config.app_id = app_id.c_str();
    EngineEvents events;
    std::vector<bytertc::IRTCEngine*> engines;
    engines.reserve(static_cast<size_t>(engines_requested));
    for (int i = 0; i < engines_requested; ++i) {
        bytertc::IRTCEngine* engine = bytertc::IRTCEngine::createRTCEngineMulti(config, &events);
        if (engine == nullptr) {
            std::cerr << "createRTCEngineMulti failed at index=" << i << "\n";
            for (auto* created : engines) bytertc::IRTCEngine::destroyRTCEngineMulti(created);
            return 4;
        }
        engines.push_back(engine);
    }
    std::cout << "engine_probe: initialized=" << engines.size()
              << " sdk=" << bytertc::IRTCEngine::getSDKVersion() << "\n";
    std::this_thread::sleep_for(std::chrono::seconds(seconds));
    for (auto* engine : engines) bytertc::IRTCEngine::destroyRTCEngineMulti(engine);
    std::cout << "engine_probe: destroyed=" << engines.size()
              << " errors=" << events.errors_.load() << "\n";
    return events.errors_.load() == 0 ? 0 : 5;
}
