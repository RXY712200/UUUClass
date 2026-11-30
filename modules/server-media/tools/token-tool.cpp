// Project adapter for the official Volcengine AccessToken implementation.
// The official QuickStart TokenGenerator source is an external, non-redistributed
// input. This file only provides the JSON stdin/stdout process contract used by
// integration/media/provider-volcengine.mjs. It contains no AppKey and prints no
// secret values.
#include <openssl/crypto.h>
#include <cstdint>
#include <cctype>
#include <ctime>
#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#include "AccessToken.h"

namespace {
std::string input() {
  std::ostringstream out;
  out << std::cin.rdbuf();
  return out.str();
}
size_t keyPos(const std::string& json, const std::string& key) {
  const std::string needle = "\"" + key + "\"";
  size_t pos = json.find(needle);
  if (pos == std::string::npos) return pos;
  pos = json.find(':', pos + needle.size());
  if (pos == std::string::npos) return pos;
  return pos + 1;
}
std::string stringValue(const std::string& json, const std::string& key) {
  size_t pos = keyPos(json, key);
  if (pos == std::string::npos) return {};
  while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) ++pos;
  if (pos >= json.size() || json[pos] != '"') return {};
  std::string out;
  for (++pos; pos < json.size(); ++pos) {
    char c = json[pos];
    if (c == '"') return out;
    if (c != '\\') { out.push_back(c); continue; }
    if (++pos >= json.size()) return {};
    switch (json[pos]) {
      case '"': out.push_back('"'); break;
      case '\\': out.push_back('\\'); break;
      case '/': out.push_back('/'); break;
      case 'b': out.push_back('\b'); break;
      case 'f': out.push_back('\f'); break;
      case 'n': out.push_back('\n'); break;
      case 'r': out.push_back('\r'); break;
      case 't': out.push_back('\t'); break;
      case 'u': {
        if (pos + 4 >= json.size()) return {};
        unsigned code = std::strtoul(json.substr(pos + 1, 4).c_str(), nullptr, 16);
        // Contract fields are ASCII identifiers; refuse non-ASCII rather than
        // silently producing a different identity.
        if (code > 0x7f) return {};
        out.push_back(static_cast<char>(code));
        pos += 4;
        break;
      }
      default: return {};
    }
  }
  return {};
}
bool integerValue(const std::string& json, const std::string& key, long long& value) {
  size_t pos = keyPos(json, key);
  if (pos == std::string::npos) return false;
  while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) ++pos;
  char* end = nullptr;
  value = std::strtoll(json.c_str() + pos, &end, 10);
  return end != json.c_str() + pos;
}
std::vector<std::string> arrayValue(const std::string& json, const std::string& key) {
  std::vector<std::string> values;
  size_t pos = keyPos(json, key);
  if (pos == std::string::npos) return values;
  while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) ++pos;
  if (pos >= json.size() || json[pos] != '[') return values;
  ++pos;
  while (pos < json.size()) {
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) ++pos;
    if (pos < json.size() && json[pos] == ']') break;
    if (pos >= json.size() || json[pos] != '"') { values.clear(); return values; }
    std::string value;
    for (++pos; pos < json.size(); ++pos) {
      if (json[pos] == '"') break;
      if (json[pos] == '\\') return {};
      value.push_back(json[pos]);
    }
    values.push_back(value);
    while (pos < json.size() && json[pos] != ',' && json[pos] != ']') ++pos;
    if (pos < json.size() && json[pos] == ',') ++pos;
  }
  return values;
}
std::string quote(const std::string& value) {
  std::string out = "\"";
  for (char c : value) {
    if (c == '"' || c == '\\') out.push_back('\\');
    out.push_back(c);
  }
  return out + "\"";
}
}  // namespace

int main() {
  const std::string json = input();
  const std::string appId = stringValue(json, "appId");
  const std::string appKey = stringValue(json, "appKey");
  const std::string roomId = stringValue(json, "roomId");
  const std::string userId = stringValue(json, "userId");
  const std::vector<std::string> privileges = arrayValue(json, "privileges");
  long long expiresAtMs = 0;
  if (appId.empty() || appKey.empty() || roomId.empty() || userId.empty() ||
      privileges.size() != 1 || !integerValue(json, "expiresAtMs", expiresAtMs) ||
      expiresAtMs <= 0 || expiresAtMs / 1000 <= static_cast<long long>(time(nullptr))) {
    std::cerr << "invalid token request\n";
    return 2;
  }
  const std::string role = privileges[0];
  if (role != "publish" && role != "subscribe") {
    std::cerr << "invalid token role\n";
    return 2;
  }
  const uint32_t expires = static_cast<uint32_t>(expiresAtMs / 1000);
  rtc::tools::AccessToken token(appId, appKey, roomId, userId);
  token.AddPrivilege(role == "publish" ? rtc::tools::AccessToken::Privileges::PrivPublishStream
                                      : rtc::tools::AccessToken::Privileges::PrivSubscribeStream,
                     expires);
  token.ExpireTime(expires);
  const std::string serialized = token.Serialize();
  if (serialized.empty()) {
    std::cerr << "token serialization failed\n";
    return 3;
  }
  std::cout << "{\"appId\":" << quote(appId)
            << ",\"roomId\":" << quote(roomId)
            << ",\"userId\":" << quote(userId)
            << ",\"streamId\":" << quote(roomId + ":" + userId)
            << ",\"token\":" << quote(serialized)
            << ",\"expiresAtMs\":" << expiresAtMs
            << ",\"privileges\":[" << quote(role) << "]}"
            << std::endl;
  return 0;
}

