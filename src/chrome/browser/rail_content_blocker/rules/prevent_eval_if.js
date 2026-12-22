function preventEvalIf(needle) {
  const matches = toMatcher(needle);
  wrapMethod(window, 'eval', (target, self, args) =>
      matches(String(args[0])) ? undefined : Reflect.apply(target, self, args));
}
