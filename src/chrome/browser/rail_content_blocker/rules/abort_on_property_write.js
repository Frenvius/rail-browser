function abortOnPropertyWrite(path) {
  const abort = createAbort();
  whenOwnerExists(path, (owner, key) => {
    const value = owner[key];
    Object.defineProperty(owner, key, {get: () => value, set: abort});
  });
}
