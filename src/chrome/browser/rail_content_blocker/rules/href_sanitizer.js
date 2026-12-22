function hrefSanitizer(selector, source = 'text', transform = '') {
  const readSource = link => {
    if (source.startsWith('?')) {
      return new URL(link.href).searchParams.get(source.slice(1));
    }
    const [, attribute] = /^\[(.+)\]$/.exec(source) ?? [];
    return attribute ? link.getAttribute(attribute) : link.textContent.trim();
  };
  watchElements(selector, link => {
    try {
      const text = readSource(link);
      const {protocol, href} =
          new URL(transform.startsWith('base64') ? atob(text) : text);
      if (/^https?:$/.test(protocol) && href !== link.href) {
        link.setAttribute('href', href);
      }
    } catch {
    }
  });
}
