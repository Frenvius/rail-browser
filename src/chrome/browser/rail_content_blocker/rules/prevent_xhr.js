function preventXhr(needle, body) {
  const matches = createRequestMatcher(needle);
  const requests = trackXhrRequests();

  const answer = (xhr, {url}) => {
    const text = toBody(body);
    const bodies = {
      '': () => text,
      'text': () => text,
      'json': () => {
        try {
          return JSON.parse(text);
        } catch {
          return {};
        }
      },
      'arraybuffer': () => new TextEncoder().encode(text).buffer,
      'blob': () => new Blob([text]),
      'document': () => new DOMParser().parseFromString(text, 'text/html'),
    };
    const values = {
      readyState: 4,
      status: 200,
      statusText: 'OK',
      responseURL: new URL(url, document.baseURI).href,
      response: bodies[xhr.responseType](),
      responseText: text,
    };
    for (const [key, value] of Object.entries(values)) {
      Object.defineProperty(xhr, key, {configurable: true, value});
    }
    xhr.dispatchEvent(new Event('readystatechange'));
    xhr.dispatchEvent(new ProgressEvent('load'));
    xhr.dispatchEvent(new ProgressEvent('loadend'));
  };

  wrapMethod(XMLHttpRequest.prototype, 'send', (target, self, args) => {
    const request = requests.get(self);
    if (!request ||
        !matches({
          ...request,
          body: typeof args[0] === 'string' ? args[0] : '',
        })) {
      return Reflect.apply(target, self, args);
    }
    setTimeout(answer, 1, self, request);
    return undefined;
  });
}
