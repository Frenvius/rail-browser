#include "chrome/browser/rail_content_blocker/rail_rules.h"

#include <array>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>

#include "base/base64.h"
#include "base/containers/span.h"
#include "base/strings/strcat.h"
#include "chrome/browser/rail_content_blocker/filter_engine.h"
#include "testing/gtest/include/gtest/gtest.h"
#include "third_party/boringssl/src/include/openssl/curve25519.h"
#include "url/gurl.h"

namespace rail {

namespace {

constexpr std::string_view kPayload =
    R"json({"version": 7, "filters": "site.test##+js(note, now)", "aliases": "mark note",
            "scripts": {"mark.js": "function mark(when) {}",
                        "shared.js": "function help() {}"},
            "replacements": {}})json";

class RailRulesTest : public testing::Test {
 protected:
  RailRulesTest() { ED25519_keypair(public_key_.data(), private_key_.data()); }

  std::string public_key() const { return base::Base64Encode(public_key_); }

  std::string Sign(std::string_view payload) const {
    const std::string message = base::StrCat({"rail-rules\n", payload});
    std::array<uint8_t, ED25519_SIGNATURE_LEN> signature;
    ED25519_sign(signature.data(), base::as_byte_span(message).data(),
                 message.size(), private_key_.data());
    return base::StrCat({base::Base64Encode(signature), "\n", payload});
  }

 private:
  std::array<uint8_t, ED25519_PUBLIC_KEY_LEN> public_key_;
  std::array<uint8_t, ED25519_PRIVATE_KEY_LEN> private_key_;
};

}

TEST_F(RailRulesTest, ReplacesTheBuiltInRules) {
  const std::optional<RailRules> rules =
      OpenSignedRules(Sign(kPayload), public_key());
  ASSERT_TRUE(rules);
  EXPECT_EQ(rules->version, 7);
  const FilterEngine engine({"||ads.example^\n"}, *rules);
  EXPECT_TRUE(engine.GetPageRules(GURL("https://site.test/"))
                  .script.contains("mark(\"now\")"));
  EXPECT_EQ(engine.GetPageRules(GURL("https://www.youtube.com/")).script, "");
}

TEST_F(RailRulesTest, RejectsRulesThatAreNotSigned) {
  std::string changed = Sign(kPayload);
  changed.replace(changed.find("now"), 3, "yes");
  EXPECT_FALSE(OpenSignedRules(changed, public_key()));
  EXPECT_FALSE(OpenSignedRules(Sign(kPayload)));
  EXPECT_FALSE(OpenSignedRules(kPayload, public_key()));
  EXPECT_FALSE(OpenSignedRules("", public_key()));
  EXPECT_FALSE(OpenSignedRules("404: Not Found", public_key()));
}

TEST_F(RailRulesTest, RejectsIncompleteRules) {
  EXPECT_FALSE(OpenSignedRules(Sign("[]"), public_key()));
  EXPECT_FALSE(OpenSignedRules(Sign(R"({"version": 7})"), public_key()));
  EXPECT_FALSE(OpenSignedRules(
      Sign(
          R"({"version": 7, "filters": "", "aliases": "", "scripts": {"a.js": 1}, "replacements": {}})"),
      public_key()));
}

}
