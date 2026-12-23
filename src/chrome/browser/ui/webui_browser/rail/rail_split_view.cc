#include "chrome/browser/ui/webui_browser/rail/rail_split_view.h"

#include <algorithm>
#include <set>

#include "base/functional/bind.h"
#include "base/no_destructor.h"
#include "base/task/single_thread_task_runner.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "content/public/browser/visibility.h"
#include "content/public/browser/web_contents.h"
#include "third_party/blink/public/common/input/web_input_event.h"

namespace rail {

namespace {

std::set<SplitView*>& SplitViews() {
  static base::NoDestructor<std::set<SplitView*>> views;
  return *views;
}

content::WebContents* ContentsOf(tabs::TabHandle handle) {
  tabs::TabInterface* tab = handle.Get();
  return tab ? tab->GetContents() : nullptr;
}

}

bool SplitView::ShareSplit(content::WebContents* first,
                           content::WebContents* second) {
  return first && second &&
         std::ranges::any_of(SplitViews(), [&](const SplitView* view) {
           return view->PartnerOf(first) == second;
         });
}

SplitView::SplitView(TabStripModel* model) : model_(model) {
  SplitViews().insert(this);
  model_->AddObserver(this);
}

SplitView::~SplitView() {
  SplitViews().erase(this);
}

void SplitView::SetPairs(std::vector<Pair> pairs) {
  pairs_ = std::move(pairs);
  ShowPartner();
}

void SplitView::OnTabStripModelChanged(
    TabStripModel* model,
    const TabStripModelChange& change,
    const TabStripSelectionChange& selection) {
  ShowPartner();
}

void SplitView::OnTabStripModelDestroyed(TabStripModel* model) {
  Observe(nullptr);
  model_ = nullptr;
}

void SplitView::DidGetUserInteraction(const blink::WebInputEvent& event) {
  if (event.GetType() == blink::WebInputEvent::Type::kGestureScrollBegin) {
    return;
  }
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(&SplitView::ActivatePartner,
                                weak_factory_.GetWeakPtr()));
}

content::WebContents* SplitView::PartnerOf(
    content::WebContents* contents) const {
  if (!contents) {
    return nullptr;
  }
  for (const auto& [left, right] : pairs_) {
    if (ContentsOf(left) == contents) {
      return ContentsOf(right);
    }
    if (ContentsOf(right) == contents) {
      return ContentsOf(left);
    }
  }
  return nullptr;
}

void SplitView::ShowPartner() {
  if (!model_) {
    return;
  }
  content::WebContents* active = model_->GetActiveWebContents();
  content::WebContents* partner = PartnerOf(active);
  if (partner &&
      model_->GetIndexOfWebContents(partner) == TabStripModel::kNoTab) {
    partner = nullptr;
  }
  content::WebContents* previous = web_contents();
  if (partner == previous) {
    return;
  }
  Observe(partner);
  if (previous && previous != active &&
      model_->GetIndexOfWebContents(previous) != TabStripModel::kNoTab) {
    previous->UpdateWebContentsVisibility(content::Visibility::HIDDEN);
  }
  if (partner) {
    partner->UpdateWebContentsVisibility(content::Visibility::VISIBLE);
  }
}

void SplitView::ActivatePartner() {
  const int index = model_ && web_contents()
                        ? model_->GetIndexOfWebContents(web_contents())
                        : TabStripModel::kNoTab;
  if (index != TabStripModel::kNoTab) {
    model_->ActivateTabAt(index);
  }
}

}
