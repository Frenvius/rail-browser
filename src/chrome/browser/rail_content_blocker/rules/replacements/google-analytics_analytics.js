(() => {
  const name = window.GoogleAnalyticsObject || 'ga';
  const tracker = {
    get() {},
    send(...args) {
      runCallback(args);
    },
    set() {},
    requireSync() {},
  };
  const runCallback = args => {
    const options = args.findLast(item => item && typeof item === 'object');
    if (typeof options?.hitCallback === 'function') {
      setTimeout(options.hitCallback, 0);
    }
  };
  const track = (...args) => {
    if (typeof args[0] === 'function') {
      args[0](tracker);
    } else {
      runCallback(args);
    }
  };
  const queued = window[name]?.q ?? [];
  window[name] = Object.assign(track, {
    create: () => tracker,
    getAll: () => [tracker],
    getByName: () => tracker,
    loaded: true,
    q: [],
    remove() {},
  });
  queued.forEach(args => track(...args));
})();
