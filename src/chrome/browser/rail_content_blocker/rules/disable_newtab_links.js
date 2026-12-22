function disableNewtabLinks() {
  document.addEventListener('click', event => {
    if (event.target.closest?.('a[target="_blank"]')) {
      event.preventDefault();
    }
  }, true);
}
