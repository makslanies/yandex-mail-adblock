(() => {
  const { ruleSelector: pattern, ruleCSS } = globalThis.ymabSelectors;
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let rules = [];

  function render() {
    const selectors = rules.filter(rule => rule.host === location.hostname &&
      rule.path === location.pathname && pattern.test(rule.selector));
    sheet.replaceSync(selectors.map(rule => ruleCSS(rule.selector)).join('\n'));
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
