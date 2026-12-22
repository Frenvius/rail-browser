function preventWindowOpen(...args) {
  const isLegacy = args[0] === '0' || args[0] === '1';
  const [needle, seconds, decoyType] =
      isLegacy ? [`${args[0] === '0' ? '!' : ''}${args[1] ?? ''}`] : args;
  const matches = needle === '!' ? () => true : toMatcher(needle);

  const createClosedWindow = () => new Proxy(window, {
    get: (target, key) => {
      if (key === 'closed') {
        return false;
      }
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? () => {} : null;
    },
    set: () => true,
  });
  const createDecoy = url => {
    const decoy = document.createElement(decoyType === 'obj' ? 'object' : 'iframe');
    decoy[decoyType === 'obj' ? 'data' : 'src'] = url;
    decoy.style.cssText =
        'position:fixed;top:-1px;left:-1px;width:1px;height:1px;opacity:0';
    document.body.append(decoy);
    setTimeout(() => decoy.remove(), Math.min(Number(seconds), 60) * 1000);
    return decoy.contentWindow ?? createClosedWindow();
  };

  wrapMethod(window, 'open', (target, self, openArgs) => {
    if (!matches(openArgs.join(' '))) {
      return Reflect.apply(target, self, openArgs);
    }
    return decoyType && Number(seconds) > 0 ? createDecoy(openArgs[0]) :
                                              createClosedWindow();
  });
}
