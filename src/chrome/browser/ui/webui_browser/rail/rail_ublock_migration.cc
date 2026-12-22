#include "chrome/browser/ui/webui_browser/rail/rail_ublock_migration.h"

#include <memory>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "base/location.h"
#include "base/memory/weak_ptr.h"
#include "base/one_shot_event.h"
#include "base/strings/strcat.h"
#include "base/strings/string_split.h"
#include "base/supports_user_data.h"
#include "base/values.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/rail_content_blocker/content_blocker.h"
#include "extensions/browser/api/storage/storage_area_namespace.h"
#include "extensions/browser/api/storage/storage_frontend.h"
#include "extensions/browser/extension_registrar.h"
#include "extensions/browser/extension_registry.h"
#include "extensions/browser/extension_system.h"
#include "extensions/browser/uninstall_reason.h"
#include "extensions/common/extension.h"
#include "url/gurl.h"

namespace rail {

namespace {

constexpr char kBundledUblockId[] = "fkgkibajhfbepljeaefdnfnegdcjomkh";
constexpr char kTrustedSitesKey[] = "netWhitelist";
constexpr char kOwnFiltersKey[] = "user-filters";
constexpr char kOwnListsKey[] = "importedLists";

const extensions::Extension* FindBundledUblock(Profile* profile) {
  return extensions::ExtensionRegistry::Get(profile)->GetInstalledExtension(
      kBundledUblockId);
}

bool HasOwnFilters(const base::DictValue& settings) {
  const std::string* filters = settings.FindString(kOwnFiltersKey);
  const base::ListValue* lists = settings.FindList(kOwnListsKey);
  return (filters && !filters->empty()) || (lists && !lists->empty());
}

bool IsHost(std::string_view directive) {
  return directive.contains('.') &&
         GURL(base::StrCat({"http://", directive})).host() == directive;
}

std::vector<std::string> TrustedHosts(const base::DictValue& settings) {
  std::vector<std::string> directives;
  if (const std::string* text = settings.FindString(kTrustedSitesKey)) {
    directives = base::SplitString(*text, "\n", base::TRIM_WHITESPACE,
                                   base::SPLIT_WANT_NONEMPTY);
  } else if (const base::ListValue* list =
                 settings.FindList(kTrustedSitesKey)) {
    for (const base::Value& directive : *list) {
      if (directive.is_string()) {
        directives.push_back(directive.GetString());
      }
    }
  }
  std::erase_if(directives, [](const std::string& directive) {
    return !IsHost(directive);
  });
  return directives;
}

void AllowTrustedHosts(const base::DictValue& settings) {
  ContentBlocker& blocker = ContentBlocker::Get();
  std::vector<std::string> sites = blocker.GetAllowedSites();
  const size_t known = sites.size();
  for (std::string& host : TrustedHosts(settings)) {
    if (!blocker.IsSiteAllowed(host)) {
      sites.push_back(std::move(host));
    }
  }
  if (sites.size() != known) {
    blocker.SetAllowedSites(sites);
  }
}

void OnSettingsRead(base::WeakPtr<Profile> profile,
                    extensions::StorageFrontend::GetResult result) {
  if (!profile || !FindBundledUblock(profile.get()) || !result.status.success ||
      !result.data || HasOwnFilters(*result.data)) {
    return;
  }
  AllowTrustedHosts(*result.data);
  extensions::ExtensionRegistrar::Get(profile.get())
      ->UninstallExtension(kBundledUblockId,
                           extensions::UNINSTALL_REASON_MIGRATED, nullptr);
}

void ReadSettings(base::WeakPtr<Profile> profile) {
  const ContentBlocker& blocker = ContentBlocker::Get();
  if (!profile || !blocker.enabled() || !blocker.has_every_list()) {
    return;
  }
  const extensions::Extension* ublock = FindBundledUblock(profile.get());
  if (!ublock) {
    return;
  }
  extensions::StorageFrontend::Get(profile.get())
      ->GetValues(ublock, extensions::StorageAreaNamespace::kLocal,
                  std::vector<std::string>{kTrustedSitesKey, kOwnFiltersKey,
                                           kOwnListsKey},
                  base::BindOnce(&OnSettingsRead, profile));
}

void ReadSettingsWhenBlockerIsReady(base::WeakPtr<Profile> profile) {
  if (profile && FindBundledUblock(profile.get())) {
    ContentBlocker::Get().RunWhenReady(
        base::BindOnce(&ReadSettings, std::move(profile)));
  }
}

}

void ReplaceBundledUblock(Profile* profile) {
  static int scheduled_key;
  if (!ContentBlocker::IsAvailable() || !profile || profile->IsOffTheRecord() ||
      profile->GetUserData(&scheduled_key)) {
    return;
  }
  profile->SetUserData(&scheduled_key,
                       std::make_unique<base::SupportsUserData::Data>());
  extensions::ExtensionSystem::Get(profile)->ready().Post(
      FROM_HERE,
      base::BindOnce(&ReadSettingsWhenBlockerIsReady, profile->GetWeakPtr()));
}

}
