#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_POPUP_FILTER_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_POPUP_FILTER_H_

#include <optional>
#include <string>

#include "base/memory/weak_ptr.h"
#include "content/public/browser/global_routing_id.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"
#include "url/origin.h"

class GURL;

namespace content {
class RenderFrameHost;
}

namespace rail {

bool MaybeBlockPopup(content::RenderFrameHost* opener, const GURL& url);

class PopupFilter : public content::WebContentsObserver,
                    public content::WebContentsUserData<PopupFilter> {
 public:
  PopupFilter(const PopupFilter&) = delete;
  PopupFilter& operator=(const PopupFilter&) = delete;
  ~PopupFilter() override;

 private:
  friend class content::WebContentsUserData<PopupFilter>;

  struct Opener {
    url::Origin origin;
    std::string site;
    content::GlobalRenderFrameHostId main_frame;
  };

  explicit PopupFilter(content::WebContents* contents);

  void DidOpenRequestedURL(content::WebContents* new_contents,
                           content::RenderFrameHost* source,
                           const GURL& url,
                           const content::Referrer& referrer,
                           WindowOpenDisposition disposition,
                           ui::PageTransition transition,
                           bool started_from_context_menu,
                           bool renderer_initiated) override;
  void DidStartNavigation(content::NavigationHandle* navigation) override;
  void DidRedirectNavigation(content::NavigationHandle* navigation) override;
  void DidGetUserInteraction(const blink::WebInputEvent& event) override;

  void CheckNavigation(content::NavigationHandle& navigation);
  void Close();

  std::optional<Opener> opener_;
  base::WeakPtrFactory<PopupFilter> weak_factory_{this};

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

}

#endif
