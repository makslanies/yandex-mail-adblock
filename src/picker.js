(() => {
  const selectorPattern = /^body(?: > [a-z][a-z0-9-]*:nth-of-type\([1-9][0-9]*\))+$/;
  const prefix = 'picked-block:';
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let hovered;
  let selecting = false;
  let rules = {};
  let previewing = null;

  function pagePrefix() {
    return prefix + location.origin + location.pathname + ':';
  }

  function render() {
    const selectors = Object.keys(rules)
      .filter(key => key.startsWith(pagePrefix()) && rules[key] && key !== previewing)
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

  async function requestPreview(element) {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!element.isConnected || !element.checkVisibility({ visibilityProperty: true })) return null;
    const rect = element.getBoundingClientRect();
    const clamp = value => Math.max(0, Math.min(1, value));
    return chrome.runtime.sendMessage({
      type: 'capture-rule-preview',
      bounds: [clamp(rect.left / innerWidth), clamp(rect.top / innerHeight),
        clamp(rect.right / innerWidth), clamp(rect.bottom / innerHeight)]
    }).catch(() => null);
  }

  async function capturePreview(element) {
    let timeout;
    try {
      return await Promise.race([
        requestPreview(element),
        new Promise(resolve => { timeout = setTimeout(() => resolve(null), 1200); })
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  async function previewSavedRule(selector) {
    const key = pagePrefix() + selector;
    if (previewing || !selectorPattern.test(selector) || !rules[key]) return { ok: false };
    const element = document.querySelector(selector);
    if (!element) return { ok: false };

    previewing = key;
    render();
    let preview;
    try {
      element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      preview = await capturePreview(element);
    } finally {
      previewing = null;
      render();
    }
    const current = rules[key];
    if (!preview || !current || key !== pagePrefix() + selector) return { ok: false };
    await chrome.storage.local.set({ [key]: { savedAt: savedAt(current), preview } });
    return { ok: true, preview };
  }

  function savedAt(rule) {
    return rule.savedAt ?? rule;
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
    const timestamp = Date.now();
    const preview = await capturePreview(element).catch(() => null);
    if (key !== pagePrefix() + selector) return;
    try {
      let rule = preview ? { savedAt: timestamp, preview } : timestamp;
      await chrome.storage.local.set({ [key]: rule }).catch(error => {
        if (!preview) throw error;
        rule = timestamp;
        return chrome.storage.local.set({ [key]: rule });
      });
      rules[key] = rule;
      render();
    } catch {
      window.alert('Не удалось сохранить правило в браузере.');
      return;
    }

    if (path === location.pathname) await shareRule(selector);
  }

  async function shareRule(selector) {
    const path = location.pathname;
    if (!selectorPattern.test(selector) || !rules[pagePrefix() + selector]) return;
    if (!window.confirm(`Отправить правило на blockads.2x2.ceo? Будут отправлены домен ${location.hostname}, путь ${path} и CSS-селектор.\n\n${selector}`)) return;

    const result = await chrome.runtime.sendMessage({ type: 'submit-picked-rule', path, selector })
      .catch(() => null);
    if (result?.ok) {
      window.alert('Правило отправлено на проверку.');
    } else if (result?.status) {
      window.alert(`Правило сохранено в браузере. Сервер вернул HTTP ${result.status}. Можно повторить отправку во вкладке «Правила».`);
    } else if (result?.invalid) {
      window.alert('Правило сохранено в браузере. Этот путь или селектор не подходит для отправки в общий список.');
    } else {
      window.alert('Правило сохранено в браузере. Связаться с сервером не удалось. Можно повторить отправку во вкладке «Правила».');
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
      const selectors = Object.keys(rules).filter(key => key.startsWith(prefixForPage))
        .map(key => key.slice(prefixForPage.length)).filter(selector => selectorPattern.test(selector));
      respond(message.includePreviews ? selectors.map(selector => ({
        selector, preview: rules[prefixForPage + selector].preview ?? null
      })) : selectors);
    } else if (message.type === 'share-picked-block') {
      if (!rules[pagePrefix() + message.selector]) {
        respond({ ok: false });
        return;
      }
      respond({ ok: true });
      // Give the popup time to close so the confirmation belongs to the page.
      setTimeout(() => void shareRule(message.selector), 150);
    } else if (message.type === 'create-rule-preview') {
      previewSavedRule(message.selector).then(respond, () => respond({ ok: false }));
      return true;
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
        .sort((a, b) => savedAt(rules[b]) - savedAt(rules[a]))[0];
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
