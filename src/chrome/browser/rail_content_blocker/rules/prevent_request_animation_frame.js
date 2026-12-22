function preventRequestAnimationFrame(needle) {
  preventCallbacks('requestAnimationFrame', needle);
}
