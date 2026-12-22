function abortOnPropertyRead(path) {
  const abort = createAbort();
  whenOwnerExists(path, (owner, key) => {
    Object.defineProperty(owner, key, {get: abort, set: () => {}});
  });
}
