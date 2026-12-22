function preventSetTimeout(needle, delay) {
  preventCallbacks('setTimeout', needle, delay);
}
