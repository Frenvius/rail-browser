function removeNodeText(nodeName, needle, parentSelector) {
  if (!needle) {
    return;
  }
  const matches = toMatcher(needle);
  const wantedName = nodeName.toLowerCase();
  const clear = node => {
    if (node.nodeName.toLowerCase() !== wantedName ||
        (parentSelector && !node.parentElement?.matches(parentSelector)) ||
        !node.textContent || !matches(node.textContent)) {
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      node.data = '';
    } else {
      node.replaceChildren();
    }
  };
  const clearTree = root => {
    clear(root);
    const walker = document.createTreeWalker(
        root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      clear(walker.currentNode);
    }
  };
  clearTree(document);
  new MutationObserver(records => {
    for (const {addedNodes, target} of records) {
      addedNodes.forEach(clearTree);
      clear(target);
    }
  }).observe(document, {childList: true, subtree: true});
}
