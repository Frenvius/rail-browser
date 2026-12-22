function jsonPruneXhrResponse(paths, required, ...options) {
  rewriteXhrText(
      createRequestMatcher(propsToMatch(options)),
      createJsonTextPruner(paths, required));
}
