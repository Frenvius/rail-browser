function removeCookie(needle) {
  const matches = toMatcher(needle);
  const remove = () => {
    const labels = location.hostname.split('.');
    const domains = labels.map((_, index) => labels.slice(index).join('.'));
    for (const cookie of document.cookie.split('; ')) {
      const name = cookie.split('=', 1)[0];
      if (!name || !matches(name)) {
        continue;
      }
      const expired = `${name}=; max-age=0`;
      for (const path of ['', '; path=/']) {
        document.cookie = expired + path;
        domains.forEach(domain => {
          document.cookie = `${expired}${path}; domain=${domain}`;
        });
      }
    }
  };
  remove();
  whenReady(remove);
  whenLoaded(remove);
  window.addEventListener('beforeunload', remove);
}
