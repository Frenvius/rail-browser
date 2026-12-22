#include "chrome/browser/rail_content_blocker/page_block_counter.h"

#include <utility>

#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"

namespace rail {

PageBlockCounter::PageBlockCounter(content::WebContents* contents)
    : content::WebContentsObserver(contents),
      content::WebContentsUserData<PageBlockCounter>(*contents) {}

PageBlockCounter::~PageBlockCounter() = default;

void PageBlockCounter::Record(content::GlobalRenderFrameHostId main_frame) {
  content::RenderFrameHost* frame =
      content::RenderFrameHost::FromID(main_frame);
  content::WebContents* contents =
      content::WebContents::FromRenderFrameHost(frame);
  if (!contents) {
    return;
  }
  PageBlockCounter* counter = GetOrCreateForWebContents(contents);
  ++counter->counts_[main_frame];
  if (frame == contents->GetPrimaryMainFrame()) {
    counter->change_callbacks_.Notify();
  }
}

int PageBlockCounter::count() const {
  const auto found =
      counts_.find(web_contents()->GetPrimaryMainFrame()->GetGlobalId());
  return found == counts_.end() ? 0 : found->second;
}

base::CallbackListSubscription PageBlockCounter::AddChangeCallback(
    base::RepeatingClosure callback) {
  return change_callbacks_.Add(std::move(callback));
}

void PageBlockCounter::ReadyToCommitNavigation(
    content::NavigationHandle* navigation) {
  if (navigation->IsInPrimaryMainFrame() && !navigation->IsSameDocument() &&
      !navigation->IsServedFromBackForwardCache() &&
      !navigation->IsPrerenderedPageActivation()) {
    counts_.erase(navigation->GetRenderFrameHost()->GetGlobalId());
  }
}

void PageBlockCounter::DidFinishNavigation(
    content::NavigationHandle* navigation) {
  if (navigation->IsInPrimaryMainFrame() && navigation->HasCommitted() &&
      !navigation->IsSameDocument()) {
    change_callbacks_.Notify();
  }
}

void PageBlockCounter::RenderFrameDeleted(content::RenderFrameHost* frame) {
  counts_.erase(frame->GetGlobalId());
}

WEB_CONTENTS_USER_DATA_KEY_IMPL(PageBlockCounter);

}
