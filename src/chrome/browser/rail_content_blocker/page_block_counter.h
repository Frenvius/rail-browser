#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_PAGE_BLOCK_COUNTER_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_PAGE_BLOCK_COUNTER_H_

#include <map>

#include "base/callback_list.h"
#include "content/public/browser/global_routing_id.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"

namespace rail {

class PageBlockCounter : public content::WebContentsObserver,
                         public content::WebContentsUserData<PageBlockCounter> {
 public:
  PageBlockCounter(const PageBlockCounter&) = delete;
  PageBlockCounter& operator=(const PageBlockCounter&) = delete;
  ~PageBlockCounter() override;

  static void Record(content::GlobalRenderFrameHostId main_frame);

  int count() const;

  base::CallbackListSubscription AddChangeCallback(
      base::RepeatingClosure callback);

 private:
  friend class content::WebContentsUserData<PageBlockCounter>;

  explicit PageBlockCounter(content::WebContents* contents);

  void ReadyToCommitNavigation(content::NavigationHandle* navigation) override;
  void DidFinishNavigation(content::NavigationHandle* navigation) override;
  void RenderFrameDeleted(content::RenderFrameHost* frame) override;

  std::map<content::GlobalRenderFrameHostId, int> counts_;
  base::RepeatingClosureList change_callbacks_;

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

}

#endif
