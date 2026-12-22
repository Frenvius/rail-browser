function setCookieReload(name, value, path, domain) {
  if (writeCookie(name, value, path, domain)) {
    location.reload();
  }
}
