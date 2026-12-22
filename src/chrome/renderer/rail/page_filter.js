(bridge => {
  const MAX_NAMES = 20000;
  const IDLE_FACTOR = 10;
  const MIN_DELAY_MS = 50;
  const HIDDEN_ATTRIBUTE = `rail-${Math.random().toString(36).slice(2)}`;

  const OPERATORS = [
    '-abp-contains',
    '-abp-has',
    'contains',
    'has',
    'has-text',
    'if',
    'if-not',
    'matches-attr',
    'matches-css',
    'matches-css-after',
    'matches-css-before',
    'matches-media',
    'matches-path',
    'min-text-length',
    'not',
    'nth-ancestor',
    'upward',
    'xpath',
  ];
  const NATIVE_OPERATORS = ['has', 'not'];

  const skipQuoted = (text, start) => {
    let index = start + 1;
    while (index < text.length && text[index] !== text[start]) {
      index += text[index] === '\\' ? 2 : 1;
    }
    return index;
  };

  const findClosing = (text, open) => {
    let depth = 0;
    for (let index = open; index < text.length; ++index) {
      const character = text[index];
      if (character === '\\') {
        ++index;
      } else if (character === '(') {
        ++depth;
      } else if (character === ')' && --depth === 0) {
        return index;
      }
    }
    return -1;
  };

  const splitList = text => {
    const parts = [];
    let start = 0;
    for (let index = 0; index < text.length; ++index) {
      const character = text[index];
      if (character === '\\') {
        ++index;
      } else if (character === '"' || character === '\'') {
        index = skipQuoted(text, index);
      } else if (character === '(') {
        const end = findClosing(text, index);
        if (end < 0) {
          break;
        }
        index = end;
      } else if (character === ',') {
        parts.push(text.slice(start, index).trim());
        start = index + 1;
      }
    }
    parts.push(text.slice(start).trim());
    return parts;
  };

  const parseMatcher = text => {
    const expression = /^\/(.+)\/([a-z]*)$/.exec(text);
    if (expression) {
      const pattern = new RegExp(expression[1], expression[2].replace('g', ''));
      return value => pattern.test(value);
    }
    const literal = text.replace(/^(["'])(.*)\1$/, '$2');
    return value => value.includes(literal);
  };

  const parseExactMatcher = text => {
    const literal = text.replace(/^(["'])(.*)\1$/, '$2');
    if (/^\/.+\/[a-z]*$/.test(literal)) {
      return parseMatcher(literal);
    }
    const pattern = new RegExp(`^${
        literal.split('*')
            .map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*')}$`);
    return value => pattern.test(value);
  };

  const closest = (element, argument) => {
    const steps = Number(argument);
    if (!Number.isInteger(steps)) {
      return element.parentElement?.closest(argument) ?? null;
    }
    let ancestor = element;
    for (let step = 0; ancestor && step < steps; ++step) {
      ancestor = ancestor.parentElement;
    }
    return ancestor;
  };

  const filterElements = test => elements => elements.filter(test);

  const matchesStyle = (argument, pseudo) => {
    const separator = argument.indexOf(':');
    const property = argument.slice(0, separator).trim();
    const matches = parseExactMatcher(argument.slice(separator + 1).trim());
    return filterElements(
        element => matches(
            getComputedStyle(element, pseudo).getPropertyValue(property)));
  };

  const matchesAttribute = argument => {
    const [, name, value] = /^("[^"]*"|[^=]*)(?:=(.*))?$/s.exec(argument);
    const matchesName = parseExactMatcher(name);
    const matchesValue =
        value === undefined ? () => true : parseExactMatcher(value);
    return filterElements(
        element => element.getAttributeNames().some(
            attribute => matchesName(attribute) &&
                matchesValue(element.getAttribute(attribute))));
  };

  const evaluateXPath = argument => elements => elements.flatMap(element => {
    const found = document.evaluate(
        argument, element, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE);
    return Array.from(
                    {length: found.snapshotLength},
                    (_, index) => found.snapshotItem(index))
        .filter(node => node instanceof Element);
  });

  const compileOperator = (name, argument) => {
    switch (name) {
      case '-abp-contains':
      case 'contains':
      case 'has-text': {
        const matches = parseMatcher(argument);
        return filterElements(element => matches(element.textContent));
      }
      case '-abp-has':
      case 'has':
      case 'if': {
        const select = compileList(argument);
        return filterElements(element => select(element, true).length > 0);
      }
      case 'if-not': {
        const select = compileList(argument);
        return filterElements(element => select(element, true).length === 0);
      }
      case 'not': {
        const select = compileList(argument);
        return filterElements(element => !select(element, false).length);
      }
      case 'matches-attr':
        return matchesAttribute(argument);
      case 'matches-css':
        return matchesStyle(argument);
      case 'matches-css-after':
        return matchesStyle(argument, '::after');
      case 'matches-css-before':
        return matchesStyle(argument, '::before');
      case 'matches-media': {
        const query = matchMedia(argument);
        return filterElements(() => query.matches);
      }
      case 'matches-path': {
        const matches = parseMatcher(argument);
        return filterElements(
            () => matches(location.pathname + location.search));
      }
      case 'min-text-length':
        return filterElements(
            element => element.textContent.length >= Number(argument));
      case 'nth-ancestor':
      case 'upward':
        return elements =>
                   elements.map(element => closest(element, argument))
                       .filter(Boolean);
      case 'xpath':
        return evaluateXPath(argument);
    }
    throw new Error(name);
  };

  const isProcedural = text =>
      OPERATORS.some(
          name => !NATIVE_OPERATORS.includes(name) &&
              text.includes(`:${name}(`)) ||
      /:(?:-abp-properties|others|watch-attr)\(/.test(text);

  const selectFrom = (selector, element, descend) => {
    if (selector.startsWith('>')) {
      return element.querySelectorAll(`:scope ${selector}`);
    }
    if (/^[+~]/.test(selector)) {
      const parent = element.parentElement;
      const position = parent ? [...parent.children].indexOf(element) + 1 : 0;
      return position > 0 ?
          parent.querySelectorAll(
              `:scope > :nth-child(${position}) ${selector}`) :
          [];
    }
    if (descend) {
      return element.querySelectorAll(selector);
    }
    return element.matches(selector) ? [element] : [];
  };

  const parseSteps = text => {
    const steps = [];
    let start = 0;
    let index = 0;
    const pushSelector = end => {
      if (text.slice(start, end).trim()) {
        steps.push({selector: text.slice(start, end)});
      }
    };
    while (index < text.length) {
      const character = text[index];
      if (character === '\\') {
        index += 2;
        continue;
      }
      if (character === '"' || character === '\'') {
        index = skipQuoted(text, index) + 1;
        continue;
      }
      const match = character === ':' ?
          /^:([-a-z]+)\(/.exec(text.slice(index, index + 32)) :
          null;
      if (!match) {
        ++index;
        continue;
      }
      const open = index + match[0].length - 1;
      const end = findClosing(text, open);
      if (end < 0) {
        throw new Error(text);
      }
      const argument = text.slice(open + 1, end);
      const isNative = !OPERATORS.includes(match[1]) ||
          NATIVE_OPERATORS.includes(match[1]) && !isProcedural(argument);
      if (!isNative) {
        pushSelector(index);
        steps.push({run: compileOperator(match[1], argument)});
        start = end + 1;
      }
      index = end + 1;
    }
    pushSelector(text.length);
    return steps;
  };

  const compile = text => {
    const steps = parseSteps(text);
    if (steps.some(step => step.selector && isProcedural(step.selector))) {
      throw new Error(text);
    }
    return (root, descend) => {
      let elements = [root];
      let isFirst = true;
      for (const step of steps) {
        if (step.run) {
          elements = step.run(
              isFirst && root === document ?
                  [...document.querySelectorAll('*')] :
                  elements);
        } else {
          const selector = step.selector.trim();
          const descends = isFirst ? descend : /^\s/.test(step.selector);
          elements = elements.flatMap(
              element => [...selectFrom(selector, element, descends)]);
        }
        isFirst = false;
      }
      return [...new Set(elements)];
    };
  };

  const compileList = text => {
    const selects = splitList(text).map(compile);
    return (root, descend) =>
               selects.flatMap(select => select(root, descend));
  };

  const tryCompile = (selector, apply, isHiding) => {
    try {
      return {select: compileList(selector), apply, isHiding};
    } catch {
      return null;
    }
  };

  const styleOnce = declarations => {
    const styled = new WeakSet();
    return element => {
      if (!styled.has(element)) {
        styled.add(element);
        element.style.cssText += `;${declarations}`;
      }
    };
  };

  const compileAction = ({selector, action}) => {
    const text = selector.map(part => part.arg).join('');
    switch (action?.type) {
      case 'remove':
        return tryCompile(text, element => element.remove());
      case 'remove-attr':
        return tryCompile(
            text, element => element.removeAttribute(action.arg));
      case 'remove-class':
        return tryCompile(
            text, element => element.classList.remove(action.arg));
      case 'style':
        if (/[{}\\]|url\(/i.test(action.arg)) {
          return null;
        }
        if (!isProcedural(text)) {
          if (CSS.supports(`selector(${text})`)) {
            bridge.addStyle(`${text}{${action.arg}}`);
          }
          return null;
        }
        return tryCompile(text, styleOnce(action.arg));
      default:
        return tryCompile(text, null, true);
    }
  };

  const watchGenericRules = () => {
    const classes = new Set();
    const ids = new Set();
    let newClasses = [];
    let newIds = [];

    const collect = element => {
      if (element.id && !ids.has(element.id) && ids.size < MAX_NAMES) {
        ids.add(element.id);
        newIds.push(element.id);
      }
      for (const name of element.classList) {
        if (!classes.has(name) && classes.size < MAX_NAMES) {
          classes.add(name);
          newClasses.push(name);
        }
      }
    };

    const collectTree = node => {
      if (node instanceof Element) {
        collect(node);
        node.querySelectorAll('[id],[class]').forEach(collect);
      }
    };

    const flush = () => {
      if (newClasses.length > 0 || newIds.length > 0) {
        bridge.findHiddenElements(newClasses, newIds);
        newClasses = [];
        newIds = [];
      }
    };

    new MutationObserver(records => {
      for (const {type, target, addedNodes} of records) {
        if (type === 'attributes') {
          collect(target);
        } else {
          addedNodes.forEach(collectTree);
        }
      }
      flush();
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'id'],
    });
    collectTree(document.documentElement);
    flush();
  };

  const watchProceduralRules = rules => {
    let hidden = new Set();
    let timer = 0;
    let delay = MIN_DELAY_MS;
    bridge.addStyle(`[${HIDDEN_ATTRIBUTE}]{display:none!important}`);

    const selectAll = rule => {
      try {
        return rule.select(document, true);
      } catch {
        return [];
      }
    };

    const run = () => {
      timer = 0;
      const started = performance.now();
      const nowHidden = new Set();
      for (const rule of rules) {
        for (const element of selectAll(rule)) {
          if (rule.isHiding) {
            nowHidden.add(element);
          } else {
            rule.apply(element);
          }
        }
      }
      hidden.forEach(element => {
        if (!nowHidden.has(element)) {
          element.removeAttribute(HIDDEN_ATTRIBUTE);
        }
      });
      nowHidden.forEach(
          element => element.toggleAttribute(HIDDEN_ATTRIBUTE, true));
      hidden = nowHidden;
      delay = Math.max(
          MIN_DELAY_MS, (performance.now() - started) * IDLE_FACTOR);
    };

    const schedule = () => {
      timer ||= setTimeout(run, delay);
    };

    new MutationObserver(records => {
      if (records.some(
              record => record.attributeName !== HIDDEN_ATTRIBUTE)) {
        schedule();
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    document.addEventListener('DOMContentLoaded', run, {once: true});
    run();
  };

  const rules =
      [
        ...bridge.proceduralSelectors.map(
            selector => tryCompile(selector, null, true)),
        ...bridge.actions.map(action => compileAction(JSON.parse(action))),
      ].filter(Boolean);
  if (rules.length > 0) {
    watchProceduralRules(rules);
  }
  if (bridge.usesGenericRules) {
    watchGenericRules();
  }
})(railPageFilter);
