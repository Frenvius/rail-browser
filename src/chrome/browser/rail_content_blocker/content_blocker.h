#ifndef CHROME_BROWSER_RAIL_CONTENT_BLOCKER_CONTENT_BLOCKER_H_
#define CHROME_BROWSER_RAIL_CONTENT_BLOCKER_CONTENT_BLOCKER_H_

#include <cstddef>
#include <memory>
#include <set>
#include <string>
#include <string_view>
#include <vector>

#include "base/callback_list.h"
#include "base/feature_list.h"
#include "base/files/file_path.h"
#include "base/functional/callback.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/no_destructor.h"
#include "base/task/sequenced_task_runner.h"
#include "base/time/time.h"
#include "base/timer/timer.h"
#include "chrome/browser/rail_content_blocker/blocking_decision.h"
#include "chrome/browser/rail_content_blocker/page_rules.h"

class GURL;
class PrefRegistrySimple;

namespace network {
class SimpleURLLoader;
struct ResourceRequest;
}

namespace url {
class Origin;
}

namespace rail {

class FilterEngine;

BASE_DECLARE_FEATURE(kRailContentBlocker);

void RegisterContentBlockerLocalStatePrefs(PrefRegistrySimple* registry);

class ContentBlocker {
 public:
  struct ListState {
    std::string id;
    std::string name;
    std::string source;
    bool regional = false;
    bool enabled = false;
  };

  static bool IsAvailable();
  static ContentBlocker& Get();

  ContentBlocker(const ContentBlocker&) = delete;
  ContentBlocker& operator=(const ContentBlocker&) = delete;

  bool enabled() const;
  void SetEnabled(bool enabled);

  std::vector<ListState> GetLists() const;
  void SetListEnabled(std::string_view id, bool enabled);

  bool updating() const { return refreshing_; }
  bool update_failed() const { return update_failed_; }
  base::Time last_updated() const { return last_updated_; }
  bool has_every_list() const { return has_every_list_; }
  void UpdateNow();

  std::vector<std::string> GetAllowedSites() const;
  void SetAllowedSites(const std::vector<std::string>& sites);
  bool IsSiteAllowed(std::string_view host) const;
  void AllowSite(std::string_view host, bool remember);
  void DisallowSite(std::string_view host);

  base::CallbackListSubscription AddChangeCallback(
      base::RepeatingClosure callback);

  bool is_ready() const { return ready_; }
  void RunWhenReady(base::OnceClosure callback);

  BlockingDecision Check(const network::ResourceRequest& request,
                         const url::Origin& source) const;
  bool ShouldBlockSocket(const GURL& url, const url::Origin& source) const;
  bool ShouldBlockPopup(const GURL& url, const url::Origin& source) const;

  PageRules GetPageRules(const GURL& url) const;
  std::string GetHiddenStyleSheet(
      const std::vector<std::string>& classes,
      const std::vector<std::string>& ids,
      const std::vector<std::string>& exceptions) const;

 private:
  friend class base::NoDestructor<ContentBlocker>;

  struct LoadedEngine {
    std::unique_ptr<FilterEngine> engine;
    base::Time updated;
    bool complete = false;
  };

  ContentBlocker();
  ~ContentBlocker();

  static LoadedEngine LoadEngine(std::vector<size_t> lists);
  static std::vector<size_t> FindStale(std::vector<size_t> sources);
  static bool Store(size_t source, const base::FilePath& download);

  std::vector<size_t> EnabledLists() const;
  std::vector<size_t> EnabledSources() const;
  void Start();
  void Reload();
  void OnEngineLoaded(LoadedEngine loaded);
  void Refresh();
  void Download(std::vector<size_t> sources);
  void DownloadNext();
  void StartDownload(size_t source, const GURL& url);
  void OnDownloaded(size_t source, const GURL& url, base::FilePath download);
  void OnStored(size_t source, const GURL& url, bool stored);
  void OnDownloadFailed(size_t source, const GURL& url);

  bool started_ = false;
  bool ready_ = false;
  bool refreshing_ = false;
  bool refresh_requested_ = false;
  bool update_failed_ = false;
  bool has_every_list_ = false;
  base::Time last_updated_;
  std::unique_ptr<FilterEngine> engine_;
  std::set<std::string, std::less<>> session_sites_;
  std::vector<size_t> loaded_lists_;
  std::vector<size_t> pending_downloads_;
  std::unique_ptr<network::SimpleURLLoader> loader_;
  std::vector<base::OnceClosure> ready_callbacks_;
  base::RepeatingClosureList change_callbacks_;
  base::RepeatingTimer refresh_timer_;
  scoped_refptr<base::SequencedTaskRunner> file_runner_;
  base::WeakPtrFactory<ContentBlocker> weak_factory_{this};
};

}

#endif
