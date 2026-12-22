function removeClass(names, selector, timing) {
  const classes = names.split(/\s*\|\s*/);
  watchElements(
      selector || classes.map(name => `.${CSS.escape(name)}`).join(),
      element => classes.forEach(name => {
        if (element.classList.contains(name)) {
          element.classList.remove(name);
        }
      }),
      timing);
}
