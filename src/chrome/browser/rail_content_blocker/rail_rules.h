#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_RAIL_RULES_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_RAIL_RULES_H_

#include <optional>
#include <string_view>

#include "chrome/browser/rail_content_blocker/filter_engine.rs.h"

namespace rail {

extern const char kRailRulesPublicKey[];

std::optional<RailRules> OpenSignedRules(
    std::string_view signed_rules,
    std::string_view public_key = kRailRulesPublicKey);

}

#endif
