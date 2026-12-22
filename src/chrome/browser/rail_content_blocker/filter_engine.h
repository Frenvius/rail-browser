#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_FILTER_ENGINE_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_FILTER_ENGINE_H_

#include <string>
#include <string_view>
#include <vector>

#include "chrome/browser/rail_content_blocker/filter_engine.rs.h"
#include "chrome/browser/rail_content_blocker/page_rules.h"
#include "third_party/rust/cxx/v1/cxx.h"

class GURL;

namespace url {
class Origin;
}

namespace rail {

class FilterEngine {
 public:
  explicit FilterEngine(const std::vector<std::string>& lists);
  FilterEngine(const FilterEngine&) = delete;
  FilterEngine& operator=(const FilterEngine&) = delete;
  ~FilterEngine();

  bool ShouldBlock(const GURL& url,
                   const url::Origin& source,
                   std::string_view resource_type,
                   std::string_view method) const;

  PageRules GetPageRules(const GURL& url) const;

  std::string GetHiddenStyleSheet(
      const std::vector<std::string>& classes,
      const std::vector<std::string>& ids,
      const std::vector<std::string>& exceptions) const;

 private:
  rust::Box<RustFilterEngine> engine_;
};

}

#endif
