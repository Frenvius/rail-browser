function preventRefresh(delay) {
  whenReady(() => {
    const meta = document.querySelector('meta[http-equiv="refresh" i][content]');
    if (!meta) {
      return;
    }
    const seconds = Number(delay) || parseFloat(meta.content) || 0;
    setTimeout(() => window.stop(), Math.max(seconds * 1000 - 500, 0));
  });
}
