#include "chrome/browser/rail_content_blocker/popup_filter.h"

#include <string_view>
#include <utility>

#include "base/functional/bind.h"
#include "base/task/sequenced_task_runner.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/rail_content_blocker/content_blocker.h"
#include "chrome/browser/rail_content_blocker/content_blocker_proxy.h"
#include "chrome/browser/rail_content_blocker/page_block_counter.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/window_open_disposition.h"
#include "url/gurl.h"

namespace rail {

namespace {

url::Origin SourceOf(content::RenderFrameHost& frame) {
  return url::Origin::Create(frame.GetLastCommittedOrigin()
                                 .GetTupleOrPrecursorTupleIfOpaque()
                                 .GetURL());
}

std::string SiteOf(content::RenderFrameHost& frame) {
  return SourceOf(*frame.GetOutermostMainFrame()).host();
}

bool IsAdPopup(content::BrowserContext* context,
               const GURL& url,
               const url::Origin& source,
               std::string_view site) {
  return url.SchemeIsHTTPOrHTTPS() && !source.opaque() &&
         ContentBlocker::Get().ShouldBlockPopup(url, source) &&
         IsFilteringActive(Profile::FromBrowserContext(context), site);
}

}

bool MaybeBlockPopup(content::RenderFrameHost* opener, const GURL& url) {
  if (!ContentBlocker::IsAvailable() ||
      !IsAdPopup(opener->GetBrowserContext(), url, SourceOf(*opener),
                 SiteOf(*opener))) {
    return false;
  }
  PageBlockCounter::Record(opener->GetOutermostMainFrame()->GetGlobalId());
  return true;
}

PopupFilter::PopupFilter(content::WebContents* contents)
    : content::WebContentsObserver(contents),
      content::WebContentsUserData<PopupFilter>(*contents) {}

PopupFilter::~PopupFilter() = default;

void PopupFilter::DidOpenRequestedURL(content::WebContents* new_contents,
                                      content::RenderFrameHost* source,
                                      const GURL& url,
                                      const content::Referrer& referrer,
                                      WindowOpenDisposition disposition,
                                      ui::PageTransition transition,
                                      bool started_from_context_menu,
                                      bool renderer_initiated) {
  if (new_contents == web_contents() || started_from_context_menu ||
      !renderer_initiated ||
      disposition == WindowOpenDisposition::kNewBackgroundTab) {
    return;
  }
  GetOrCreateForWebContents(new_contents)->opener_ =
      Opener{SourceOf(*source), SiteOf(*source),
             source->GetOutermostMainFrame()->GetGlobalId()};
}

void PopupFilter::DidStartNavigation(content::NavigationHandle* navigation) {
  CheckNavigation(*navigation);
}

void PopupFilter::DidRedirectNavigation(content::NavigationHandle* navigation) {
  CheckNavigation(*navigation);
}

void PopupFilter::DidGetUserInteraction(const blink::WebInputEvent& event) {
  opener_.reset();
}

void PopupFilter::CheckNavigation(content::NavigationHandle& navigation) {
  if (!opener_ || !navigation.IsInPrimaryMainFrame() ||
      navigation.IsSameDocument() ||
      !IsAdPopup(web_contents()->GetBrowserContext(), navigation.GetURL(),
                 opener_->origin, opener_->site)) {
    return;
  }
  PageBlockCounter::Record(opener_->main_frame);
  opener_.reset();
  base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&PopupFilter::Close, weak_factory_.GetWeakPtr()));
}

void PopupFilter::Close() {
  web_contents()->ClosePage();
}

WEB_CONTENTS_USER_DATA_KEY_IMPL(PopupFilter);

}
