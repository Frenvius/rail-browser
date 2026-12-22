function preventInnerHtml(selector, needle) {
  const {get, set} =
      Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  const matches = toMatcher(needle);
  Object.defineProperty(Element.prototype, 'innerHTML', {
    configurable: true,
    enumerable: true,
    get,
    set(html) {
      if ((selector && !this.matches(selector)) || !matches(String(html))) {
        set.call(this, html);
      }
    },
  });
}
