(() => {
  const listeners = new Map();
  const slots = [];
  const emit = (type, slot) => {
    for (const listener of listeners.get(type) ?? []) {
      setTimeout(listener, 0, {
        slot,
        isEmpty: true,
        serviceName: 'publisher_ads',
        size: null,
        advertiserId: null,
        campaignId: null,
        creativeId: null,
        lineItemId: null,
        slotContentChanged: false,
      });
    }
  };
  const chainable = answers => new Proxy(answers, {
    get: (target, key, self) => {
      if (key in target || typeof key === 'symbol' || key === 'then') {
        return target[key];
      }
      if (/^get.*(Keys|List|Slots|Targeting|Sizes)$/.test(key)) {
        return () => [];
      }
      return /^(get|is)/.test(key) ? () => null : () => self;
    },
  });
  const createSlot = (path, sizes, id) => {
    const slot = chainable({
      getAdUnitPath: () => path,
      getSlotElementId: () => id,
      getDomId: () => id,
      getSizes: () => [],
    });
    slots.push(slot);
    return slot;
  };
  const render = slot => ['slotRequested', 'slotResponseReceived',
                          'slotRenderEnded'].forEach(type => emit(type, slot));
  const service = chainable({
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      return service;
    },
    removeEventListener(type, listener) {
      const kept = (listeners.get(type) ?? []).filter(item => item !== listener);
      return listeners.set(type, kept).has(type);
    },
    getSlots: () => slots,
    isInitialLoadDisabled: () => false,
    refresh: requested => (requested ?? slots).forEach(render),
  });
  const queued = window.googletag?.cmd ?? [];
  const run = command => {
    try {
      command();
    } catch (error) {
      reportError(error);
    }
  };
  window.googletag = Object.assign(window.googletag ?? {}, {
    apiReady: true,
    pubadsReady: true,
    cmd: {
      push(...commands) {
        commands.forEach(run);
        return 1;
      },
    },
    companionAds: () => service,
    content: () => service,
    defineOutOfPageSlot: (path, id) => createSlot(path, [], id),
    defineSlot: createSlot,
    destroySlots: () => true,
    disablePublisherConsole() {},
    display(target) {
      const id = target?.id ?? target;
      const slot =
          slots.find(item => item === target || item.getSlotElementId() === id);
      if (slot) {
        render(slot);
      }
    },
    enableServices() {},
    enums: {
      OutOfPageFormat: {
        TOP_ANCHOR: 2,
        BOTTOM_ANCHOR: 3,
        REWARDED: 4,
        INTERSTITIAL: 5,
      },
    },
    getVersion: () => '',
    openConsole() {},
    pubads: () => service,
    setAdIframeTitle() {},
    setConfig() {},
    sizeMapping: () => chainable({build: () => []}),
  });
  queued.forEach(run);
})();
