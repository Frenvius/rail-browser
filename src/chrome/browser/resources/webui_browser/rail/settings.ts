import '//resources/cr_elements/cr_icon/cr_icon.js';
import '//resources/cr_elements/cr_toggle/cr_toggle.js';
import '//resources/cr_elements/icons.html.js';

import {CrLitElement} from '//resources/lit/v3_0/lit.rollup.js';
import type {PropertyValues} from '//resources/lit/v3_0/lit.rollup.js';
import {isMac} from '//resources/js/platform.js';

import type {ContentBlockerState, FilterList, ProfileDetail, SettingsProfile, SiteRoute} from '../rail_settings.mojom-webui.js';
import {browserProxyFactory, UpdateStatus} from '../rail_settings.mojom-webui.js';

import {pageFavicon} from './format_url.js';
import type {PlanSpace} from './route_plan.js';
import {buildRoutePrompt, parseRoutePlan, routeSite} from './route_plan.js';
import {getCss} from './settings.css.js';
import {getHtml} from './settings.html.js';
import {DEFAULT_PROFILE_NAME} from './spaces.js';
import type {ArchiveHours} from './tab_archive.js';
import {archiveHoursFor, archiveSource} from './tab_archive.js';
import {normalizeSleepSite} from './tab_sleep.js';

export interface ProfileRow {
  id: string;
  name: string;
  spaces: string[];
}

export interface SpaceChoice {
  id: string;
  name: string;
  profile: string;
}

interface StoredSpaceRecord {
  id: string;
  name: string;
  profile?: string;
  pinned?: Array<{url?: string}>;
  tabs?: Array<{url?: string}|string>;
}

function storedSpaces(state: string): StoredSpaceRecord[] {
  try {
    const parsed = JSON.parse(state || 'null');
    return Array.isArray(parsed?.spaces) ? parsed.spaces : [];
  } catch (e) {
    return [];
  }
}

function storedTabUrls(space: StoredSpaceRecord): string[] {
  return [...(space.pinned ?? []), ...(space.tabs ?? [])].flatMap(
      tab => typeof tab === 'object' && tab?.url ? [tab.url] : []);
}

function spaceNamesByProfile(spaces: StoredSpaceRecord[]):
    Map<string, string[]> {
  const names = new Map<string, string[]>();
  for (const space of spaces) {
    const id = space.profile ?? '';
    const bucket = names.get(id) ?? [];
    bucket.push(space.name);
    names.set(id, bucket);
  }
  return names;
}

export class RailSettingsElement extends CrLitElement {
  static get is() {
    return 'rail-settings';
  }

  static override get styles() {
    return getCss();
  }

  override render() {
    return getHtml.bind(this)();
  }

  static override get properties() {
    return {
      profiles_: {type: Array, state: true},
      creating_: {type: Boolean, state: true},
      openRow_: {type: Object, state: true},
      detail_: {type: Object, state: true},
      renaming_: {type: Boolean, state: true},
      confirmingDelete_: {type: Boolean, state: true},
      hasKey_: {type: Boolean, state: true},
      assistantEnabled_: {type: Boolean, state: true},
      tidyEnabled_: {type: Boolean, state: true},
      model_: {type: String, state: true},
      sidebarIconsOnly_: {type: Boolean, state: true},
      sidebarExpandOnHover_: {type: Boolean, state: true},
      themedTitlebar_: {type: Boolean, state: true},
      browserAutomationEnabled_: {type: Boolean, state: true},
      browserAutomationAllowed_: {type: Boolean, state: true},
      browserAutomationLaunch_: {type: Boolean, state: true},
      browserAutomationAddress_: {type: String, state: true},
      browserAutomationAutoApprove_: {type: Boolean, state: true},
      sidebarMediaControls_: {type: Boolean, state: true},
      autoPip_: {type: Boolean, state: true},
      autoPipPrivate_: {type: Boolean, state: true},
      groupOpenedLinks_: {type: Boolean, state: true},
      reopenMiniWindows_: {type: Boolean, state: true},
      trailDepth_: {type: Number, state: true},
      sleepMinutes_: {type: Number, state: true},
      memoryLimitGb_: {type: Number, state: true},
      sleepSites_: {type: Array, state: true},
      archiveHours_: {type: Object, state: true},
      contentBlocker_: {type: Object, state: true},
      spaces_: {type: Array, state: true},
      routes_: {type: Array, state: true},
      favicons_: {type: Object, state: true},
      routeInvalid_: {type: Boolean, state: true},
      editingRoute_: {type: Number, state: true},
      routeEditInvalid_: {type: Boolean, state: true},
      planning_: {type: Boolean, state: true},
      planNote_: {type: String, state: true},
      section_: {type: String, state: true},
      customModel_: {type: Boolean, state: true},
      editingKey_: {type: Boolean, state: true},
      railVersion_: {type: String, state: true},
      chromiumVersion_: {type: String, state: true},
      updateStatus_: {type: Number, state: true},
      readyVersion_: {type: String, state: true},
      sendCrashReports_: {type: Boolean, state: true},
      pushEnabled_: {type: Boolean, state: true},
      pushBackgroundEnabled_: {type: Boolean, state: true},
    };
  }

  protected accessor section_ = 'general';
  private readonly allSections_ = [
    {id: 'general', label: 'General'},
    {id: 'tabs', label: 'Tabs'},
    {id: 'blocker', label: 'Ad Blocker'},
    {id: 'profiles', label: 'Profiles'},
    {id: 'assistant', label: 'Assistant'},
    {id: 'about', label: 'About'},
  ];

  protected accessor profiles_: ProfileRow[] = [];
  protected accessor creating_ = false;
  protected accessor openRow_: ProfileRow|null = null;
  protected accessor detail_: ProfileDetail|null = null;
  protected accessor renaming_ = false;
  protected accessor confirmingDelete_ = false;
  protected accessor hasKey_ = false;
  protected accessor assistantEnabled_ = true;
  protected accessor tidyEnabled_ = true;
  protected accessor model_ = '';
  protected accessor sidebarIconsOnly_ = false;
  protected accessor sidebarExpandOnHover_ = true;
  protected accessor themedTitlebar_ = true;
  protected accessor browserAutomationEnabled_ = false;
  protected accessor browserAutomationAllowed_ = true;
  protected accessor browserAutomationLaunch_ = false;
  protected accessor browserAutomationAddress_ = '';
  protected accessor browserAutomationAutoApprove_ = false;
  protected accessor sidebarMediaControls_ = true;
  protected accessor autoPip_ = true;
  protected accessor autoPipPrivate_ = false;
  protected accessor groupOpenedLinks_ = true;
  protected accessor reopenMiniWindows_ = false;
  protected accessor trailDepth_ = 1;
  protected accessor sleepMinutes_ = 30;
  protected accessor memoryLimitGb_ = 0;
  protected accessor sleepSites_: string[] = [];
  protected accessor archiveHours_: ArchiveHours = {};
  protected accessor contentBlocker_: ContentBlockerState|null = null;
  protected accessor spaces_: SpaceChoice[] = [];
  protected accessor routes_: SiteRoute[] = [];
  protected accessor favicons_: {[key: string]: string} = {};
  private requestedFavicons_ = new Set<string>();
  protected accessor routeInvalid_ = false;
  protected accessor editingRoute_ = -1;
  protected accessor routeEditInvalid_ = false;
  protected accessor planning_ = false;
  protected accessor planNote_ = '';
  protected accessor customModel_ = false;
  protected accessor editingKey_ = false;
  protected accessor railVersion_ = '';
  protected accessor chromiumVersion_ = '';
  protected accessor updateStatus_ = UpdateStatus.kUnavailable;
  protected accessor readyVersion_ = '';
  protected accessor sendCrashReports_ = false;
  protected accessor pushEnabled_ = true;
  protected accessor pushBackgroundEnabled_ = true;
  protected readonly models_ = [
    {id: 'z-ai/glm-5.3-flash', name: 'GLM 5.3 Flash', price: '$0.01 / $0.20'},
    {
      id: 'anthropic/claude-haiku-5.5',
      name: 'Claude Haiku 5.5',
      price: '$0.10 / $0.50',
    },
    {id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', price: '$0.10 / $0.50'},
    {id: 'qwen/qwen3.8-flash', name: 'Qwen3.8 Flash', price: '$0.15 / $0.47'},
    {
      id: 'minimax/minimax-m3.1-flash',
      name: 'MiniMax M3.1 Flash',
      price: '$0.15 / $0.60',
    },
    {
      id: 'deepseek/deepseek-v4.1-flash',
      name: 'DeepSeek V4.1 Flash',
      price: '$0.17 / $0.66',
    },
    {
      id: 'google/gemini-3.5-flash-lite',
      name: 'Gemini 3.5 Flash Lite',
      price: '$0.30 / $2.50',
    },
  ];
  protected readonly trailDepthChoices_ = [
    {depth: 1, label: '1 level'},
    {depth: 2, label: '2 levels'},
    {depth: 3, label: '3 levels'},
    {depth: 4, label: '4 levels'},
    {depth: 5, label: '5 levels'},
    {depth: 0, label: 'Unlimited'},
  ];
  protected readonly sleepChoices_ = [
    {minutes: 0, label: 'Never'},
    {minutes: 15, label: '15 minutes'},
    {minutes: 30, label: '30 minutes'},
    {minutes: 60, label: '1 hour'},
    {minutes: 120, label: '2 hours'},
    {minutes: 360, label: '6 hours'},
  ];
  protected readonly memoryLimitChoices_ = [
    {gigabytes: 0, label: 'Off'},
    {gigabytes: 4, label: '4 GB'},
    {gigabytes: 6, label: '6 GB'},
    {gigabytes: 8, label: '8 GB'},
    {gigabytes: 12, label: '12 GB'},
    {gigabytes: 16, label: '16 GB'},
    {gigabytes: 24, label: '24 GB'},
  ];
  protected readonly archiveChoices_ = [
    {hours: 0, label: 'Never'},
    {hours: 12, label: '12 hours'},
    {hours: 24, label: '1 day'},
    {hours: 168, label: '7 days'},
    {hours: 720, label: '30 days'},
  ];

  override connectedCallback() {
    super.connectedCallback();
    this.toggleAttribute('mac', navigator.userAgent.includes('Macintosh'));
    this.addEventListener('keydown', e => this.onKeydown_(e), true);
    const router = browserProxyFactory.getInstance().callbackRouter;
    router.onUpdateStatusChanged.addListener(
        (status: UpdateStatus, version: string|null) =>
            this.setUpdateStatus_(status, version));
    router.onContentBlockerChanged.addListener((state: ContentBlockerState) => {
      this.contentBlocker_ = state;
    });
    router.onShowSection.addListener((section: string) => {
      this.section_ = section;
      this.onBackClick_();
    });
    this.load_();
  }

  override updated(changedProperties: PropertyValues<this>) {
    super.updated(changedProperties);
    const changedPrivateProperties =
        changedProperties as Map<PropertyKey, unknown>;
    if (changedPrivateProperties.has('routes_') ||
        changedPrivateProperties.has('sleepSites_') ||
        changedPrivateProperties.has('contentBlocker_') ||
        changedPrivateProperties.has('spaces_')) {
      this.loadFavicons_();
    }
  }

  private async load_() {
    const handler = browserProxyFactory.getInstance().handler;
    this.contentBlocker_ = (await handler.getContentBlocker()).state;
    const [{profiles}, {value}] =
        await Promise.all([handler.listProfiles(), handler.getSidebarState()]);
    const organize = await handler.getOrganizeSettings();
    this.hasKey_ = organize.hasKey;
    this.model_ = organize.model;
    this.assistantEnabled_ = organize.assistantEnabled;
    this.tidyEnabled_ = organize.tidyEnabled;
    this.sidebarIconsOnly_ = (await handler.getSidebarIconsOnly()).iconsOnly;
    this.sidebarExpandOnHover_ =
        (await handler.getSidebarExpandOnHover()).expand;
    this.themedTitlebar_ = (await handler.getThemedTitlebar()).themed;
    await this.loadBrowserAutomation_();
    const media = await handler.getMediaSettings();
    this.sidebarMediaControls_ = media.sidebarControls;
    this.autoPip_ = media.autoPip;
    this.autoPipPrivate_ = media.autoPipPrivate;
    this.groupOpenedLinks_ = (await handler.getGroupOpenedLinks()).grouped;
    this.reopenMiniWindows_ = (await handler.getReopenMiniWindows()).reopen;
    this.trailDepth_ = (await handler.getTrailDepth()).depth;
    const sleep = await handler.getTabSleep();
    this.sleepMinutes_ = sleep.minutes;
    this.sleepSites_ = sleep.exceptions;
    this.archiveHours_ = sleep.archiveHours;
    this.memoryLimitGb_ = sleep.memoryLimitGb;
    const versions = await handler.getVersions();
    this.railVersion_ = versions.rail;
    this.chromiumVersion_ = versions.chromium;
    const update = await handler.getUpdateStatus();
    this.setUpdateStatus_(update.status, update.version);
    this.sendCrashReports_ = (await handler.getSendCrashReports()).enabled;
    this.pushEnabled_ = (await handler.getPushEnabled()).enabled;
    this.pushBackgroundEnabled_ =
        (await handler.getPushBackgroundEnabled()).enabled;
    const spaces = storedSpaces(value);
    this.spaces_ = spaces.map(
        ({id, name, profile}) => ({id, name, profile: profile ?? ''}));
    this.routes_ = (await handler.getSiteRoutes()).routes;
    const names = spaceNamesByProfile(spaces);
    this.profiles_ = [
      {id: '', name: DEFAULT_PROFILE_NAME, spaces: names.get('') ?? []},
      ...profiles.map((profile: SettingsProfile) => ({
                        id: profile.id,
                        name: profile.name,
                        spaces: names.get(profile.id) ?? [],
                      })),
    ];
  }

  protected onApiKeyKeydown_(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      this.onSaveKeyClick_();
    }
  }

  protected onSaveKeyClick_() {
    const input = this.shadowRoot.querySelector<HTMLInputElement>('#apikey');
    const key = input?.value.trim();
    if (!input || !key) {
      return;
    }
    browserProxyFactory.getInstance().handler.setOpenRouterKey(key);
    input.value = '';
    this.hasKey_ = true;
    this.editingKey_ = false;
  }

  protected onReplaceKeyClick_() {
    this.editingKey_ = true;
    this.updateComplete.then(
        () => this.shadowRoot.querySelector<HTMLInputElement>('#apikey')
                  ?.focus());
  }

  protected onCancelKeyClick_() {
    this.editingKey_ = false;
  }

  protected isListedModel_(): boolean {
    return !this.customModel_ &&
        this.models_.some(model => model.id === this.model_);
  }

  protected customModelValue_(): string {
    return this.models_.some(model => model.id === this.model_) ? '' :
                                                                  this.model_;
  }

  protected onModelChoiceChange_(e: Event) {
    const choice = (e.target as HTMLSelectElement).value;
    this.customModel_ = choice === 'custom';
    if (this.customModel_) {
      this.updateComplete.then(
          () => this.shadowRoot.querySelector<HTMLInputElement>('#model')
                    ?.focus());
      return;
    }
    this.setModel_(choice);
  }

  protected onModelChange_(e: Event) {
    this.setModel_((e.target as HTMLInputElement).value.trim());
  }

  private setModel_(model: string) {
    if (!model) {
      return;
    }
    browserProxyFactory.getInstance().handler.setOrganizeModel(model);
    this.model_ = model;
  }

  protected onSidebarCollapseChange_(e: Event) {
    const iconsOnly = (e.target as HTMLSelectElement).value === 'icons';
    browserProxyFactory.getInstance().handler.setSidebarIconsOnly(iconsOnly);
    this.sidebarIconsOnly_ = iconsOnly;
  }

  protected onSidebarExpandOnHoverChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setSidebarExpandOnHover(
        e.detail);
    this.sidebarExpandOnHover_ = e.detail;
  }

  protected onThemedTitlebarChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setThemedTitlebar(e.detail);
    this.themedTitlebar_ = e.detail;
  }

  private async loadBrowserAutomation_() {
    const {enabled, allowed, launchedWithDebugging, address,
           approveAutomatically} =
        await browserProxyFactory.getInstance().handler.getBrowserAutomation();
    this.browserAutomationEnabled_ = enabled;
    this.browserAutomationAllowed_ = allowed;
    this.browserAutomationLaunch_ = launchedWithDebugging;
    this.browserAutomationAddress_ = address;
    this.browserAutomationAutoApprove_ = approveAutomatically;
  }

  protected onBrowserAutomationChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setBrowserAutomation(e.detail);
    this.browserAutomationEnabled_ = e.detail;
    this.browserAutomationAddress_ = '';
    window.setTimeout(() => this.loadBrowserAutomation_(), 500);
  }

  protected onBrowserAutomationAutoApproveChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setApproveAutomationConnections(
        e.detail);
    this.browserAutomationAutoApprove_ = e.detail;
  }

  protected onSidebarMediaControlsChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setSidebarMediaControls(e.detail);
    this.sidebarMediaControls_ = e.detail;
  }

  protected onAutoPipChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setAutoPip(e.detail);
    this.autoPip_ = e.detail;
  }

  protected onAutoPipPrivateChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setAutoPipPrivate(e.detail);
    this.autoPipPrivate_ = e.detail;
  }

  protected onGroupOpenedLinksChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setGroupOpenedLinks(e.detail);
    this.groupOpenedLinks_ = e.detail;
  }

  protected onAssistantEnabledChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setAssistantEnabled(e.detail);
    this.assistantEnabled_ = e.detail;
  }

  protected onTidyEnabledChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setTidyEnabled(e.detail);
    this.tidyEnabled_ = e.detail;
  }

  protected onReopenMiniWindowsChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setReopenMiniWindows(e.detail);
    this.reopenMiniWindows_ = e.detail;
  }

  protected onTrailDepthChange_(e: Event) {
    const depth = Number((e.target as HTMLSelectElement).value);
    browserProxyFactory.getInstance().handler.setTrailDepth(depth);
    this.trailDepth_ = depth;
  }

  protected onSleepMinutesChange_(e: Event) {
    const minutes = Number((e.target as HTMLSelectElement).value);
    browserProxyFactory.getInstance().handler.setTabSleepMinutes(minutes);
    this.sleepMinutes_ = minutes;
  }

  protected onMemoryLimitChange_(e: Event) {
    const gigabytes = Number((e.target as HTMLSelectElement).value);
    browserProxyFactory.getInstance().handler.setMemoryLimit(gigabytes);
    this.memoryLimitGb_ = gigabytes;
  }

  protected profileArchiveHours_(): number {
    return archiveHoursFor(this.archiveHours_, this.openRow_?.id ?? '');
  }

  protected archiveHint_(): string {
    const id = this.openRow_?.id ?? '';
    return id && archiveSource(this.archiveHours_, id) === '' ?
        `Follows the ${DEFAULT_PROFILE_NAME} Profile until you pick a time` :
        'Archived tabs leave the sidebar and wait in the Library';
  }

  protected onArchiveHoursChange_(e: Event) {
    const row = this.openRow_;
    if (!row) {
      return;
    }
    const hours = Number((e.target as HTMLSelectElement).value);
    browserProxyFactory.getInstance().handler.setTabArchiveHours(row.id, hours);
    this.archiveHours_ = {...this.archiveHours_, [row.id]: hours};
  }

  protected onSleepSiteKeydown_(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      this.onAddSleepSiteClick_();
    }
  }

  protected onAddSleepSiteClick_() {
    const input = this.shadowRoot.querySelector<HTMLInputElement>('#sleepsite');
    if (!input) {
      return;
    }
    const site = normalizeSleepSite(input.value);
    input.value = '';
    if (!site || this.sleepSites_.includes(site)) {
      return;
    }
    this.setSleepSites_([...this.sleepSites_, site]);
  }

  protected onRemoveSleepSiteClick_(e: Event) {
    const site = (e.currentTarget as HTMLElement).dataset['site'];
    this.setSleepSites_(this.sleepSites_.filter(entry => entry !== site));
  }

  private setSleepSites_(sites: string[]) {
    browserProxyFactory.getInstance().handler.setTabSleepExceptions(sites);
    this.sleepSites_ = sites;
  }

  protected visibleSections_() {
    return this.allSections_.filter(
        section => section.id !== 'blocker' || this.contentBlocker_);
  }

  protected onContentBlockerChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setContentBlockerEnabled(
        e.detail);
  }

  protected onFilterListChange_(e: CustomEvent<boolean>) {
    const id = (e.currentTarget as HTMLElement).dataset['list']!;
    browserProxyFactory.getInstance().handler.setFilterListEnabled(
        id, e.detail);
  }

  protected generalLists_(): FilterList[] {
    return this.contentBlocker_?.lists.filter(list => !list.regional) ?? [];
  }

  protected regionalLists_(enabled: boolean): FilterList[] {
    return this.contentBlocker_?.lists.filter(
               list => list.regional && list.enabled === enabled) ??
        [];
  }

  protected onRegionalListChange_(e: Event) {
    const select = e.target as HTMLSelectElement;
    const id = select.value;
    select.value = '';
    if (id) {
      browserProxyFactory.getInstance().handler.setFilterListEnabled(id, true);
    }
  }

  protected onRemoveRegionalListClick_(e: Event) {
    const id = (e.currentTarget as HTMLElement).dataset['list']!;
    browserProxyFactory.getInstance().handler.setFilterListEnabled(id, false);
  }

  protected onUpdateFilterListsClick_() {
    browserProxyFactory.getInstance().handler.updateFilterLists();
  }

  protected filterListsMessage_(state: ContentBlockerState): string {
    if (state.updating) {
      return 'Downloading the latest lists...';
    }
    if (state.updateFailed) {
      return 'Couldn\'t update every list. Check your connection and ' +
          'try again.';
    }
    if (state.lastUpdatedMs === null) {
      return state.lists.some(list => list.enabled) ?
          'The lists have not been downloaded yet.' :
          'Turn on a list to block ads or trackers.';
    }
    const date = new Date(state.lastUpdatedMs).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    return `Updated ${date}. Rail updates them every few days.`;
  }

  protected onAllowedSiteKeydown_(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      this.onAddAllowedSiteClick_();
    }
  }

  protected onAddAllowedSiteClick_() {
    const input =
        this.shadowRoot.querySelector<HTMLInputElement>('#allowedsite');
    const sites = this.contentBlocker_?.allowedSites;
    if (!input || !sites) {
      return;
    }
    const site = normalizeSleepSite(input.value);
    input.value = '';
    if (site && !sites.includes(site)) {
      this.setAllowedSites_([...sites, site]);
    }
  }

  protected onRemoveAllowedSiteClick_(e: Event) {
    const site = (e.currentTarget as HTMLElement).dataset['site'];
    this.setAllowedSites_((this.contentBlocker_?.allowedSites ?? [])
                              .filter(entry => entry !== site));
  }

  private setAllowedSites_(sites: string[]) {
    browserProxyFactory.getInstance().handler.setContentBlockerAllowedSites(
        sites);
  }

  protected onRouteSiteKeydown_(e: KeyboardEvent) {
    this.routeInvalid_ = false;
    if (e.key === 'Enter') {
      this.onAddRouteClick_();
    }
  }

  protected async onAddRouteClick_() {
    const input = this.shadowRoot.querySelector<HTMLInputElement>('#routesite');
    const space =
        this.shadowRoot.querySelector<HTMLSelectElement>('#routespace');
    if (!input || !space || !input.value.trim()) {
      return;
    }
    const {routes} =
        await browserProxyFactory.getInstance().handler.addSiteRoute(
            input.value, space.value);
    this.routeInvalid_ = routes === null;
    if (routes) {
      this.routes_ = routes;
      input.value = '';
    }
  }

  protected onRouteSpaceChange_(e: Event) {
    const target = e.target as HTMLSelectElement;
    this.updateRoute_(target, {spaceId: target.value});
  }

  protected onRouteEnabledChange_(e: CustomEvent<boolean>) {
    this.updateRoute_(e.target as HTMLElement, {enabled: e.detail});
  }

  protected onRemoveRouteClick_(e: Event) {
    const index = this.routeIndex_(e.currentTarget as HTMLElement);
    this.setRoutes_(this.routes_.filter((_, at) => at !== index));
  }

  protected routeLabel_(route: SiteRoute): string {
    return routeSite(route);
  }

  protected onEditRouteClick_(e: Event) {
    this.editingRoute_ = this.routeIndex_(e.currentTarget as HTMLElement);
    this.routeEditInvalid_ = false;
    this.updateComplete.then(() => {
      this.shadowRoot.querySelector<HTMLInputElement>('#routeedit')?.select();
    });
  }

  protected onRouteEditKeydown_(e: KeyboardEvent) {
    this.routeEditInvalid_ = false;
    if (e.key === 'Escape') {
      e.stopPropagation();
      this.editingRoute_ = -1;
      return;
    }
    if (e.key === 'Enter') {
      this.commitRouteEdit_(e.target as HTMLInputElement);
    }
  }

  protected onRouteEditBlur_(e: Event) {
    if (this.routeEditInvalid_) {
      this.editingRoute_ = -1;
      this.routeEditInvalid_ = false;
      return;
    }
    this.commitRouteEdit_(e.target as HTMLInputElement);
  }

  private async commitRouteEdit_(input: HTMLInputElement) {
    const index = this.editingRoute_;
    const route = this.routes_[index];
    if (!route || this.routeEditInvalid_) {
      return;
    }
    const site = input.value.trim();
    if (!site || site === routeSite(route)) {
      this.editingRoute_ = -1;
      return;
    }
    const {routes} =
        await browserProxyFactory.getInstance().handler.editSiteRoute(
            index, site);
    if (!routes) {
      this.routeEditInvalid_ = true;
      return;
    }
    this.routes_ = routes;
    this.editingRoute_ = -1;
  }

  protected routeFavicon_(route: SiteRoute): string {
    return this.siteFavicon_(route.domain, this.spaceProfile_(route.spaceId));
  }

  protected siteFavicon_(site: string, profile = ''): string {
    return this.favicons_[`${profile}/${site}`] ??
        pageFavicon(`https://${site}`);
  }

  private spaceProfile_(spaceId: string): string {
    return this.spaces_.find(space => space.id === spaceId)?.profile ?? '';
  }

  private loadFavicons_() {
    const wanted = [
      ...this.routes_.map(
          route => ({site: route.domain,
                     profile: this.spaceProfile_(route.spaceId)})),
      ...this.sleepSites_.map(site => ({site, profile: ''})),
      ...(this.contentBlocker_?.allowedSites ?? [])
          .map(site => ({site, profile: ''})),
    ];
    const handler = browserProxyFactory.getInstance().handler;
    for (const {site, profile} of wanted) {
      const key = `${profile}/${site}`;
      if (this.requestedFavicons_.has(key)) {
        continue;
      }
      this.requestedFavicons_.add(key);
      handler.getSiteFavicon(site, profile).then(({dataUrl}) => {
        if (dataUrl) {
          this.favicons_ = {...this.favicons_, [key]: dataUrl};
        }
      });
    }
  }

  private routeIndex_(element: HTMLElement): number {
    return Number(element.dataset['index'] ?? '-1');
  }

  private updateRoute_(element: HTMLElement, change: Partial<SiteRoute>) {
    const index = this.routeIndex_(element);
    this.setRoutes_(this.routes_.map(
        (route, at) =>
            at === index ? {...route, ...change, fromAi: false} : route));
  }

  protected hasAiRoutes_(): boolean {
    return this.routes_.some(route => route.fromAi);
  }

  protected planHint_(): string {
    if (this.planNote_) {
      return this.planNote_;
    }
    return this.hasKey_ ?
        'Based on the sites you visit in each Space' :
        'Store an OpenRouter key in Assistant to use this';
  }

  protected async onPlanRoutesClick_() {
    if (this.planning_ || !this.hasKey_ || !this.assistantEnabled_) {
      return;
    }
    this.planning_ = true;
    this.planNote_ = '';
    this.planNote_ = await this.planRoutes_();
    this.planning_ = false;
  }

  private async planRoutes_(): Promise<string> {
    const handler = browserProxyFactory.getInstance().handler;
    const [{value}, {visits}] = await Promise.all(
        [handler.getSidebarState(), handler.getSpaceVisits()]);
    const spaces = storedSpaces(value);
    const plan: PlanSpace[] =
        spaces.map(space => ({
                     id: space.id,
                     name: space.name,
                     profile: this.profileName_(space.profile ?? ''),
                     visits: visits[space.id] ?? {},
                     tabUrls: storedTabUrls(space),
                   }));
    const {response} = await handler.planSiteRoutes(
        buildRoutePrompt(plan, this.routes_.filter(route => !route.fromAi)));
    if (!response) {
      return 'Couldn\'t reach OpenRouter. Check the key and try again.';
    }
    const planned =
        parseRoutePlan(response, new Set(spaces.map(space => space.id)));
    const {routes} = planned.length ?
        await handler.applyPlannedRoutes(planned) :
        {routes: null};
    if (!routes) {
      return 'No routes came back. Try again, or pick another model in Assistant.';
    }
    this.routes_ = routes;
    const count = routes.filter(route => route.fromAi).length;
    return `Assistant set up ${count} ${count === 1 ? 'route' : 'routes'}`;
  }

  private profileName_(id: string): string {
    return this.profiles_.find(row => row.id === id)?.name ??
        DEFAULT_PROFILE_NAME;
  }

  private setRoutes_(routes: SiteRoute[]) {
    browserProxyFactory.getInstance().handler.setSiteRoutes(routes);
    this.routes_ = routes;
  }

  protected onSectionClick_(e: Event) {
    this.section_ = (e.currentTarget as HTMLElement).dataset['section']!;
    this.onBackClick_();
  }

  private setUpdateStatus_(status: UpdateStatus, version: string|null) {
    this.updateStatus_ = status;
    this.readyVersion_ = version ?? '';
  }

  protected updateMessage_(): string {
    switch (this.updateStatus_) {
      case UpdateStatus.kChecking:
        return 'Checking for updates...';
      case UpdateStatus.kDownloading:
        return 'A new version is downloading. You can keep browsing.';
      case UpdateStatus.kUpToDate:
        return 'Rail is up to date.';
      case UpdateStatus.kReady:
        if (isMac) {
          return `Rail ${this.readyVersion_} is the latest release.`;
        }
        return `Rail ${this.readyVersion_} is ready. ` +
            'Restart Rail to finish updating.';
      case UpdateStatus.kFailed:
        return 'Couldn\'t check for updates. Check your connection and ' +
            'try again.';
      case UpdateStatus.kUnavailable:
        return 'This copy of Rail doesn\'t update automatically.';
      default:
        return 'Rail checks for updates automatically.';
    }
  }

  protected updateButtonLabel_(): string {
    switch (this.updateStatus_) {
      case UpdateStatus.kChecking:
        return 'Checking...';
      case UpdateStatus.kDownloading:
        return 'Downloading...';
      case UpdateStatus.kReady:
        return isMac ? 'View Release' : 'Restart to Update';
      case UpdateStatus.kFailed:
        return 'Try Again';
      default:
        return 'Check for Updates';
    }
  }

  protected isUpdateBusy_(): boolean {
    return this.updateStatus_ === UpdateStatus.kChecking ||
        this.updateStatus_ === UpdateStatus.kDownloading;
  }

  protected isUpdateReady_(): boolean {
    return this.updateStatus_ === UpdateStatus.kReady;
  }

  protected isUpdateAvailable_(): boolean {
    return this.updateStatus_ !== UpdateStatus.kUnavailable;
  }

  protected onUpdateClick_() {
    const handler = browserProxyFactory.getInstance().handler;
    if (this.isUpdateReady_()) {
      if (isMac) {
        handler.openUrl(
            `https://github.com/Frenvius/rail-browser/releases/tag/v${this.readyVersion_}`);
        return;
      }
      handler.applyUpdate();
      return;
    }
    handler.checkForUpdates();
  }

  protected onSendCrashReportsChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setSendCrashReports(e.detail);
    this.sendCrashReports_ = e.detail;
  }

  protected onPushEnabledChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setPushEnabled(e.detail);
    this.pushEnabled_ = e.detail;
  }

  protected onPushBackgroundEnabledChange_(e: CustomEvent<boolean>) {
    browserProxyFactory.getInstance().handler.setPushBackgroundEnabled(e.detail);
    this.pushBackgroundEnabled_ = e.detail;
  }

  protected onLinkClick_(e: Event) {
    e.preventDefault();
    browserProxyFactory.getInstance().handler.openUrl(
        (e.currentTarget as HTMLAnchorElement).href);
  }

  protected onClearKeyClick_() {
    browserProxyFactory.getInstance().handler.setOpenRouterKey('');
    this.hasKey_ = false;
    this.editingKey_ = false;
  }

  private onKeydown_(e: KeyboardEvent) {
    if (e.key !== 'Escape') {
      return;
    }
    e.preventDefault();
    if (this.editingKey_) {
      this.editingKey_ = false;
      return;
    }
    if (this.renaming_) {
      this.renaming_ = false;
      return;
    }
    if (this.confirmingDelete_) {
      this.confirmingDelete_ = false;
      return;
    }
    if (this.openRow_) {
      this.onBackClick_();
      return;
    }
    this.onCloseClick_();
  }

  protected async onRowClick_(e: Event) {
    const index =
        Number((e.currentTarget as HTMLElement).dataset['index'] ?? '-1');
    const row = this.profiles_[index];
    if (!row) {
      return;
    }
    this.openRow_ = row;
    this.detail_ = null;
    this.renaming_ = false;
    this.confirmingDelete_ = false;
    const {detail} =
        await browserProxyFactory.getInstance().handler.getProfileDetail(row.id);
    if (this.openRow_ === row) {
      this.detail_ = detail;
    }
  }

  protected onBackClick_() {
    this.openRow_ = null;
    this.detail_ = null;
    this.renaming_ = false;
    this.confirmingDelete_ = false;
  }

  protected canDelete_(): boolean {
    const row = this.openRow_;
    return row !== null && row.id !== '' && row.spaces.length === 0;
  }

  protected deleteLabel_(): string {
    const name = this.openRow_ ? this.openRow_.name : '';
    return this.confirmingDelete_ ? `Click again to delete "${name}"` :
                                    `Delete "${name}" Profile`;
  }

  protected deleteHint_(): string {
    if (!this.openRow_) {
      return '';
    }
    if (this.openRow_.id === '') {
      return 'The default Profile cannot be deleted.';
    }
    return this.openRow_.spaces.length ?
        'Profiles used by Spaces cannot be deleted.' :
        'Deleting a Profile erases its history, logins, cookies, and extensions.';
  }

  protected onDeleteClick_() {
    const row = this.openRow_;
    if (!row || !this.canDelete_()) {
      return;
    }
    if (!this.confirmingDelete_) {
      this.confirmingDelete_ = true;
      return;
    }
    browserProxyFactory.getInstance().handler.deleteProfile(row.id);
    this.profiles_ = this.profiles_.filter(entry => entry.id !== row.id);
    this.onBackClick_();
  }

  protected onRenameClick_() {
    this.renaming_ = true;
    this.updateComplete.then(() => {
      const input = this.shadowRoot.querySelector<HTMLInputElement>('#rename');
      input?.select();
    });
  }

  protected onRenameKeydown_(e: KeyboardEvent) {
    if (e.key !== 'Enter') {
      return;
    }
    this.commitRename_((e.target as HTMLInputElement).value.trim());
  }

  protected onRenameBlur_(e: Event) {
    this.commitRename_((e.target as HTMLInputElement).value.trim());
  }

  private commitRename_(name: string) {
    const row = this.openRow_;
    this.renaming_ = false;
    if (!row || !name || name === row.name) {
      return;
    }
    browserProxyFactory.getInstance().handler.renameProfile(row.id, name);
    this.openRow_ = {...row, name};
    this.load_();
  }

  protected isCurrentEngine_(id: string): boolean {
    return this.detail_ !== null && this.detail_.searchEngineId === id;
  }

  protected onSearchEngineChange_(e: Event) {
    const row = this.openRow_;
    if (!row) {
      return;
    }
    browserProxyFactory.getInstance().handler.setSearchEngine(
        row.id, (e.target as HTMLSelectElement).value);
  }

  protected onSuggestionsChange_(e: CustomEvent<boolean>) {
    const row = this.openRow_;
    if (!row) {
      return;
    }
    browserProxyFactory.getInstance().handler.setSearchSuggestions(
        row.id, e.detail);
    if (this.detail_) {
      this.detail_ = {...this.detail_, searchSuggestions: e.detail};
    }
  }

  protected onAdvancedSearchClick_() {
    if (this.openRow_) {
      browserProxyFactory.getInstance().handler.openSearchSettings(
          this.openRow_.id);
    }
  }

  protected onCloseClick_() {
    browserProxyFactory.getInstance().handler.close();
  }

  protected async onNewProfileClick_() {
    if (this.creating_) {
      return;
    }
    this.creating_ = true;
    const name = `Profile ${this.profiles_.length + 1}`;
    await browserProxyFactory.getInstance().handler.createProfile(name);
    this.creating_ = false;
    this.load_();
  }

  protected spacesLabel_(row: ProfileRow): string {
    if (!row.spaces.length) {
      return 'Not used by any Space';
    }
    if (row.spaces.length === 1) {
      return `This Profile is used by your ${row.spaces[0]} Space`;
    }
    const head = row.spaces.slice(0, 2).join(', ');
    const rest = row.spaces.length - 2;
    return rest > 0 ?
        `This Profile is used by your ${head}, and ${rest} more Spaces` :
        `This Profile is used by your ${head} Spaces`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'rail-settings': RailSettingsElement;
  }
}

customElements.define(RailSettingsElement.is, RailSettingsElement);
