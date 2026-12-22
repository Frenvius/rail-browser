(() => {
  const run = item => {
    if (typeof item?.eventCallback === 'function') {
      setTimeout(item.eventCallback, 0, '');
    }
    const options = item?.[2];
    if (item?.[0] === 'event' && typeof options?.event_callback === 'function') {
      setTimeout(options.event_callback, 0);
    }
  };
  const layer = window.dataLayer ??= [];
  const add = layer.push.bind(layer);
  layer.push = (...items) => {
    const length = add(...items);
    items.forEach(run);
    return length;
  };
  layer.hide?.end?.();
  layer.forEach(run);
})();
