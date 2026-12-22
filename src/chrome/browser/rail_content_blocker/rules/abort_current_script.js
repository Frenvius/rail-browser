function abortCurrentScript(path, needle, context) {
  const matchesText = toMatcher(needle);
  const matchesAddress = context ? toMatcher(context) : address => !address;
  const abort = createAbort();
  const check = () => {
    const script = document.currentScript;
    if (script instanceof HTMLScriptElement && matchesAddress(script.src) &&
        matchesText(script.textContent)) {
      abort();
    }
  };
  whenOwnerExists(path, (owner, key) => {
    interceptProperty(owner, key, {onRead: check, onWrite: check});
  });
}
