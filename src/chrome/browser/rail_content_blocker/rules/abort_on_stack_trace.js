function abortOnStackTrace(path, needle) {
  if (!needle) {
    return;
  }
  const matchesStack = createStackMatcher(needle);
  const abort = createAbort();
  const check = () => {
    if (matchesStack()) {
      abort();
    }
  };
  whenOwnerExists(path, (owner, key) => {
    interceptProperty(owner, key, {onRead: check, onWrite: check});
  });
}
