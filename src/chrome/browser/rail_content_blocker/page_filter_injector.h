#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_PAGE_FILTER_INJECTOR_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_PAGE_FILTER_INJECTOR_H_

#include <stdint.h>

#include <set>

#include "base/memory/weak_ptr.h"
#include "content/public/browser/weak_document_ptr.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"

class GURL;

namespace rail {

class PageFilterInjector
    : public content::WebContentsObserver,
      public content::WebContentsUserData<PageFilterInjector> {
 public:
  PageFilterInjector(const PageFilterInjector&) = delete;
  PageFilterInjector& operator=(const PageFilterInjector&) = delete;
  ~PageFilterInjector() override;

  static void MaybeCreateForWebContents(content::WebContents* contents);

 private:
  friend class content::WebContentsUserData<PageFilterInjector>;

  explicit PageFilterInjector(content::WebContents* contents);

  void ReadyToCommitNavigation(content::NavigationHandle* navigation) override;
  void DidFinishNavigation(content::NavigationHandle* navigation) override;

  void ApplyLate(content::WeakDocumentPtr document, const GURL& source);

  std::set<int64_t> unfiltered_navigations_;
  base::WeakPtrFactory<PageFilterInjector> weak_factory_{this};

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

}

#endif
