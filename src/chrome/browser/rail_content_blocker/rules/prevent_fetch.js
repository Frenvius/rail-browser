function preventFetch(needle, body, type) {
  const matches = createRequestMatcher(needle);
  wrapMethod(window, 'fetch', (target, self, args) => {
    let request;
    try {
      request = describeFetch(args);
    } catch {
      return Reflect.apply(target, self, args);
    }
    if (!matches(request)) {
      return Reflect.apply(target, self, args);
    }
    return Promise.resolve(describeResponse(
        new Response(toBody(body), {status: 200, statusText: 'OK'}),
        {url: new URL(request.url, document.baseURI).href, type: type || 'basic'}));
  });
}
