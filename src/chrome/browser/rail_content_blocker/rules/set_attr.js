function setAttr(selector, name, text = '') {
  const [, source] = /^\[(.+)\]$/.exec(text) ?? [];
  if (/^on/i.test(name) ||
      (!source && text !== '' && !isHarmlessValue(text))) {
    return;
  }
  watchElements(selector, element => {
    const value = source ? element.getAttribute(source) : text;
    if (value === null || element.getAttribute(name) === value ||
        /^\s*(javascript|data|vbscript):/i.test(value)) {
      return;
    }
    element.setAttribute(name, value);
  });
}
