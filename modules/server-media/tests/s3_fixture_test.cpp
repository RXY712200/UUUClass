#include "s3_wire.h"

#include <cstdint>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>

using namespace uuuclass::s3;

static std::vector<std::vector<uint8_t>> group_by_aud(const std::vector<uint8_t>& data) {
    std::vector<std::pair<size_t, int>> nals;
    for (size_t i = 0; i + 3 < data.size(); ++i) {
        size_t header = 0;
        if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) header = i + 4;
        else if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1) header = i + 3;
        else continue;
        nals.push_back({i, data[header] & 0x1f});
        i = header;
    }
    std::vector<std::vector<uint8_t>> units;
    size_t begin = 0;
    bool vcl = false;
    for (size_t i = 0; i < nals.size(); ++i) {
        if (nals[i].second == 9 && vcl) {
            units.emplace_back(data.begin() + begin, data.begin() + nals[i].first);
            begin = nals[i].first;
            vcl = false;
        }
        if (nals[i].second == 1 || nals[i].second == 5) vcl = true;
    }
    if (begin < data.size()) units.emplace_back(data.begin() + begin, data.end());
    return units;
}

int main(int argc, char** argv) {
    if (argc != 2) {
        std::cerr << "usage: s3_fixture_check <annex-b.h264>\n";
        return 2;
    }
    std::ifstream in(argv[1], std::ios::binary);
    if (!in) { std::cerr << "fixture cannot be opened\n"; return 2; }
    std::vector<uint8_t> data((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    const auto units = group_by_aud(data);
    bool synchronized = false;
    size_t idr = 0, sps = 0, pps = 0, inter = 0;
    for (const auto& au : units) {
        std::string error;
        bool au_idr = false, au_sps = false, au_pps = false;
        if (!validate_video_payload(au, error, au_idr, au_sps, au_pps)) {
            std::cerr << "invalid AU: " << error << "\n";
            return 3;
        }
        if (au_idr && (!au_sps || !au_pps)) { std::cerr << "IDR without SPS/PPS\n"; return 3; }
        if (!au_idr && !synchronized) { std::cerr << "inter before IDR\n"; return 3; }
        if (au_idr) { synchronized = true; ++idr; }
        else ++inter;
        if (au_sps) ++sps;
        if (au_pps) ++pps;
    }
    std::cout << "fixture policy: access_units=" << units.size()
              << " idr=" << idr << " inter=" << inter
              << " sps=" << sps << " pps=" << pps << "\n";
    if (units.size() != 60 || idr != 4 || inter != 56) {
        std::cerr << "unexpected fixture count\n";
        return 4;
    }
    return 0;
}
