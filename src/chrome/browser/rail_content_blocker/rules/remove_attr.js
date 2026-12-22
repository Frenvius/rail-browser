function removeAttr(names, selector, timing) {
  const attributes = names.split(/\s*\|\s*/);
  watchElements(
      selector || attributes.map(name => `[${CSS.escape(name)}]`).join(),
      element => attributes.forEach(name => {
        if (element.hasAttribute(name)) {
          element.removeAttribute(name);
        }
      }),
      timing);
}
