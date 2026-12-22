function xmlPrune(selector, required, address) {
  const matchesRequest = createRequestMatcher(address || '*');
  const [, xpath] = /^xpath\((.+)\)$/s.exec(selector) ?? [];

  const findNodes = tree => {
    if (!xpath) {
      return [...tree.querySelectorAll(selector)];
    }
    const found = tree.evaluate(
        xpath, tree, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE);
    return Array.from(
        {length: found.snapshotLength}, (_, index) => found.snapshotItem(index));
  };
  const prune = text => {
    if (!text.trimStart().startsWith('<')) {
      return text;
    }
    const tree = new DOMParser().parseFromString(text, 'text/xml');
    if (tree.querySelector('parsererror') ||
        (required && !tree.querySelector(required))) {
      return text;
    }
    const nodes = findNodes(tree);
    for (const node of nodes) {
      if (node.nodeType === Node.ATTRIBUTE_NODE) {
        node.ownerElement.removeAttributeNode(node);
      } else {
        node.remove();
      }
    }
    return nodes.length ? new XMLSerializer().serializeToString(tree) : text;
  };

  rewriteFetchText(matchesRequest, prune);
  rewriteXhrText(matchesRequest, prune);
}
