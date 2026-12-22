(() => {
  if (window.google?.ima?.VERSION) {
    return;
  }

  const namesToValues = names =>
      Object.fromEntries(names.split(' ').map(name => [name, name]));

  class EventTargetLike {
    #listeners = new Map();
    addEventListener(types, listener, capture, scope) {
      for (const type of [types].flat()) {
        this.#listeners.set(
            type,
            [...(this.#listeners.get(type) ?? []), {listener, scope}]);
      }
    }
    removeEventListener(types, listener) {
      for (const type of [types].flat()) {
        this.#listeners.set(
            type,
            (this.#listeners.get(type) ?? [])
                .filter(item => item.listener !== listener));
      }
    }
    emit(event) {
      for (const {listener, scope} of this.#listeners.get(event.type) ?? []) {
        try {
          listener.call(scope ?? this, event);
        } catch (error) {
          reportError(error);
        }
      }
    }
  }

  const withDefaults = answers => new Proxy(answers, {
    get: (target, key) => {
      if (Reflect.has(target, key) || typeof key === 'symbol' ||
          key === 'then') {
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return () => {};
    },
    set: (target, key, value) => Reflect.set(target, key, value),
  });

  class AdEvent {
    static Type = namesToValues(
        'AD_BREAK_READY AD_BUFFERING AD_CAN_PLAY AD_METADATA AD_PROGRESS ' +
        'ALL_ADS_COMPLETED CLICK COMPLETE CONTENT_PAUSE_REQUESTED ' +
        'CONTENT_RESUME_REQUESTED DURATION_CHANGE EXPANDED_CHANGED ' +
        'FIRST_QUARTILE IMPRESSION INTERACTION LINEAR_CHANGED LOADED LOG ' +
        'MIDPOINT PAUSED RESUMED SKIPPABLE_STATE_CHANGED SKIPPED STARTED ' +
        'THIRD_QUARTILE USER_CLOSE VIDEO_CLICKED VIDEO_ICON_CLICKED ' +
        'VIEWABLE_IMPRESSION VOLUME_CHANGED VOLUME_MUTED');
    constructor(type) {
      this.type = type;
    }
    getAd() {
      return ad;
    }
    getAdData() {
      return {};
    }
  }

  const ad = withDefaults({
    getAdId: () => '',
    getAdPodInfo: () => withDefaults({
      getAdPosition: () => 1,
      getIsBumper: () => false,
      getMaxDuration: () => -1,
      getPodIndex: () => 0,
      getTimeOffset: () => 0,
      getTotalAds: () => 1,
    }),
    getCompanionAds: () => [],
    getDuration: () => 0,
    getHeight: () => 1,
    getMediaUrl: () => null,
    getMinSuggestedDuration: () => -2,
    getSkipTimeOffset: () => -1,
    getTraffickingParameters: () => ({}),
    getTraffickingParametersString: () => '',
    getUniversalAdIds: () => [],
    getWidth: () => 1,
    getWrapperAdIds: () => [],
    getWrapperAdSystems: () => [],
    getWrapperCreativeIds: () => [],
    isLinear: () => true,
    isSkippable: () => true,
  });

  class AdError extends Error {
    static ErrorCode = {
      ADS_REQUEST_NETWORK_ERROR: 1012,
      UNKNOWN_AD_RESPONSE: 1010,
      VAST_EMPTY_RESPONSE: 1009,
      VAST_NO_ADS_AFTER_WRAPPER: 303,
    };
    static Type = {AD_LOAD: 'adLoadError', AD_PLAY: 'adPlayError'};
    getErrorCode() {
      return AdError.ErrorCode.VAST_EMPTY_RESPONSE;
    }
    getInnerError() {
      return null;
    }
    getMessage() {
      return this.message;
    }
    getType() {
      return AdError.Type.AD_LOAD;
    }
    getVastErrorCode() {
      return AdError.ErrorCode.VAST_EMPTY_RESPONSE;
    }
  }

  class AdErrorEvent {
    static Type = {AD_ERROR: 'adError'};
    type = AdErrorEvent.Type.AD_ERROR;
    getError() {
      return new AdError('');
    }
    getUserRequestContext() {
      return {};
    }
  }

  class AdsManager extends EventTargetLike {
    #started = false;
    #volume = 1;
    collapse() {}
    configureAdsManager() {}
    destroy() {}
    discardAdBreak() {}
    expand() {}
    focus() {}
    getAdSkippableState() {
      return false;
    }
    getCuePoints() {
      return [];
    }
    getRemainingTime() {
      return 0;
    }
    getVolume() {
      return this.#volume;
    }
    init() {}
    isCustomClickTrackingUsed() {
      return false;
    }
    isCustomPlaybackUsed() {
      return false;
    }
    pause() {}
    resize() {}
    resume() {}
    setVolume(volume) {
      this.#volume = volume;
    }
    skip() {}
    start() {
      if (this.#started) {
        return;
      }
      this.#started = true;
      const {Type} = AdEvent;
      setTimeout(() => {
        for (const type of [Type.LOADED, Type.STARTED, Type.COMPLETE,
                            Type.CONTENT_RESUME_REQUESTED,
                            Type.ALL_ADS_COMPLETED]) {
          this.emit(new AdEvent(type));
        }
      });
    }
    stop() {}
    updateAdsRenderingSettings() {}
  }

  class AdsManagerLoadedEvent {
    static Type = {ADS_MANAGER_LOADED: 'adsManagerLoaded'};
    type = AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED;
    #context;
    constructor(context) {
      this.#context = context;
    }
    getAdsManager() {
      return new AdsManager();
    }
    getUserRequestContext() {
      return this.#context ?? {};
    }
  }

  const settings = withDefaults({
    getLocale: () => '',
    getPlayerType: () => '',
    getPlayerVersion: () => '',
    getPpid: () => null,
    getVpaidMode: () => 0,
    isCookiesEnabled: () => false,
  });

  class AdsLoader extends EventTargetLike {
    contentComplete() {}
    destroy() {}
    getSettings() {
      return settings;
    }
    getVersion() {
      return ima.VERSION;
    }
    requestAds(request, context) {
      setTimeout(() => this.emit(new AdsManagerLoadedEvent(context)));
    }
  }

  class AdDisplayContainer {
    #container;
    constructor(container) {
      this.#container = container;
      container?.append?.(document.createElement('div'));
    }
    destroy() {
      this.#container?.replaceChildren?.();
    }
    initialize() {}
  }

  class AdsRequest {
    setAdWillAutoPlay() {}
    setAdWillPlayMuted() {}
    setContinuousPlayback() {}
  }

  const ima = {
    AdDisplayContainer,
    AdError,
    AdErrorEvent,
    AdEvent,
    AdsLoader,
    AdsManager,
    AdsManagerLoadedEvent,
    AdsRenderingSettings: class {},
    AdsRequest,
    CompanionAdSelectionSettings: Object.assign(class {}, {
      CreativeType: {ALL: 'All', FLASH: 'Flash', IMAGE: 'Image'},
      ResourceType: {ALL: 'All', HTML: 'Html', IFRAME: 'IFrame',
                     STATIC: 'Static'},
      SizeCriteria: {IGNORE: 'IgnoreSize', SELECT_EXACT_MATCH: 'SelectExactMatch',
                     SELECT_NEAR_MATCH: 'SelectNearMatch'},
    }),
    ImaSdkSettings: Object.assign(
        class {
          constructor() {
            return settings;
          }
        },
        {
          CompanionBackfillMode: {ALWAYS: 'always',
                                  ON_MASTER_AD: 'on_master_ad'},
          VpaidMode: {DISABLED: 0, ENABLED: 1, INSECURE: 2},
        }),
    OmidAccessMode: {DOMAIN: 'domain', FULL: 'full', LIMITED: 'limited'},
    UiElements: {AD_ATTRIBUTION: 'adAttribution', COUNTDOWN: 'countdown'},
    VERSION: '3.700.0',
    ViewMode: {FULLSCREEN: 'fullscreen', NORMAL: 'normal'},
    settings,
  };
  window.google = window.google ?? {};
  window.google.ima = ima;
})();
