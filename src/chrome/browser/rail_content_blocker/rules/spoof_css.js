function spoofCss(selector, ...declarations) {
  const values = new Map();
  for (let index = 0; index + 1 < declarations.length; index += 2) {
    const name = declarations[index];
    values.set(name, declarations[index + 1]);
    values.set(
        name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()),
        declarations[index + 1]);
  }
  wrapMethod(window, 'getComputedStyle', (target, self, args) => {
    const style = Reflect.apply(target, self, args);
    if (!args[0].matches(selector)) {
      return style;
    }
    return new Proxy(style, {
      get: (object, key) => {
        if (key === 'getPropertyValue') {
          return name => values.get(name) ?? object.getPropertyValue(name);
        }
        const value = values.get(key) ?? Reflect.get(object, key, object);
        return typeof value === 'function' ? value.bind(object) : value;
      },
    });
  });
}
