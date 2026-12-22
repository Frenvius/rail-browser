function pruneJson(paths) {
  const targets = paths.split(' ').map(path => path.split('.'));

  const prunePath = (value, path) => {
    if (value === null || typeof value !== 'object') {
      return;
    }
    const [key, ...rest] = path;
    if (key === '*') {
      if (Array.isArray(value)) {
        value.forEach(item => prunePath(item, rest));
      }
    } else if (rest.length > 0) {
      prunePath(value[key], rest);
    } else {
      delete value[key];
    }
  };

  const prune = value => {
    targets.forEach(path => prunePath(value, path));
    return value;
  };

  JSON.parse = new Proxy(JSON.parse, {
    apply: (target, self, args) => prune(Reflect.apply(target, self, args)),
  });
  Response.prototype.json = new Proxy(Response.prototype.json, {
    apply: (target, self, args) =>
        Reflect.apply(target, self, args).then(prune),
  });
}
