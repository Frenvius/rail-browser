#ifndef CHROME_RENDERER_RAIL_PAGE_FILTER_AGENT_H_
#define CHROME_RENDERER_RAIL_PAGE_FILTER_AGENT_H_

#include <string>
#include <vector>

#include "base/memory/weak_ptr.h"
#include "chrome/common/rail/page_filter.mojom.h"
#include "content/public/renderer/render_frame_observer.h"
#include "content/public/renderer/render_frame_observer_tracker.h"
#include "mojo/public/cpp/bindings/associated_receiver.h"
#include "mojo/public/cpp/bindings/pending_associated_receiver.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/remote.h"
#include "third_party/blink/public/common/associated_interfaces/associated_interface_registry.h"

namespace rail {

class PageFilterAgent
    : public content::RenderFrameObserver,
      public content::RenderFrameObserverTracker<PageFilterAgent>,
      public mojom::PageFilter {
 public:
  PageFilterAgent(content::RenderFrame* render_frame,
                  blink::AssociatedInterfaceRegistry* registry);
  PageFilterAgent(const PageFilterAgent&) = delete;
  PageFilterAgent& operator=(const PageFilterAgent&) = delete;

  static void RunAtDocumentStart(content::RenderFrame* render_frame);

 private:
  ~PageFilterAgent() override;

  void OnDestruct() override;
  void ReadyToCommitNavigation(
      blink::WebDocumentLoader* document_loader) override;

  void PrepareRules(mojom::PageRulesPtr rules,
                    mojo::PendingRemote<mojom::PageFilterHost> host) override;
  void ApplyRules(mojom::PageRulesPtr rules,
                  mojo::PendingRemote<mojom::PageFilterHost> host) override;

  void Bind(mojo::PendingAssociatedReceiver<mojom::PageFilter> receiver);
  void Activate(mojom::PageRulesPtr rules,
                mojo::PendingRemote<mojom::PageFilterHost> host);
  void FilterDocument();
  void StartWatching(const mojom::PageRules& rules);
  void FindHiddenElements(const std::vector<std::string>& classes,
                          const std::vector<std::string>& ids);
  void AddStyle(const std::string& style_sheet);

  mojo::AssociatedReceiver<mojom::PageFilter> receiver_{this};
  mojom::PageRulesPtr next_rules_;
  mojo::PendingRemote<mojom::PageFilterHost> next_host_;
  mojom::PageRulesPtr rules_;
  mojo::Remote<mojom::PageFilterHost> host_;
  base::WeakPtrFactory<PageFilterAgent> document_weak_factory_{this};
};

}

#endif
