function jsonPrune(paths, required, stackNeedle) {
  const prune = createPruner(paths, required);
  const matchesStack = createStackMatcher(stackNeedle);
  const pruneMatching = value => matchesStack() ? prune(value) : value;
  wrapMethod(JSON, 'parse', (target, self, args) =>
      pruneMatching(Reflect.apply(target, self, args)));
  wrapMethod(Response.prototype, 'json', (target, self, args) =>
      Reflect.apply(target, self, args).then(pruneMatching));
}
