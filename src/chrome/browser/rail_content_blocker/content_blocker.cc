#include "chrome/browser/rail_content_blocker/content_blocker.h"

#include <algorithm>
#include <array>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <utility>

#include "base/command_line.h"
#include "base/files/file.h"
#include "base/files/file_util.h"
#include "base/files/important_file_writer.h"
#include "base/functional/bind.h"
#include "base/path_service.h"
#include "base/strings/strcat.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/browser/rail_content_blocker/filter_engine.h"
#include "chrome/browser/rail_content_blocker/rail_rules.h"
#include "chrome/common/chrome_paths.h"
#include "components/language/core/browser/pref_names.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "components/prefs/scoped_user_pref_update.h"
#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "net/traffic_annotation/network_traffic_annotation.h"
#include "services/network/public/cpp/resource_request.h"
#include "services/network/public/cpp/shared_url_loader_factory.h"
#include "services/network/public/cpp/simple_url_loader.h"
#include "third_party/blink/public/mojom/loader/resource_load_info.mojom-shared.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace rail {

BASE_FEATURE(kRailContentBlocker, base::FEATURE_ENABLED_BY_DEFAULT);

namespace {

struct FilterList {
  const char* id;
  const char* name;
  const char* source;
  const char* url;
  std::string_view languages;
  const char* fallback_url = nullptr;
};

constexpr auto kFilterLists = std::to_array<FilterList>({
    {"ads", "Ads", "EasyList and AdGuard Base",
     "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/"
     "platforms/extension/ublock/filters/2.txt",
     "", "https://filters.adtidy.org/extension/ublock/filters/2.txt"},
    {"easyprivacy", "Trackers", "EasyPrivacy",
     "https://easylist.to/easylist/easyprivacy.txt", "",
     "https://easylist-downloads.adblockplus.org/easyprivacy.txt"},
    {"arabic", "Arabic", "Liste AR",
     "https://easylist-downloads.adblockplus.org/Liste_AR.txt", "ar"},
    {"bulgarian", "Bulgarian", "Bulgarian list",
     "https://easylist-downloads.adblockplus.org/bulgarian_list.txt", "bg"},
    {"chinese", "Chinese", "EasyList China",
     "https://easylist-downloads.adblockplus.org/easylistchina.txt", "zh"},
    {"czechslovak", "Czech and Slovak", "EasyList Czech and Slovak",
     "https://easylist-downloads.adblockplus.org/easylistczechslovak.txt",
     "cs,sk"},
    {"dutch", "Dutch", "EasyList Dutch",
     "https://easylist-downloads.adblockplus.org/easylistdutch.txt", "nl"},
    {"french", "French", "Liste FR",
     "https://easylist-downloads.adblockplus.org/liste_fr.txt", "fr"},
    {"german", "German", "EasyList Germany",
     "https://easylist-downloads.adblockplus.org/easylistgermany.txt", "de"},
    {"hebrew", "Hebrew", "EasyList Hebrew",
     "https://easylist-downloads.adblockplus.org/israellist.txt", "he,iw"},
    {"indian", "Indian languages", "IndianList",
     "https://easylist-downloads.adblockplus.org/indianlist.txt",
     "hi,bn,gu,kn,ml,mr,pa,ta,te"},
    {"indonesian", "Indonesian", "ABPindo",
     "https://easylist-downloads.adblockplus.org/abpindo.txt", "id,in"},
    {"italian", "Italian", "EasyList Italy",
     "https://easylist-downloads.adblockplus.org/easylistitaly.txt", "it"},
    {"japanese", "Japanese", "AdGuard Japanese",
     "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/"
     "platforms/extension/ublock/filters/7.txt",
     "ja"},
    {"korean", "Korean", "KoreanList",
     "https://easylist-downloads.adblockplus.org/koreanlist.txt", "ko"},
    {"latvian", "Latvian", "Latvian List",
     "https://easylist-downloads.adblockplus.org/latvianlist.txt", "lv"},
    {"lithuanian", "Lithuanian", "EasyList Lithuania",
     "https://easylist-downloads.adblockplus.org/easylistlithuania.txt", "lt"},
    {"nordic", "Nordic languages", "Dandelion Sprout's Nordic Filters",
     "https://easylist-downloads.adblockplus.org/"
     "dandelion_sprouts_nordic_filters.txt",
     "da,fi,fo,is,nb,nn,no,sv"},
    {"polish", "Polish", "EasyList Polish",
     "https://easylist-downloads.adblockplus.org/easylistpolish.txt", "pl"},
    {"portuguese", "Portuguese", "EasyList Portuguese",
     "https://easylist-downloads.adblockplus.org/easylistportuguese.txt", "pt"},
    {"romanian", "Romanian", "ROList",
     "https://easylist-downloads.adblockplus.org/rolist.txt", "ro"},
    {"russian", "Russian, Ukrainian, Uzbek and Kazakh", "RU AdList",
     "https://easylist-downloads.adblockplus.org/ruadlist.txt", "ru,uk,uz,kk"},
    {"spanish", "Spanish", "EasyList Spanish",
     "https://easylist-downloads.adblockplus.org/easylistspanish.txt", "es"},
    {"turkish", "Turkish", "AdGuard Turkish",
     "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/"
     "platforms/extension/ublock/filters/13.txt",
     "tr"},
    {"vietnamese", "Vietnamese", "ABPVN List",
     "https://easylist-downloads.adblockplus.org/abpvn.txt", "vi"},
});

constexpr size_t kRailRules = kFilterLists.size();
constexpr char kRailRulesId[] = "rail";
constexpr char kRailRulesUrl[] =
    "https://raw.githubusercontent.com/Frenvius/rail-browser/master/feeds/"
    "rail_rules.txt";
constexpr char kRailRulesUrlSwitch[] = "rail-rules-url";

constexpr char kEnabledPref[] = "rail.content_blocker.enabled";
constexpr char kListsPref[] = "rail.content_blocker.lists";
constexpr char kAllowedSitesPref[] = "rail.content_blocker.allowed_sites";

constexpr char kListDirectory[] = "RailContentBlocker";
constexpr auto kListHeaders =
    std::to_array<std::string_view>({"[Adblock Plus", "![Adblock Plus"});
constexpr size_t kMinListBytes = 4 * 1024;
constexpr size_t kMaxListBytes = 32 * 1024 * 1024;
constexpr base::TimeDelta kDownloadTimeout = base::Minutes(2);
constexpr base::TimeDelta kListLifetime = base::Days(4);
constexpr base::TimeDelta kRailRulesLifetime = base::Hours(6);
constexpr base::TimeDelta kRefreshInterval = base::Minutes(15);

constexpr net::NetworkTrafficAnnotationTag kTrafficAnnotation =
    net::DefineNetworkTrafficAnnotation("rail_content_blocker", R"(
      semantics {
        sender: "Rail Content Blocker"
        description:
          "Downloads the public filter lists that name the ads and trackers "
          "the built-in content blocker stops, and Rail's own signed rules."
        trigger:
          "The first browser start, then every four days for the lists and "
          "every six hours for Rail's rules, and when the user turns a list on "
          "or asks for an update in Rail settings."
        data: "None."
        destination: OTHER
        destination_other: "The servers of the filter list authors and GitHub"
      }
      policy {
        cookies_allowed: NO
        setting: "The Ad Blocker section of Rail settings."
        policy_exception_justification: "Not implemented."
      })");

base::FilePath PathFor(size_t source) {
  base::FilePath user_data;
  base::PathService::Get(chrome::DIR_USER_DATA, &user_data);
  const char* id =
      source == kRailRules ? kRailRulesId : kFilterLists[source].id;
  return user_data.AppendASCII(kListDirectory)
      .AppendASCII(base::StrCat({id, ".txt"}));
}

GURL UrlFor(size_t source) {
  if (source != kRailRules) {
    return GURL(kFilterLists[source].url);
  }
  const base::CommandLine& command_line =
      *base::CommandLine::ForCurrentProcess();
  return GURL(command_line.HasSwitch(kRailRulesUrlSwitch)
                  ? command_line.GetSwitchValueASCII(kRailRulesUrlSwitch)
                  : kRailRulesUrl);
}

GURL FallbackUrlFor(size_t source) {
  if (source == kRailRules || !kFilterLists[source].fallback_url) {
    return GURL();
  }
  return GURL(kFilterLists[source].fallback_url);
}

std::optional<RailRules> ReadStoredRules() {
  std::string body;
  if (!base::ReadFileToStringWithMaxSize(PathFor(kRailRules), &body,
                                         kMaxListBytes)) {
    return std::nullopt;
  }
  return OpenSignedRules(body);
}

RailRules NewestRules() {
  RailRules built_in = built_in_rules();
  std::optional<RailRules> stored = ReadStoredRules();
  return stored && stored->version > built_in.version ? *std::move(stored)
                                                      : built_in;
}

std::set<std::string> BrowserLanguages() {
  std::string locales = g_browser_process->GetApplicationLocale();
  for (Profile* profile :
       g_browser_process->profile_manager()->GetLoadedProfiles()) {
    base::StrAppend(&locales, {",", profile->GetPrefs()->GetString(
                                        language::prefs::kAcceptLanguages)});
  }
  std::set<std::string> languages;
  for (std::string_view locale : base::SplitStringPiece(
           locales, ",", base::TRIM_WHITESPACE, base::SPLIT_WANT_NONEMPTY)) {
    languages.insert(base::ToLowerASCII(locale.substr(0, locale.find('-'))));
  }
  return languages;
}

bool IsListEnabled(size_t index, const std::set<std::string>& languages) {
  const FilterList& list = kFilterLists[index];
  const std::optional<bool> choice =
      g_browser_process->local_state()->GetDict(kListsPref).FindBool(list.id);
  return choice.value_or(
      list.languages.empty() ||
      std::ranges::any_of(
          base::SplitString(list.languages, ",", base::KEEP_WHITESPACE,
                            base::SPLIT_WANT_ALL),
          [&languages](const std::string& language) {
            return languages.contains(language);
          }));
}

bool Covers(std::string_view site, std::string_view host) {
  return host == site || (host.size() > site.size() && host.ends_with(site) &&
                          host[host.size() - site.size() - 1] == '.');
}

std::string SiteFor(std::string_view host) {
  const std::string domain =
      net::registry_controlled_domains::GetDomainAndRegistry(
          host, net::registry_controlled_domains::INCLUDE_PRIVATE_REGISTRIES);
  return domain.empty() ? std::string(host) : domain;
}

bool IsUsableList(std::string_view body) {
  return body.size() >= kMinListBytes &&
         std::ranges::any_of(kListHeaders, [body](std::string_view header) {
           return body.starts_with(header);
         });
}

bool IsUsable(size_t source, std::string_view body) {
  if (source != kRailRules) {
    return IsUsableList(body);
  }
  const std::optional<RailRules> rules = OpenSignedRules(body);
  const std::optional<RailRules> stored = ReadStoredRules();
  return rules && (!stored || rules->version >= stored->version);
}

bool IsFresh(size_t source) {
  base::File::Info info;
  if (!base::GetFileInfo(PathFor(source), &info)) {
    return false;
  }
  const base::TimeDelta age =
      (base::Time::Now() - info.last_modified).magnitude();
  return source == kRailRules
             ? age <= kRailRulesLifetime && ReadStoredRules().has_value()
             : age <= kListLifetime &&
                   info.size >= static_cast<int64_t>(kMinListBytes);
}

std::string_view FilterTypeFor(int resource_type) {
  using blink::mojom::ResourceType;
  switch (static_cast<ResourceType>(resource_type)) {
    case ResourceType::kMainFrame:
    case ResourceType::kNavigationPreloadMainFrame:
      return "document";
    case ResourceType::kSubFrame:
    case ResourceType::kNavigationPreloadSubFrame:
      return "subdocument";
    case ResourceType::kStylesheet:
      return "stylesheet";
    case ResourceType::kScript:
    case ResourceType::kWorker:
    case ResourceType::kSharedWorker:
    case ResourceType::kServiceWorker:
      return "script";
    case ResourceType::kImage:
    case ResourceType::kFavicon:
      return "image";
    case ResourceType::kFontResource:
      return "font";
    case ResourceType::kObject:
    case ResourceType::kPluginResource:
      return "object";
    case ResourceType::kMedia:
      return "media";
    case ResourceType::kXhr:
    case ResourceType::kJson:
      return "xmlhttprequest";
    case ResourceType::kPing:
      return "ping";
    case ResourceType::kCspReport:
      return "csp_report";
    case ResourceType::kSubResource:
    case ResourceType::kPrefetch:
      return "other";
  }
  return "other";
}

}

void RegisterContentBlockerLocalStatePrefs(PrefRegistrySimple* registry) {
  registry->RegisterBooleanPref(kEnabledPref, true);
  registry->RegisterDictionaryPref(kListsPref);
  registry->RegisterListPref(kAllowedSitesPref);
}

bool ContentBlocker::IsAvailable() {
  return base::FeatureList::IsEnabled(kRailContentBlocker);
}

ContentBlocker& ContentBlocker::Get() {
  static base::NoDestructor<ContentBlocker> instance;
  return *instance;
}

ContentBlocker::ContentBlocker()
    : file_runner_(base::ThreadPool::CreateSequencedTaskRunner(
          {base::MayBlock(), base::TaskPriority::USER_BLOCKING,
           base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN})) {
  if (enabled()) {
    Start();
    Refresh();
  }
}

ContentBlocker::~ContentBlocker() = default;

bool ContentBlocker::enabled() const {
  return IsAvailable() &&
         g_browser_process->local_state()->GetBoolean(kEnabledPref);
}

void ContentBlocker::SetEnabled(bool enabled) {
  g_browser_process->local_state()->SetBoolean(kEnabledPref, enabled);
  if (enabled) {
    Start();
    Refresh();
  }
  change_callbacks_.Notify();
}

std::vector<ContentBlocker::ListState> ContentBlocker::GetLists() const {
  const std::set<std::string> languages = BrowserLanguages();
  std::vector<ListState> lists;
  for (size_t index = 0; index < kFilterLists.size(); ++index) {
    const FilterList& list = kFilterLists[index];
    lists.push_back({list.id, list.name, list.source, !list.languages.empty(),
                     IsListEnabled(index, languages)});
  }
  return lists;
}

void ContentBlocker::SetListEnabled(std::string_view id, bool enabled) {
  if (!std::ranges::contains(kFilterLists, id, &FilterList::id)) {
    return;
  }
  ScopedDictPrefUpdate(g_browser_process->local_state(), kListsPref)
      ->Set(id, enabled);
  if (started_) {
    Reload();
    Refresh();
  }
  change_callbacks_.Notify();
}

void ContentBlocker::UpdateNow() {
  if (!started_ || refreshing_) {
    return;
  }
  refreshing_ = true;
  Download(EnabledSources());
}

std::vector<std::string> ContentBlocker::GetAllowedSites() const {
  std::vector<std::string> sites;
  for (const base::Value& site :
       g_browser_process->local_state()->GetList(kAllowedSitesPref)) {
    if (site.is_string()) {
      sites.push_back(site.GetString());
    }
  }
  return sites;
}

void ContentBlocker::SetAllowedSites(const std::vector<std::string>& sites) {
  base::ListValue stored;
  for (const std::string& site : sites) {
    if (!site.empty()) {
      stored.Append(base::ToLowerASCII(site));
    }
  }
  g_browser_process->local_state()->SetList(kAllowedSitesPref,
                                            std::move(stored));
  change_callbacks_.Notify();
}

bool ContentBlocker::IsSiteAllowed(std::string_view host) const {
  const auto covers = [host](const std::string& site) {
    return Covers(site, host);
  };
  return std::ranges::any_of(session_sites_, covers) ||
         std::ranges::any_of(GetAllowedSites(), covers);
}

void ContentBlocker::AllowSite(std::string_view host, bool remember) {
  if (IsSiteAllowed(host)) {
    return;
  }
  if (!remember) {
    session_sites_.insert(SiteFor(host));
    change_callbacks_.Notify();
    return;
  }
  std::vector<std::string> sites = GetAllowedSites();
  sites.push_back(SiteFor(host));
  SetAllowedSites(sites);
}

void ContentBlocker::DisallowSite(std::string_view host) {
  const auto covers = [host](const std::string& site) {
    return Covers(site, host);
  };
  std::erase_if(session_sites_, covers);
  std::vector<std::string> sites = GetAllowedSites();
  std::erase_if(sites, covers);
  SetAllowedSites(sites);
}

base::CallbackListSubscription ContentBlocker::AddChangeCallback(
    base::RepeatingClosure callback) {
  return change_callbacks_.Add(std::move(callback));
}

void ContentBlocker::RunWhenReady(base::OnceClosure callback) {
  if (ready_) {
    std::move(callback).Run();
    return;
  }
  ready_callbacks_.push_back(std::move(callback));
}

BlockingDecision ContentBlocker::Check(const network::ResourceRequest& request,
                                       const url::Origin& source) const {
  return engine_ ? engine_->Check(request.url, source,
                                  FilterTypeFor(request.resource_type),
                                  request.method)
                 : BlockingDecision();
}

bool ContentBlocker::ShouldBlockSocket(const GURL& url,
                                       const url::Origin& source) const {
  return engine_ && engine_->Check(url, source, "websocket", "GET").blocked;
}

bool ContentBlocker::ShouldBlockPopup(const GURL& url,
                                      const url::Origin& source) const {
  return engine_ && engine_->BlocksPopup(url, source);
}

PageRules ContentBlocker::GetPageRules(const GURL& url) const {
  return engine_ ? engine_->GetPageRules(url) : PageRules();
}

std::string ContentBlocker::GetHiddenStyleSheet(
    const std::vector<std::string>& classes,
    const std::vector<std::string>& ids,
    const std::vector<std::string>& exceptions) const {
  return engine_ ? engine_->GetHiddenStyleSheet(classes, ids, exceptions)
                 : std::string();
}

ContentBlocker::LoadedEngine ContentBlocker::LoadEngine(
    std::vector<size_t> lists) {
  LoadedEngine loaded;
  std::vector<std::string> bodies;
  for (size_t index : lists) {
    const base::FilePath path = PathFor(index);
    base::File::Info info;
    std::string body;
    if (!base::GetFileInfo(path, &info) ||
        !base::ReadFileToStringWithMaxSize(path, &body, kMaxListBytes) ||
        !IsUsableList(body)) {
      continue;
    }
    loaded.updated = loaded.updated.is_null()
                         ? info.last_modified
                         : std::min(loaded.updated, info.last_modified);
    bodies.push_back(std::move(body));
  }
  loaded.complete = bodies.size() == lists.size();
  if (!bodies.empty()) {
    loaded.engine = std::make_unique<FilterEngine>(bodies, NewestRules());
  }
  return loaded;
}

std::vector<size_t> ContentBlocker::FindStale(std::vector<size_t> sources) {
  std::erase_if(sources, IsFresh);
  return sources;
}

bool ContentBlocker::Store(size_t source, const base::FilePath& download) {
  const base::FilePath path = PathFor(source);
  std::string body;
  const bool read =
      base::ReadFileToStringWithMaxSize(download, &body, kMaxListBytes);
  base::DeleteFile(download);
  return read && IsUsable(source, body) &&
         base::CreateDirectory(path.DirName()) &&
         base::ImportantFileWriter::WriteFileAtomically(path, body);
}

std::vector<size_t> ContentBlocker::EnabledLists() const {
  const std::set<std::string> languages = BrowserLanguages();
  std::vector<size_t> lists;
  for (size_t index = 0; index < kFilterLists.size(); ++index) {
    if (IsListEnabled(index, languages)) {
      lists.push_back(index);
    }
  }
  return lists;
}

std::vector<size_t> ContentBlocker::EnabledSources() const {
  std::vector<size_t> sources = EnabledLists();
  sources.push_back(kRailRules);
  return sources;
}

void ContentBlocker::Start() {
  if (started_) {
    return;
  }
  started_ = true;
  Reload();
  refresh_timer_.Start(FROM_HERE, kRefreshInterval, this,
                       &ContentBlocker::Refresh);
}

void ContentBlocker::Reload() {
  loaded_lists_ = EnabledLists();
  file_runner_->PostTaskAndReplyWithResult(
      FROM_HERE, base::BindOnce(&ContentBlocker::LoadEngine, loaded_lists_),
      base::BindOnce(&ContentBlocker::OnEngineLoaded,
                     weak_factory_.GetWeakPtr()));
}

void ContentBlocker::OnEngineLoaded(LoadedEngine loaded) {
  if (loaded.engine || EnabledLists().empty()) {
    engine_ = std::move(loaded.engine);
    last_updated_ = loaded.updated;
    has_every_list_ = loaded.complete;
  }
  ready_ = true;
  for (base::OnceClosure& callback : std::exchange(ready_callbacks_, {})) {
    std::move(callback).Run();
  }
  change_callbacks_.Notify();
}

void ContentBlocker::Refresh() {
  if (refreshing_) {
    refresh_requested_ = true;
    return;
  }
  if (!enabled()) {
    return;
  }
  if (EnabledLists() != loaded_lists_) {
    Reload();
  }
  refreshing_ = true;
  file_runner_->PostTaskAndReplyWithResult(
      FROM_HERE, base::BindOnce(&ContentBlocker::FindStale, EnabledSources()),
      base::BindOnce(&ContentBlocker::Download, weak_factory_.GetWeakPtr()));
}

void ContentBlocker::Download(std::vector<size_t> sources) {
  std::ranges::reverse(sources);
  pending_downloads_ = std::move(sources);
  if (!pending_downloads_.empty()) {
    update_failed_ = false;
    change_callbacks_.Notify();
  }
  DownloadNext();
}

void ContentBlocker::DownloadNext() {
  if (pending_downloads_.empty()) {
    loader_.reset();
    refreshing_ = false;
    if (std::exchange(refresh_requested_, false)) {
      Refresh();
    }
    change_callbacks_.Notify();
    return;
  }
  const size_t source = pending_downloads_.back();
  pending_downloads_.pop_back();
  StartDownload(source, UrlFor(source));
}

void ContentBlocker::StartDownload(size_t source, const GURL& url) {
  auto request = std::make_unique<network::ResourceRequest>();
  request->url = url;
  request->credentials_mode = network::mojom::CredentialsMode::kOmit;
  loader_ =
      network::SimpleURLLoader::Create(std::move(request), kTrafficAnnotation);
  loader_->SetTimeoutDuration(kDownloadTimeout);
  loader_->DownloadToTempFile(
      g_browser_process->shared_url_loader_factory().get(),
      base::BindOnce(&ContentBlocker::OnDownloaded, weak_factory_.GetWeakPtr(),
                     source, url),
      kMaxListBytes);
}

void ContentBlocker::OnDownloaded(size_t source,
                                  const GURL& url,
                                  base::FilePath download) {
  if (download.empty()) {
    OnDownloadFailed(source, url);
    return;
  }
  file_runner_->PostTaskAndReplyWithResult(
      FROM_HERE,
      base::BindOnce(&ContentBlocker::Store, source, std::move(download)),
      base::BindOnce(&ContentBlocker::OnStored, weak_factory_.GetWeakPtr(),
                     source, url));
}

void ContentBlocker::OnStored(size_t source, const GURL& url, bool stored) {
  if (!stored) {
    OnDownloadFailed(source, url);
    return;
  }
  Reload();
  DownloadNext();
}

void ContentBlocker::OnDownloadFailed(size_t source, const GURL& url) {
  const GURL fallback = FallbackUrlFor(source);
  if (fallback.is_valid() && url != fallback) {
    StartDownload(source, fallback);
    return;
  }
  update_failed_ = true;
  DownloadNext();
}

}
