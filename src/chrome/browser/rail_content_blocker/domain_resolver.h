#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_DOMAIN_RESOLVER_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_DOMAIN_RESOLVER_H_

#include <cstddef>

#include "third_party/rust/cxx/v1/cxx.h"

namespace rail {

size_t RegistrableDomainOffset(rust::Str host);

bool IsPublicSuffix(rust::Str domain);

}

#endif
