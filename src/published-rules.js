(() => {
  const pattern = /^body(?: > [a-z][a-z0-9-]*:nth-of-type\([1-9][0-9]*\))+$/;
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let rules = [];

  function render() {
    const selectors = rules.filter(rule => rule.host === location.hostname &&
      rule.path === location.pathname && pattern.test(rule.selector));
    sheet.replaceSync(selectors.map(rule =>
      `html[data-ymab-mode="on"] > ${rule.selector} { display: none !important; }`
    ).join('\n'));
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
