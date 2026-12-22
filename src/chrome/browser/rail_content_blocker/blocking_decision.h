#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_BLOCKING_DECISION_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_BLOCKING_DECISION_H_

#include <string>

namespace rail {

struct BlockingDecision {
  bool blocked = false;
  std::string replacement;
};

}

#endif
