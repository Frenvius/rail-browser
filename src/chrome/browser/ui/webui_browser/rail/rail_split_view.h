#ifndef CHROME_BROWSER_UI_WEBUI_BROWSER_RAIL_RAIL_SPLIT_VIEW_H_
#define CHROME_BROWSER_UI_WEBUI_BROWSER_RAIL_RAIL_SPLIT_VIEW_H_

#include <utility>
#include <vector>

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "chrome/browser/ui/tabs/tab_strip_model_observer.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/web_contents_observer.h"

class TabStripModel;

namespace rail {

class SplitView : public TabStripModelObserver,
                  public content::WebContentsObserver {
 public:
  using Pair = std::pair<tabs::TabHandle, tabs::TabHandle>;

  static bool ShareSplit(content::WebContents* first,
                         content::WebContents* second);

  explicit SplitView(TabStripModel* model);
  SplitView(const SplitView&) = delete;
  SplitView& operator=(const SplitView&) = delete;
  ~SplitView() override;

  void SetPairs(std::vector<Pair> pairs);

  void OnTabStripModelChanged(
      TabStripModel* model,
      const TabStripModelChange& change,
      const TabStripSelectionChange& selection) override;
  void OnTabStripModelDestroyed(TabStripModel* model) override;

 private:
  void DidGetUserInteraction(const blink::WebInputEvent& event) override;
  content::WebContents* PartnerOf(content::WebContents* contents) const;
  void ShowPartner();
  void ActivatePartner();

  raw_ptr<TabStripModel> model_;
  std::vector<Pair> pairs_;
  base::WeakPtrFactory<SplitView> weak_factory_{this};
};

}

#endif
