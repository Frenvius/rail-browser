(() => {
  class Detector {
    check() {
      return false;
    }
    clearEvent() {}
    emitEvent() {
      return this;
    }
    on(detected, callback) {
      return detected ? this : this.onNotDetected(callback);
    }
    onDetected() {
      return this;
    }
    onNotDetected(callback) {
      callback?.();
      return this;
    }
    setOption() {
      return this;
    }
  }
  const constants = {
    FuckAdBlock: Detector,
    BlockAdBlock: Detector,
    SniffAdBlock: Detector,
    fuckAdBlock: new Detector(),
    blockAdBlock: new Detector(),
    sniffAdBlock: new Detector(),
  };
  for (const [name, value] of Object.entries(constants)) {
    Object.defineProperty(window, name, {get: () => value, set: () => {}});
  }
})();
