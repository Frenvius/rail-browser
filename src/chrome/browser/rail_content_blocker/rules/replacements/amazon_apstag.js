(() => {
  const queued = window.apstag?._Q ?? [];
  const actions = {
    f: args => window.apstag.fetchBids(...args),
    i: args => window.apstag.init(...args),
  };
  window.apstag = {
    _Q: {
      push: ([name, args]) => actions[name]?.(args),
    },
    debug() {},
    fetchBids(config, callback) {
      if (typeof callback === 'function') {
        setTimeout(callback, 0, []);
      }
      return Promise.resolve([]);
    },
    init(config, callback) {
      callback?.();
    },
    renderImp() {},
    rpa() {},
    setDisplayBids() {},
    targetingKeys: () => [],
    upa() {},
  };
  queued.forEach(([name, args]) => actions[name]?.(args));
})();
