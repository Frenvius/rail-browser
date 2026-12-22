function setConstant(path, text, stackNeedle, wrapper) {
  const constant = toConstant(text);
  if (!constant) {
    return;
  }
  const {value} = constant;
  const wrappers = {
    asFunction: () => () => value,
    asCallback: () => () => () => value,
    asResolved: () => Promise.resolve(value),
    asRejected: () => Promise.reject(value),
  };
  const replacement = wrappers[wrapper]?.() ?? value;
  const matchesStack = createStackMatcher(stackNeedle);

  whenOwnerExists(path, (owner, key) => {
    let pageValue = owner[key];
    let released = false;
    const read = () =>
        released || !matchesStack() ? pageValue : replacement;
    const write = next => {
      pageValue = next;
      released ||= next !== null && next !== undefined &&
          replacement !== null && replacement !== undefined &&
          typeof next !== typeof replacement;
    };
    const install = () => {
      const current = Object.getOwnPropertyDescriptor(owner, key);
      if (!current || current.configurable) {
        Object.defineProperty(
            owner, key,
            {configurable: true, enumerable: true, get: read, set: write});
      } else if (current.writable && !released) {
        owner[key] = replacement;
      }
    };
    write(pageValue);
    install();

    const reinstall = new MutationObserver(() => {
      const current = Object.getOwnPropertyDescriptor(owner, key);
      if (current && 'value' in current && current.value !== replacement) {
        write(current.value);
        install();
      }
    });
    reinstall.observe(document, {childList: true, subtree: true});
    whenLoaded(() => reinstall.disconnect());
  });
}
