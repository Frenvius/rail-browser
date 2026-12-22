#include "chrome/browser/rail_content_blocker/rail_rules.h"

#include <cstdint>
#include <string>
#include <utility>
#include <vector>

#include "base/base64.h"
#include "base/containers/span.h"
#include "base/json/json_reader.h"
#include "base/strings/strcat.h"
#include "base/strings/string_split.h"
#include "base/values.h"
#include "third_party/boringssl/src/include/openssl/curve25519.h"

namespace rail {

const char kRailRulesPublicKey[] =
    "mb400NvQwUca8vM3Nzg1gCSCfAB/EQfGGXzrcDpm1zA=";

namespace {

constexpr std::string_view kMessagePrefix = "rail-rules\n";

bool IsSignedBy(std::string_view public_key,
                std::string_view signature,
                std::string_view payload) {
  const std::optional<std::vector<uint8_t>> key =
      base::Base64Decode(public_key);
  const std::optional<std::vector<uint8_t>> sig = base::Base64Decode(signature);
  const std::string message = base::StrCat({kMessagePrefix, payload});
  return key && sig && key->size() == ED25519_PUBLIC_KEY_LEN &&
         sig->size() == ED25519_SIGNATURE_LEN &&
         ED25519_verify(base::as_byte_span(message).data(), message.size(),
                        sig->data(), key->data()) == 1;
}

}

std::optional<RailRules> OpenSignedRules(std::string_view signed_rules,
                                         std::string_view public_key) {
  const std::optional<std::pair<std::string_view, std::string_view>> parts =
      base::SplitStringOnce(signed_rules, '\n');
  if (!parts || !IsSignedBy(public_key, parts->first, parts->second)) {
    return std::nullopt;
  }
  const std::optional<base::DictValue> payload =
      base::JSONReader::ReadDict(parts->second, base::JSON_PARSE_RFC);
  if (!payload) {
    return std::nullopt;
  }
  const std::optional<int> version = payload->FindInt("version");
  const std::string* filters = payload->FindString("filters");
  const std::string* aliases = payload->FindString("aliases");
  const base::DictValue* scripts = payload->FindDict("scripts");
  const base::DictValue* replacements = payload->FindDict("replacements");
  if (!version || !filters || !aliases || !scripts || !replacements) {
    return std::nullopt;
  }
  RailRules rules{
      .version = *version, .filters = *filters, .aliases = *aliases};
  for (const auto [name, source] : *scripts) {
    if (!source.is_string()) {
      return std::nullopt;
    }
    rules.scripts.push_back(
        RailScript{.name = name, .source = source.GetString()});
  }
  for (const auto [name, content] : *replacements) {
    if (!content.is_string()) {
      return std::nullopt;
    }
    rules.replacements.push_back(
        RailReplacement{.name = name, .content = content.GetString()});
  }
  return rules;
}

}
