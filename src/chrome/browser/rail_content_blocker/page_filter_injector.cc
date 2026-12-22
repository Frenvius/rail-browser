#include "chrome/browser/rail_content_blocker/page_filter_injector.h"

#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/rail_content_blocker/content_blocker.h"
#include "chrome/browser/rail_content_blocker/content_blocker_proxy.h"
#include "chrome/browser/rail_content_blocker/page_rules.h"
#include "chrome/browser/rail_content_blocker/popup_filter.h"
#include "chrome/common/rail/page_filter.mojom.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "mojo/public/cpp/bindings/associated_remote.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/self_owned_receiver.h"
#include "third_party/blink/public/common/associated_interfaces/associated_interface_provider.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace rail {

namespace {

class PageFilterHost : public mojom::PageFilterHost {
 public:
  explicit PageFilterHost(std::vector<std::string> exceptions)
      : exceptions_(std::move(exceptions)) {}
  PageFilterHost(const PageFilterHost&) = delete;
  PageFilterHost& operator=(const PageFilterHost&) = delete;
  ~PageFilterHost() override = default;

  void FindHiddenElements(const std::vector<std::string>& classes,
                          const std::vector<std::string>& ids,
                          FindHiddenElementsCallback callback) override {
    std::move(callback).Run(
        ContentBlocker::Get().GetHiddenStyleSheet(classes, ids, exceptions_));
  }

 private:
  const std::vector<std::string> exceptions_;
};

struct PageMessage {
  explicit PageMessage(const GURL& source) {
    PageRules found = ContentBlocker::Get().GetPageRules(source);
    rules = mojom::PageRules::New(
        std::move(found.style_sheet), std::move(found.procedural_selectors),
        std::move(found.actions), std::move(found.script),
        found.uses_generic_rules);
    mojo::MakeSelfOwnedReceiver(
        std::make_unique<PageFilterHost>(std::move(found.exceptions)),
        host.InitWithNewPipeAndPassReceiver());
  }

  mojom::PageRulesPtr rules;
  mojo::PendingRemote<mojom::PageFilterHost> host;
};

std::optional<GURL> SourceFor(content::NavigationHandle& navigation) {
  if (navigation.IsErrorPage()) {
    return std::nullopt;
  }
  GURL source = navigation.GetURL();
  if (source.IsAboutSrcdoc() || source.IsAboutBlank()) {
    content::RenderFrameHost* parent = navigation.GetParentFrame();
    if (!parent) {
      return std::nullopt;
    }
    source = parent->GetLastCommittedOrigin()
                 .GetTupleOrPrecursorTupleIfOpaque()
                 .GetURL();
  }
  return source.SchemeIsHTTPOrHTTPS() ? std::optional(source) : std::nullopt;
}

std::string SiteFor(content::NavigationHandle& navigation, const GURL& source) {
  content::RenderFrameHost* parent = navigation.GetParentFrameOrOuterDocument();
  return std::string(
      parent ? parent->GetOutermostMainFrame()->GetLastCommittedURL().host()
             : source.host());
}

mojo::AssociatedRemote<mojom::PageFilter> FilterIn(
    content::RenderFrameHost& frame) {
  mojo::AssociatedRemote<mojom::PageFilter> filter;
  frame.GetRemoteAssociatedInterfaces()->GetInterface(&filter);
  return filter;
}

}

PageFilterInjector::PageFilterInjector(content::WebContents* contents)
    : content::WebContentsObserver(contents),
      content::WebContentsUserData<PageFilterInjector>(*contents) {}

PageFilterInjector::~PageFilterInjector() = default;

void PageFilterInjector::MaybeCreateForWebContents(
    content::WebContents* contents) {
  if (ContentBlocker::IsAvailable()) {
    CreateForWebContents(contents);
    PopupFilter::CreateForWebContents(contents);
  }
}

void PageFilterInjector::ReadyToCommitNavigation(
    content::NavigationHandle* navigation) {
  const std::optional<GURL> source = SourceFor(*navigation);
  if (!source || !IsFilteringActive(Profile::FromBrowserContext(
                                        web_contents()->GetBrowserContext()),
                                    SiteFor(*navigation, *source))) {
    return;
  }
  if (!ContentBlocker::Get().is_ready()) {
    unfiltered_navigations_.insert(navigation->GetNavigationId());
    return;
  }
  PageMessage message(*source);
  FilterIn(*navigation->GetRenderFrameHost())
      ->PrepareRules(std::move(message.rules), std::move(message.host));
}

void PageFilterInjector::DidFinishNavigation(
    content::NavigationHandle* navigation) {
  if (unfiltered_navigations_.erase(navigation->GetNavigationId()) == 0 ||
      !navigation->HasCommitted()) {
    return;
  }
  const std::optional<GURL> source = SourceFor(*navigation);
  if (!source) {
    return;
  }
  ContentBlocker::Get().RunWhenReady(base::BindOnce(
      &PageFilterInjector::ApplyLate, weak_factory_.GetWeakPtr(),
      navigation->GetRenderFrameHost()->GetWeakDocumentPtr(), *source));
}

void PageFilterInjector::ApplyLate(content::WeakDocumentPtr document,
                                   const GURL& source) {
  if (content::RenderFrameHost* frame = document.AsRenderFrameHostIfValid()) {
    PageMessage message(source);
    FilterIn(*frame)->ApplyRules(std::move(message.rules),
                                 std::move(message.host));
  }
}

WEB_CONTENTS_USER_DATA_KEY_IMPL(PageFilterInjector);

}
