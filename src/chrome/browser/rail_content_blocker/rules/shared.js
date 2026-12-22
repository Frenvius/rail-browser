function toPattern(text) {
  if (!text || text === '*') {
    return /^/;
  }
  const [, source, flags] = /^\/(.+)\/([imsu]*)$/s.exec(text) ?? [];
  try {
    return source ? new RegExp(source, flags) :
                    new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  } catch {
    return /(?!)/;
  }
}

function toMatcher(text = '') {
  const negated = text.startsWith('!');
  const pattern = toPattern(negated ? text.slice(1) : text);
  return value => pattern.test(value) !== negated;
}

function toRangeMatcher(text = '') {
  const [, negation, from, to] = /^(!?)(\d+)(?:-(\d+))?$/.exec(text) ?? [];
  if (from === undefined) {
    return () => !text || text === '*';
  }
  return value => (value >= Number(from) && value <= Number(to ?? from)) !==
      Boolean(negation);
}

function sourceOf(value) {
  try {
    return typeof value === 'function' ? Function.prototype.toString.call(value) :
                                         String(value);
  } catch {
    return '';
  }
}

function isObject(value) {
  return value !== null &&
      (typeof value === 'object' || typeof value === 'function');
}

function wrapMethod(owner, key, apply) {
  if (typeof owner?.[key] === 'function') {
    owner[key] = new Proxy(owner[key], {apply});
  }
}

function findDescriptor(owner, key) {
  for (let object = owner; object; object = Object.getPrototypeOf(object)) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor) {
      return descriptor;
    }
  }
  return undefined;
}

function interceptProperty(owner, key, {onRead, onWrite, afterWrite}) {
  const previous = findDescriptor(owner, key);
  const own = Object.getOwnPropertyDescriptor(owner, key);
  if (own && !own.configurable) {
    return;
  }
  let value = previous?.get ? undefined : previous?.value;
  Object.defineProperty(owner, key, {
    configurable: true,
    enumerable: previous?.enumerable ?? true,
    get() {
      onRead?.();
      return previous?.get ? previous.get.call(this) : value;
    },
    set(next) {
      onWrite?.();
      if (previous?.set) {
        previous.set.call(this, next);
      } else {
        value = next;
      }
      afterWrite?.(next);
    },
  });
}

function whenOwnerExists(path, callback) {
  const keys = path.split('.');
  const lastKey = keys.pop();
  const descend = (owner, depth) => {
    if (depth === keys.length) {
      callback(owner, lastKey);
      return;
    }
    const continueWith = value => {
      if (isObject(value)) {
        descend(value, depth + 1);
      }
    };
    if (isObject(owner[keys[depth]])) {
      continueWith(owner[keys[depth]]);
    } else {
      interceptProperty(owner, keys[depth], {afterWrite: continueWith});
    }
  };
  descend(window, 0);
}

function createAbort() {
  const token = Math.random().toString(36).slice(2);
  window.addEventListener('error', event => {
    if (event.message?.includes(token)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  return () => {
    throw new ReferenceError(token);
  };
}

function createStackMatcher(needle) {
  if (!needle) {
    return () => true;
  }
  const matches = needle === 'inlineScript' ?
      stack => stack.includes(location.href) :
      toMatcher(needle);
  return () => {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 50;
    const {stack} = new Error();
    Error.stackTraceLimit = limit;
    return matches(stack);
  };
}

function toConstant(text = '') {
  const noop = () => {};
  const constants = {
    '': () => '',
    'emptyStr': () => '',
    'undefined': () => undefined,
    'null': () => null,
    'true': () => true,
    'false': () => false,
    'yes': () => 'yes',
    'no': () => 'no',
    '{}': () => ({}),
    'emptyObj': () => ({}),
    '[]': () => [],
    'emptyArr': () => [],
    'emptyArray': () => [],
    'noopFunc': () => noop,
    'noopCallbackFunc': () => () => noop,
    'trueFunc': () => () => true,
    'falseFunc': () => () => false,
    'throwFunc': () => () => {
      throw new Error();
    },
    'noopPromiseResolve': () => () => Promise.resolve(new Response()),
    'noopPromiseReject': () => () => Promise.reject(new Error()),
  };
  if (Object.hasOwn(constants, text)) {
    return {value: constants[text]()};
  }
  return isSmallNumber(text) ? {value: Number(text)} : null;
}

function isSmallNumber(text) {
  return /^-?\d{1,5}(\.\d+)?$/.test(text) && Math.abs(Number(text)) <= 32767;
}

function isHarmlessValue(text) {
  return isSmallNumber(text) ||
      /^(true|false|yes|no|y|n|t|f|on|off|ok|accept(ed)?|reject(ed)?|allow(ed)?|den(y|ied)|necessary|required|hide|hidden|closed?|dismiss(ed)?|enabled?|disabled?|done|none)$/i
          .test(text);
}

function whenReady(callback) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', callback, {once: true});
  } else {
    callback();
  }
}

function whenLoaded(callback) {
  if (document.readyState === 'complete') {
    callback();
  } else {
    window.addEventListener('load', callback, {once: true});
  }
}

function watchElements(selector, apply, timing = '') {
  const run = () => document.querySelectorAll(selector).forEach(apply);
  const start = () => {
    run();
    new MutationObserver(run).observe(
        document, {attributes: true, childList: true, subtree: true});
  };
  if (timing.includes('complete')) {
    whenLoaded(start);
  } else {
    start();
  }
}

function createRequestMatcher(text) {
  if (!text) {
    return () => false;
  }
  const fields = ['url', 'method', 'mode', 'body', 'credentials', 'cache',
                  'destination', 'redirect', 'referrer'];
  const conditions = text.split(/\s+/).map(part => {
    const separator = part.indexOf(':');
    const field = part.slice(0, separator);
    return fields.includes(field) ? [field, part.slice(separator + 1)] : null;
  });
  const matchers = (conditions.some(Boolean) ?
      conditions.map((condition, index) =>
          condition ?? ['url', text.split(/\s+/)[index]]) :
      [['url', text]]).map(([field, value]) => [field, toMatcher(value)]);
  return request => matchers.every(
      ([field, matches]) => matches(String(request[field] ?? '')));
}

function describeFetch([resource, options = {}]) {
  const request = resource instanceof Request ? resource : null;
  const read = field => options?.[field] ?? request?.[field];
  return {
    url: request ? request.url : String(resource),
    method: read('method') ?? 'GET',
    mode: read('mode') ?? 'cors',
    body: typeof options?.body === 'string' ? options.body : '',
    credentials: read('credentials'),
    cache: read('cache'),
    destination: read('destination'),
    redirect: read('redirect'),
    referrer: read('referrer'),
  };
}

function propsToMatch(options) {
  const index = options.indexOf('propsToMatch');
  return index === -1 ? '*' : options[index + 1];
}

function describeResponse(response, {url, type}) {
  return Object.defineProperties(response, {
    url: {value: url},
    type: {value: type},
  });
}

function toBody(text = '') {
  const [, from, to] = /^length:(\d+)(?:-(\d+))?$/.exec(text) ?? [];
  const randomText = length => Array.from(
      {length}, () => Math.floor(Math.random() * 36).toString(36)).join('');
  if (from) {
    const shortest = Math.min(Number(from), 500000);
    const longest = Math.min(Number(to ?? from), 500000);
    return randomText(
        shortest + Math.floor(Math.random() * (longest - shortest + 1)));
  }
  return {'true': randomText(10), 'emptyObj': '{}', 'emptyArr': '[]'}[text] ??
      '';
}

function trackXhrRequests() {
  const requests = new WeakMap();
  wrapMethod(XMLHttpRequest.prototype, 'open', (target, self, args) => {
    requests.set(self, {method: String(args[0]), url: String(args[1])});
    return Reflect.apply(target, self, args);
  });
  return requests;
}

function rewriteFetchText(matches, rewrite) {
  wrapMethod(window, 'fetch', async (target, self, args) => {
    const response = await Reflect.apply(target, self, args);
    if (!matches(describeFetch(args)) || !response.ok) {
      return response;
    }
    try {
      const original = await response.clone().text();
      const text = rewrite(original);
      if (text === original) {
        return response;
      }
      const {status, statusText, headers} = response;
      return describeResponse(
          new Response(text, {status, statusText, headers}), response);
    } catch {
      return response;
    }
  });
}

function rewriteXhrText(matches, rewrite) {
  const requests = trackXhrRequests();
  const rewritten = new WeakMap();
  const rewriteBody = body => {
    if (typeof body === 'string') {
      return rewrite(body);
    }
    if (body instanceof ArrayBuffer) {
      return new TextEncoder()
          .encode(rewrite(new TextDecoder().decode(body))).buffer;
    }
    return JSON.parse(rewrite(JSON.stringify(body)));
  };
  for (const key of ['response', 'responseText']) {
    const {get} =
        Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, key);
    Object.defineProperty(XMLHttpRequest.prototype, key, {
      configurable: true,
      enumerable: true,
      get() {
        const body = get.call(this);
        const request = requests.get(this);
        if (this.readyState !== 4 || !body || !request || !matches(request) ||
            body instanceof Blob || body instanceof Document) {
          return body;
        }
        if (rewritten.get(this)?.original !== body) {
          let result = body;
          try {
            result = rewriteBody(body);
          } catch {
          }
          rewritten.set(this, {original: body, result});
        }
        return rewritten.get(this).result;
      },
    });
  }
}

function createPruner(paths = '', required = '') {
  const parse = text => text.startsWith('$') ?
      [] :
      text.split(/\s+/)
          .filter(path => path && !path.includes('[='))
          .map(path => path.split('.'));
  const targets = parse(paths);
  const conditions = parse(required);

  const childKeys = (value, key) => {
    if (!isObject(value)) {
      return [];
    }
    if (key === '*' || (key === '[]' && Array.isArray(value)) ||
        (key === '{}' && !Array.isArray(value))) {
      return Object.keys(value);
    }
    return Object.hasOwn(value, key) ? [key] : [];
  };
  const hasPath = (value, [key, ...rest]) => childKeys(value, key).some(
      child => rest.length === 0 || hasPath(value[child], rest));
  const prunePath = (value, [key, ...rest]) => {
    if (key === '[-]') {
      if (Array.isArray(value)) {
        const kept = value.filter(item => !hasPath(item, rest));
        value.splice(0, value.length, ...kept);
      }
      return;
    }
    for (const child of childKeys(value, key).reverse()) {
      if (rest.length > 0) {
        prunePath(value[child], rest);
      } else if (Array.isArray(value)) {
        value.splice(Number(child), 1);
      } else {
        delete value[child];
      }
    }
  };
  return value => {
    if (isObject(value) && conditions.every(path => hasPath(value, path))) {
      targets.forEach(path => prunePath(value, path));
    }
    return value;
  };
}

function createJsonTextPruner(paths, required) {
  const prune = createPruner(paths, required);
  return text => {
    try {
      const value = JSON.parse(text);
      const before = JSON.stringify(value);
      const after = JSON.stringify(prune(value));
      return after === before ? text : after;
    } catch {
      return text;
    }
  };
}

function preventCallbacks(name, needle, delay) {
  if (!needle && !delay) {
    return;
  }
  const matchesSource = toMatcher(needle);
  const matchesDelay = toRangeMatcher(delay);
  wrapMethod(window, name, (target, self, args) => {
    if (matchesSource(sourceOf(args[0])) && matchesDelay(Number(args[1] ?? 0))) {
      args[0] = () => {};
    }
    return Reflect.apply(target, self, args);
  });
}

function adjustDelay(name, needle, delay, factor) {
  const matchesSource = toMatcher(needle);
  const matchesDelay = toRangeMatcher(delay || '1000');
  const scale = Math.min(Math.max(Number(factor) || 0.05, 0.001), 50);
  wrapMethod(window, name, (target, self, args) => {
    if (matchesDelay(Number(args[1])) && matchesSource(sourceOf(args[0]))) {
      args[1] *= scale;
    }
    return Reflect.apply(target, self, args);
  });
}

function writeCookie(name, value, path = '/', domain = '') {
  const isAllowedDomain = !domain ||
      `.${location.hostname}`.endsWith(`.${domain.replace(/^\./, '')}`);
  if (!isHarmlessValue(value) || !isAllowedDomain ||
      !['', '/', 'none'].includes(path)) {
    return false;
  }
  const cookie = `${name}=${value}`;
  if (document.cookie.split('; ').includes(cookie)) {
    return false;
  }
  document.cookie = [
    cookie,
    'max-age=31536000',
    path === 'none' ? '' : 'path=/',
    domain && `domain=${domain}`,
    /^__(Secure|Host)-/.test(name) ? 'secure' : '',
  ].filter(Boolean).join('; ');
  return document.cookie.split('; ').includes(cookie);
}

function writeStorage(storage, key, text = '') {
  if (text === '$remove$') {
    const matches = /^\/.+\/[imsu]*$/.test(key) ? toMatcher(key) :
                                                 name => name === key;
    Object.keys(storage).filter(matches).forEach(
        name => storage.removeItem(name));
    return;
  }
  const values = {'': '', 'emptyStr': '', 'emptyObj': '{}', 'emptyArr': '[]',
                  'undefined': 'undefined', 'null': 'null'};
  if (Object.hasOwn(values, text)) {
    storage.setItem(key, values[text]);
  } else if (isHarmlessValue(text)) {
    storage.setItem(key, text);
  }
}
