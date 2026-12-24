(() => {
  const { ruleSelector: pattern, ruleCSS, pathMatches } = globalThis.ymabSelectors;
  const { adSign } = globalThis.ymabBlocks;
  const adAttribute = 'data-ymab-rule-ad';
  const scanDelay = 150;
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let rules = [];
  // Селекторы правил, которые скрывают блок только при признаке рекламы.
  let checked = [];
  let timer = 0;

  function scan() {
    timer = 0;
    for (const selector of checked) {
      for (const element of document.querySelectorAll(selector)) {
        if (adSign(element) !== 'none') element.setAttribute(adAttribute, '');
        // Пустой слот остаётся скрытым: реклама в нём часто перезагружается.
        else if (element.childElementCount || element.textContent.trim()) element.removeAttribute(adAttribute);
      }
    }
  }

  const observer = new MutationObserver(() => {
    if (!timer) timer = setTimeout(scan, scanDelay);
  });

  function render() {
    const active = rules.filter(rule => rule.host === location.hostname &&
      pathMatches(rule.path, location.pathname) && pattern.test(rule.selector));
    checked = active.filter(rule => rule.adOnly).map(rule => rule.selector);
    sheet.replaceSync(active.map(rule =>
      ruleCSS(rule.selector, rule.adOnly ? `[${adAttribute}]` : '')).join('\n'));
    observer.disconnect();
    clearTimeout(timer);
    timer = 0;
    if (!checked.length) return;
    observer.observe(document, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['id', 'class', 'src', 'href', 'aria-label']
    });
    scan();
  }

  function load(snapshot) {
    rules = snapshot?.rules ?? [];
    render();
  }

  chrome.storage.local.get('publishedRules').then(items => load(items.publishedRules));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.publishedRules) load(changes.publishedRules.newValue);
  });
  window.addEventListener('popstate', render);
  window.navigation?.addEventListener('currententrychange', render);
})();
