(() => {
  const selectorPattern = /^body(?: > [a-z][a-z0-9-]*:nth-of-type\([1-9][0-9]*\))+$/;
  const prefix = 'picked-block:';
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let hovered;
  let selecting = false;
  let rules = {};

  function pagePrefix() {
    return prefix + location.origin + location.pathname + ':';
  }

  function render() {
    const selectors = Object.keys(rules)
      .filter(key => key.startsWith(pagePrefix()) && rules[key])
      .map(key => key.slice(pagePrefix().length))
      .filter(selector => selectorPattern.test(selector));
    sheet.replaceSync(selectors.map(selector =>
      `html[data-ymab-mode="on"] > ${selector} { display: none !important; }`
    ).join('\n'));
  }

  function buildSelector(element) {
    const parts = [];
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      let position = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.localName === node.localName) position++;
      }
      parts.unshift(`${node.localName}:nth-of-type(${position})`);
    }
    return ['body', ...parts].join(' > ');
  }

  function target(event) {
    return event.target instanceof Element && event.target !== document.body &&
      document.body?.contains(event.target) ? event.target : null;
  }

  function highlight(event) {
    const element = target(event);
    if (hovered === element) return;
    hovered?.removeAttribute('data-ymab-pick-hover');
    hovered = element;
    hovered?.setAttribute('data-ymab-pick-hover', '');
  }

  function stop() {
    selecting = false;
    hovered?.removeAttribute('data-ymab-pick-hover');
    hovered = null;
    document.removeEventListener('pointermove', highlight, true);
    document.removeEventListener('click', pick, true);
    document.removeEventListener('keydown', handleKey, true);
  }

  function handleKey(event) {
    if (event.key === 'Escape') stop();
  }

  async function pick(event) {
    const element = target(event);
    if (!element || !event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();

    const selector = buildSelector(element);
    if (!selectorPattern.test(selector) || selector.length > 1024) return;
    const path = location.pathname;
    const key = pagePrefix() + selector;
    try {
      await chrome.storage.local.set({ [key]: Date.now() });
      rules[key] = Date.now();
      render();
    } catch {
      window.alert('Не удалось сохранить правило в браузере.');
      return;
    }

    if (!chrome.runtime.getManifest().host_permissions?.includes('http://127.0.0.1/*')) return;
    if (!window.confirm(`Блок скрыт. Отправить домен ${location.hostname}, путь ${path} и CSS-селектор на локальный сервер?\n\n${selector}`)) return;

    try {
      const result = await chrome.runtime.sendMessage({ type: 'submit-picked-rule', path, selector });
      if (!result?.ok) throw new Error('Rule submission failed');
      window.alert('Правило отправлено на проверку.');
    } catch {
      window.alert('Правило сохранено в браузере. Локальный сервер не принял отправку.');
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'start-block-picker') {
      if (document.documentElement.getAttribute('data-ymab-mode') !== 'on') {
        respond({ ok: false });
        return;
      }
      if (!selecting) {
        selecting = true;
        document.addEventListener('pointermove', highlight, true);
        document.addEventListener('click', pick, true);
        document.addEventListener('keydown', handleKey, true);
      }
      respond({ ok: true });
    } else if (message.type === 'list-picked-blocks') {
      const prefixForPage = pagePrefix();
      respond(Object.keys(rules).filter(key => key.startsWith(prefixForPage))
        .map(key => key.slice(prefixForPage.length)).filter(selector => selectorPattern.test(selector)));
    } else if (message.type === 'remove-picked-block') {
      const key = pagePrefix() + message.selector;
      if (!rules[key]) {
        respond({ ok: false });
        return;
      }
      chrome.storage.local.remove(key).then(() => respond({ ok: true }), () => respond({ ok: false }));
      return true;
    } else if (message.type === 'undo-picked-block') {
      const last = Object.keys(rules).filter(key => key.startsWith(pagePrefix()))
        .sort((a, b) => rules[b] - rules[a])[0];
      if (!last) {
        respond({ ok: false });
        return;
      }
      chrome.storage.local.remove(last).then(() => respond({ ok: true }), () => respond({ ok: false }));
      return true;
    }
  });

  chrome.storage.local.get(null).then(items => {
    rules = Object.fromEntries(Object.entries(items).filter(([key]) => key.startsWith(prefix)));
    render();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const pickedChanges = Object.entries(changes).filter(([key]) => key.startsWith(prefix));
    if (!pickedChanges.length) return;
    for (const [key, change] of pickedChanges) {
      if (change.newValue) rules[key] = change.newValue;
      else delete rules[key];
    }
    render();
  });
  window.addEventListener('popstate', render);
  window.navigation?.addEventListener('currententrychange', render);
})();
