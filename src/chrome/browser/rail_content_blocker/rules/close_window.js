function closeWindow(needle) {
  if (toMatcher(needle)(location.pathname + location.search)) {
    window.close();
  }
}
