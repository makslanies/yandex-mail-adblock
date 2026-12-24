(() => {
  const { ruleSelector: selectorPattern, ruleCSS, ruleProtectedUI } = globalThis.ymabSelectors;
  const { buildSelector, describe } = globalThis.ymabBlocks;
  const prefix = 'picked-block:';
  const signs = {
    slot: 'рекламный слот', frame: 'рекламный iframe', link: 'рекламная ссылка',
    label: 'метка «Реклама»', none: 'не найден'
  };
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  let hovered;
  let selecting = false;
  let pickStyle;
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
    sheet.replaceSync(selectors.map(selector => ruleCSS(selector)).join('\n'));
  }

  // Своё окно вместо window.confirm/alert: не блокирует поток страницы и
  // не зависит от того, разрешает ли сайт системные диалоги. Shadow DOM
  // изолирует оформление от стилей Яндекса.
  function showDialog(message, { confirm = false } = {}) {
    return new Promise(resolve => {
      const host = document.createElement('div');
      host.setAttribute('data-ymab-dialog', '');
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <style>
          dialog { max-width: min(440px, calc(100vw - 48px)); padding: 20px; border: 0;
            border-radius: 12px; box-shadow: 0 12px 40px rgb(0 0 0 / 25%); background: #fff;
            color: #1f2328; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
          dialog::backdrop { background: rgb(0 0 0 / 35%); }
          h2 { margin: 0 0 8px; font-size: 16px; }
          p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
          .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
          button { min-height: 32px; padding: 0 14px; border: 1px solid #c9ced6; border-radius: 8px;
            background: #fff; color: inherit; font: inherit; cursor: pointer; }
          button.primary { border-color: #0e503c; background: #0e503c; color: #fff; }
          button:focus-visible { outline: 2px solid #2f6feb; outline-offset: 2px; }
        </style>
        <dialog aria-labelledby="title" aria-describedby="message">
          <h2 id="title">Яндекс без рекламы</h2>
          <p id="message"></p>
          <div class="actions">
            ${confirm ? '<button type="button" value="cancel">Отмена</button>' : ''}
            <button type="button" value="ok" class="primary">${confirm ? 'Отправить' : 'Понятно'}</button>
          </div>
        </dialog>`;
      root.querySelector('#message').textContent = message;
      const dialog = root.querySelector('dialog');
      const finish = value => {
        if (dialog.open) dialog.close();
        host.remove();
        resolve(value);
      };
      for (const button of root.querySelectorAll('button')) {
        button.addEventListener('click', () => finish(button.value === 'ok'));
      }
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        finish(false);
      });
      document.documentElement.append(host);
      dialog.showModal();
      root.querySelector('button.primary').focus();
    });
  }

  function target(event) {
    return event.target instanceof Element && event.target !== document.body &&
      document.body?.contains(event.target) ? event.target : null;
  }

  function frameAtPoint(x, y) {
    for (const frame of document.querySelectorAll('iframe, embed, object')) {
      if (!frame.isConnected) continue;
      const rect = frame.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return frame;
    }
    return null;
  }

  function pickTarget(event) {
    return frameAtPoint(event.clientX, event.clientY) || target(event);
  }

  function highlight(event) {
    const element = pickTarget(event);
    if (hovered === element) return;
    hovered?.removeAttribute('data-ymab-pick-hover');
    hovered = element;
    hovered?.setAttribute('data-ymab-pick-hover', '');
  }

  function stop() {
    selecting = false;
    hovered?.removeAttribute('data-ymab-pick-hover');
    hovered = null;
    pickStyle?.remove();
    pickStyle = null;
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
    await chrome.storage.local.set({ [key]: { ...asRecord(current), preview } });
    return { ok: true, preview };
  }

  function savedAt(rule) {
    return rule.savedAt ?? rule;
  }

  // Правила ранних версий хранятся как одно число: время сохранения.
  function asRecord(rule) {
    return typeof rule === 'number' ? { savedAt: rule } : rule;
  }

  // У правил до версии 0.18 описания нет. Скрытый блок имеет нулевой
  // размер, поэтому правило снимается на время измерения, до отрисовки.
  function savedDetails(selector) {
    const key = pagePrefix() + selector;
    if (rules[key].details) return rules[key].details;
    const element = document.querySelector(selector);
    if (!element || previewing) return null;
    previewing = key;
    render();
    try {
      return describe(element);
    } finally {
      previewing = null;
      render();
    }
  }

  async function pick(event) {
    const element = pickTarget(event);
    if (!element || !event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();

    // Письма, папки, редактор и панель действий скрывать нельзя: позиционный
    // селектор в Почте действует на всех экранах с тем же путём.
    if (element.closest(ruleProtectedUI) || element.querySelector(ruleProtectedUI)) {
      await showDialog('Этот блок входит в рабочий интерфейс или содержит видеоплеер, письма, папки либо редактор. Правило не сохранено.');
      return;
    }
    const selector = buildSelector(element);
    if (!selectorPattern.test(selector) || selector.length > 1024) return;
    const path = location.pathname;
    const key = pagePrefix() + selector;
    const timestamp = Date.now();
    const details = describe(element);
    const preview = await capturePreview(element).catch(() => null);
    if (key !== pagePrefix() + selector) return;
    try {
      let rule = { savedAt: timestamp, details, ...(preview && { preview }) };
      await chrome.storage.local.set({ [key]: rule }).catch(error => {
        if (!preview) throw error;
        rule = { savedAt: timestamp, details };
        return chrome.storage.local.set({ [key]: rule });
      });
      rules[key] = rule;
      render();
    } catch {
      await showDialog('Не удалось сохранить правило в браузере.');
      return;
    }

    if (path === location.pathname) await shareRule(selector);
  }

  async function markShared(selector) {
    const key = pagePrefix() + selector;
    const current = rules[key];
    if (!current) return;
    const next = { ...asRecord(current), sharedAt: Date.now() };
    rules[key] = next;
    await chrome.storage.local.set({ [key]: next }).catch(() => {});
  }

  async function shareRule(selector) {
    const path = location.pathname;
    if (!selectorPattern.test(selector) || !rules[pagePrefix() + selector]) return;
    const details = savedDetails(selector);
    const lines = [
      'Отправить правило на blockads.2x2.ceo? Будут отправлены только эти данные:', '',
      `Домен: ${location.hostname}`, `Путь: ${path}`, `CSS-селектор: ${selector}`
    ];
    if (details) {
      lines.push(`Тип блока: ${details.tag}`, `Размер: ${details.width}×${details.height}`,
        `Признак рекламы: ${signs[details.sign]}`);
    }
    if (!await showDialog(lines.join('\n'), { confirm: true })) return;

    const result = await chrome.runtime.sendMessage({ type: 'submit-picked-rule', path, selector, details })
      .catch(() => null);
    if (result?.ok) {
      await markShared(selector);
      await showDialog('Правило отправлено на проверку.');
    } else if (result?.status) {
      await showDialog(`Правило сохранено в браузере. Сервер вернул HTTP ${result.status}. Можно повторить отправку во вкладке «Правила».`);
    } else if (result?.invalid) {
      await showDialog('Правило сохранено в браузере. Этот путь или селектор не подходит для отправки в общий список.');
    } else {
      await showDialog('Правило сохранено в браузере. Связаться с сервером не удалось. Можно повторить отправку во вкладке «Правила».');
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
        pickStyle = document.createElement('style');
        pickStyle.setAttribute('data-ymab-picker', '');
        pickStyle.textContent = 'iframe, embed, object { pointer-events: none !important; }';
        (document.head || document.documentElement).append(pickStyle);
        document.addEventListener('pointermove', highlight, true);
        document.addEventListener('click', pick, true);
        document.addEventListener('keydown', handleKey, true);
      }
      respond({ ok: true });
    } else if (message.type === 'list-picked-blocks') {
      const prefixForPage = pagePrefix();
      const selectors = Object.keys(rules).filter(key => key.startsWith(prefixForPage))
        .map(key => key.slice(prefixForPage.length)).filter(selector => selectorPattern.test(selector));
      respond(message.includePreviews ? selectors.map(selector => {
        const rule = rules[prefixForPage + selector];
        return { selector, preview: rule.preview ?? null, sharedAt: rule.sharedAt ?? null };
      }) : selectors);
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
