(() => {
  const fill = () => {
    document.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])')
        .forEach((slot, index) => {
          slot.setAttribute('data-adsbygoogle-status', 'done');
          slot.setAttribute('data-ad-status', 'unfilled');
          const frame = document.createElement('iframe');
          frame.id = `aswift_${index}`;
          frame.style.cssText =
              'width:100%;height:1px;border:0;visibility:hidden';
          slot.append(frame);
        });
  };
  const run = item => {
    if (typeof item === 'function') {
      item();
    }
    item?.params?.google_ad_loaded_callback?.();
    fill();
  };
  const queued = Array.isArray(window.adsbygoogle) ? window.adsbygoogle : [];
  window.adsbygoogle = {
    loaded: true,
    length: 0,
    push(...items) {
      items.forEach(run);
      return this.length += items.length;
    },
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fill, {once: true});
  } else {
    fill();
  }
  queued.forEach(run);
})();
