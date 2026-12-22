function preventAddEventListener(type, needle, option, selector) {
  if (!type && !needle) {
    return;
  }
  const matchesType = !type || type.startsWith('/') ? toMatcher(type) :
                                                      name => name === type;
  const matchesSource = toMatcher(needle);
  const matchesTarget = target => {
    if (option !== 'elements' || !selector) {
      return true;
    }
    const named = {window, document}[selector];
    return named ? target === named :
                   target instanceof Element && target.matches(selector);
  };
  wrapMethod(EventTarget.prototype, 'addEventListener', (target, self, args) => {
    const [name, listener] = args;
    const callback =
        typeof listener === 'function' ? listener : listener?.handleEvent;
    if (matchesType(String(name)) && matchesSource(sourceOf(callback)) &&
        matchesTarget(self ?? window)) {
      return undefined;
    }
    return Reflect.apply(target, self, args);
  });
}
