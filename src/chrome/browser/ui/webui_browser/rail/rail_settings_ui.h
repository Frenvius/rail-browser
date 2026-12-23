#ifndef CHROME_BROWSER_UI_WEBUI_BROWSER_RAIL_RAIL_SETTINGS_UI_H_
#define CHROME_BROWSER_UI_WEBUI_BROWSER_RAIL_RAIL_SETTINGS_UI_H_

#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/callback_list.h"

#include "base/memory/weak_ptr.h"
#include "base/task/cancelable_task_tracker.h"
#include "chrome/browser/ui/webui/top_chrome/top_chrome_web_ui_controller.h"
#include "chrome/browser/ui/webui/top_chrome/top_chrome_webui_config.h"
#include "chrome/browser/ui/webui_browser/rail/rail_profiles.h"
#include "chrome/browser/ui/webui_browser/rail/rail_settings.mojom.h"
#include "chrome/browser/ui/webui_browser/rail/rail_tab_organizer.h"
#include "components/favicon_base/favicon_types.h"
#include "mojo/public/cpp/bindings/pending_receiver.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "mojo/public/cpp/bindings/receiver.h"
#include "mojo/public/cpp/bindings/remote.h"

namespace content {
class WebUI;
}

namespace rail {

class RailSettingsUI;

inline constexpr char kRailSettingsHost[] = "rail-settings";
inline constexpr char kRailSettingsURL[] = "chrome://rail-settings/";

class RailSettingsUIConfig
    : public DefaultTopChromeWebUIConfig<RailSettingsUI> {
 public:
  RailSettingsUIConfig();
};

class RailSettingsUI : public TopChromeWebUIController,
                       public rail_settings::mojom::PageHandlerFactory,
                       public rail_settings::mojom::PageHandler {
 public:
  explicit RailSettingsUI(content::WebUI* web_ui);
  RailSettingsUI(const RailSettingsUI&) = delete;
  RailSettingsUI& operator=(const RailSettingsUI&) = delete;
  ~RailSettingsUI() override;

  static constexpr std::string_view GetWebUIName() { return "RailSettings"; }

  void BindInterface(
      mojo::PendingReceiver<rail_settings::mojom::PageHandlerFactory> receiver);

  void ShowSection(const std::string& section);

 private:
  void CreatePageHandler(
      mojo::PendingRemote<rail_settings::mojom::Page> page,
      mojo::PendingReceiver<rail_settings::mojom::PageHandler> handler)
      override;

  void ListProfiles(ListProfilesCallback callback) override;
  void GetSidebarState(GetSidebarStateCallback callback) override;
  void CreateProfile(const std::string& name,
                     CreateProfileCallback callback) override;
  void GetProfileDetail(const std::string& id,
                        GetProfileDetailCallback callback) override;
  void RenameProfile(const std::string& id, const std::string& name) override;
  void DeleteProfile(const std::string& id) override;
  void SetSearchEngine(const std::string& id,
                       const std::string& engine_id) override;
  void SetSearchSuggestions(const std::string& id, bool enabled) override;
  void OpenSearchSettings(const std::string& id) override;
  void GetOrganizeSettings(GetOrganizeSettingsCallback callback) override;
  void SetAssistantEnabled(bool enabled) override;
  void SetTidyEnabled(bool enabled) override;
  void SetOpenRouterKey(const std::string& key) override;
  void SetOrganizeModel(const std::string& model) override;
  void GetSidebarIconsOnly(GetSidebarIconsOnlyCallback callback) override;
  void SetSidebarIconsOnly(bool icons_only) override;
  void GetSidebarExpandOnHover(
      GetSidebarExpandOnHoverCallback callback) override;
  void SetSidebarExpandOnHover(bool expand) override;
  void GetThemedTitlebar(GetThemedTitlebarCallback callback) override;
  void SetThemedTitlebar(bool themed) override;
  void GetBrowserAutomation(GetBrowserAutomationCallback callback) override;
  void SetBrowserAutomation(bool enabled) override;
  void SetApproveAutomationConnections(bool approve) override;
  void GetGroupOpenedLinks(GetGroupOpenedLinksCallback callback) override;
  void SetGroupOpenedLinks(bool grouped) override;
  void GetReopenMiniWindows(GetReopenMiniWindowsCallback callback) override;
  void SetReopenMiniWindows(bool reopen) override;
  void GetMediaSettings(GetMediaSettingsCallback callback) override;
  void SetSidebarMediaControls(bool enabled) override;
  void SetAutoPip(bool enabled) override;
  void SetAutoPipPrivate(bool enabled) override;
  void GetTrailDepth(GetTrailDepthCallback callback) override;
  void SetTrailDepth(int32_t depth) override;
  void GetTabSleep(GetTabSleepCallback callback) override;
  void SetTabSleepMinutes(int32_t minutes) override;
  void SetMemoryLimit(int32_t gigabytes) override;
  void SetTabSleepExceptions(
      const std::vector<std::string>& exceptions) override;
  void SetTabArchiveHours(const std::string& id, int32_t hours) override;
  void GetContentBlocker(GetContentBlockerCallback callback) override;
  void SetContentBlockerEnabled(bool enabled) override;
  void SetFilterListEnabled(const std::string& id, bool enabled) override;
  void UpdateFilterLists() override;
  void SetContentBlockerAllowedSites(
      const std::vector<std::string>& sites) override;
  void GetSiteRoutes(GetSiteRoutesCallback callback) override;
  void AddSiteRoute(const std::string& site,
                    const std::string& space_id,
                    AddSiteRouteCallback callback) override;
  void SetSiteRoutes(
      std::vector<rail_settings::mojom::SiteRoutePtr> routes) override;
  void EditSiteRoute(uint32_t index,
                     const std::string& site,
                     EditSiteRouteCallback callback) override;
  void GetSpaceVisits(GetSpaceVisitsCallback callback) override;
  void GetSiteFavicon(const std::string& site,
                      const std::string& profile_id,
                      GetSiteFaviconCallback callback) override;
  void PlanSiteRoutes(const std::string& prompt,
                      PlanSiteRoutesCallback callback) override;
  void ApplyPlannedRoutes(
      std::vector<rail_settings::mojom::PlannedRoutePtr> routes,
      ApplyPlannedRoutesCallback callback) override;
  void GetVersions(GetVersionsCallback callback) override;
  void GetUpdateStatus(GetUpdateStatusCallback callback) override;
  void CheckForUpdates() override;
  void ApplyUpdate() override;
  void GetSendCrashReports(GetSendCrashReportsCallback callback) override;
  void SetSendCrashReports(bool enabled) override;
  void GetPushEnabled(GetPushEnabledCallback callback) override;
  void SetPushEnabled(bool enabled) override;
  void GetPushBackgroundEnabled(GetPushBackgroundEnabledCallback callback) override;
  void SetPushBackgroundEnabled(bool enabled) override;
  void OpenUrl(const std::string& url) override;
  void Close() override;

  void OnUpdateStatusChanged();
  void OnContentBlockerChanged();

  void OnProfileCreated(CreateProfileCallback callback,
                        std::optional<ProfileEntry> entry);
  void OnProfileResolvedForDetail(GetProfileDetailCallback callback,
                                  Profile* profile);
  void SendProfileDetail(GetProfileDetailCallback callback, Profile* profile);
  void OnProfileResolvedForRename(const std::string& name, Profile* profile);
  void OnProfileResolvedForEngine(const std::string& engine_id,
                                  Profile* profile);
  void OnProfileResolvedForFavicon(std::vector<std::string> hosts,
                                   GetSiteFaviconCallback callback,
                                   Profile* profile);
  void LoadSiteFavicon(std::vector<std::string> hosts,
                       GetSiteFaviconCallback callback,
                       base::WeakPtr<Profile> profile);
  void OnSiteFaviconLoaded(std::vector<std::string> hosts,
                           GetSiteFaviconCallback callback,
                           base::WeakPtr<Profile> profile,
                           const favicon_base::FaviconRawBitmapResult& result);

  std::vector<base::CallbackListSubscription> search_engine_subscriptions_;
  base::CancelableTaskTracker favicon_tracker_;
  base::CallbackListSubscription update_subscription_;
  base::CallbackListSubscription content_blocker_subscription_;
  std::string pending_section_;
  TabOrganizer route_planner_;

  mojo::Receiver<rail_settings::mojom::PageHandlerFactory>
      page_factory_receiver_{this};
  mojo::Receiver<rail_settings::mojom::PageHandler> page_handler_receiver_{
      this};
  mojo::Remote<rail_settings::mojom::Page> page_;

  base::WeakPtrFactory<RailSettingsUI> weak_factory_{this};

  WEB_UI_CONTROLLER_TYPE_DECL();
};

}

#endif
