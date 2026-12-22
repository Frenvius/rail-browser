#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_PAGE_RULES_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_PAGE_RULES_H_

#include <string>
#include <vector>

namespace rail {

struct PageRules {
  PageRules();
  PageRules(PageRules&&);
  PageRules& operator=(PageRules&&);
  ~PageRules();

  std::string style_sheet;
  std::vector<std::string> procedural_selectors;
  std::vector<std::string> actions;
  std::vector<std::string> exceptions;
  std::string script;
  bool uses_generic_rules = false;
};

}

#endif
