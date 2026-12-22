#include "chrome/browser/rail_content_blocker/domain_resolver.h"

#include <string>
#include <string_view>

#include "base/strings/strcat.h"
#include "net/base/registry_controlled_domains/registry_controlled_domain.h"

namespace rail {

namespace {

std::string RegistrableDomain(std::string_view host) {
  return net::registry_controlled_domains::GetDomainAndRegistry(
      host, net::registry_controlled_domains::INCLUDE_PRIVATE_REGISTRIES);
}

}

size_t RegistrableDomainOffset(rust::Str host) {
  const std::string_view view(host.data(), host.size());
  const std::string domain = RegistrableDomain(view);
  return !domain.empty() && view.ends_with(domain) ? view.size() - domain.size()
                                                   : 0;
}

bool IsPublicSuffix(rust::Str domain) {
  const std::string child =
      base::StrCat({"x.", std::string_view(domain.data(), domain.size())});
  return RegistrableDomain(child) == child;
}

}
