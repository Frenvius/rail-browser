function jsonPruneFetchResponse(paths, required, ...options) {
  rewriteFetchText(
      createRequestMatcher(propsToMatch(options)),
      createJsonTextPruner(paths, required));
}
