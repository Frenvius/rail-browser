#include "chrome/browser/rail_content_blocker/filter_engine.h"

#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace rail {

namespace {

rust::Str ToRustStr(std::string_view text) {
  return rust::Str(text.data(), text.size());
}

std::vector<std::string> ToStrings(const rust::Vec<rust::String>& strings) {
  std::vector<std::string> result;
  result.reserve(strings.size());
  for (const rust::String& string : strings) {
    result.emplace_back(string);
  }
  return result;
}

NetworkRequest ToNetworkRequest(const GURL& url,
                                const url::Origin& source,
                                std::string_view resource_type,
                                std::string_view method) {
  return {
      .url = ToRustStr(url.spec()),
      .host = ToRustStr(url.host()),
      .source_host = ToRustStr(source.host()),
      .resource_type = ToRustStr(resource_type),
      .method = ToRustStr(method),
      .third_party = !net::registry_controlled_domains::SameDomainOrHost(
          url, source,
          net::registry_controlled_domains::INCLUDE_PRIVATE_REGISTRIES),
  };
}

}

FilterEngine::FilterEngine(const std::vector<std::string>& lists,
                           const RailRules& rail_rules)
    : engine_(build_filter_engine(lists, rail_rules)) {}

FilterEngine::~FilterEngine() = default;

BlockingDecision FilterEngine::Check(const GURL& url,
                                     const url::Origin& source,
                                     std::string_view resource_type,
                                     std::string_view method) const {
  const RustDecision found =
      engine_->check(ToNetworkRequest(url, source, resource_type, method));
  return {.blocked = found.blocked,
          .replacement = std::string(found.replacement)};
}

bool FilterEngine::BlocksPopup(const GURL& url,
                               const url::Origin& source) const {
  return engine_->blocks_popup(
      ToNetworkRequest(url, source, "document", "GET"));
}

PageRules FilterEngine::GetPageRules(const GURL& url) const {
  const RustPageRules found = engine_->page_rules(ToRustStr(url.spec()));
  PageRules rules;
  rules.style_sheet = std::string(found.style_sheet);
  rules.procedural_selectors = ToStrings(found.procedural_selectors);
  rules.actions = ToStrings(found.actions);
  rules.exceptions = ToStrings(found.exceptions);
  rules.script = std::string(found.script);
  rules.uses_generic_rules = found.uses_generic_rules;
  return rules;
}

std::string FilterEngine::GetHiddenStyleSheet(
    const std::vector<std::string>& classes,
    const std::vector<std::string>& ids,
    const std::vector<std::string>& exceptions) const {
  return std::string(engine_->hidden_style_sheet(classes, ids, exceptions));
}

}
