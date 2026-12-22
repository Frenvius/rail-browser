(() => {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),
                        byte => byte.toString(16).padStart(2, '0')).join('');
  const finish = args => {
    const callback = args.find(item => typeof item === 'function');
    if (callback) {
      setTimeout(callback, 0, id, []);
    }
  };
  window.Fingerprint2 = class {
    static get(...args) {
      finish(args);
    }
    static getPromise() {
      return Promise.resolve([]);
    }
    static x64hash128() {
      return id;
    }
    get(...args) {
      finish(args);
    }
  };
})();
