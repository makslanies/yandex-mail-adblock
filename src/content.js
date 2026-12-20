(() => {
  const modeAttribute = 'data-ymab-mode';
  const adAttribute = 'data-ymab-ad';
  const S = globalThis.ymabSelectors;
  const service = S.service(location);
  const isYaRu = service === 'home';
  const isMail = service === 'mail';
  const { carousel, zones, slots, cards, labels, adText, protectedUI } = S;
  const diskPlacements = service === 'disk' ? S.diskPlacements.join(', ') : '';
  const knownPlacements = (isMail ? S.mailPlacements : service === 'forms' ? S.formsPlacements : []).join(', ');
  // ya.ru, Погода и Переводчик проверяются только по собственным размещениям. Почта,
  // Диск и Формы получают только свои селекторы плюс общие слоты и карточки:
  // чужие тяжёлые :has() не проверяются на каждом изменении DOM.
  const servicePlacements = isYaRu ? S.homePlacements.join(', ') :
    service === 'weather' ? S.weatherPlacements.join(', ') :
    service === 'translate' ? S.translatePlacements.join(', ') : '';
  const candidates = servicePlacements ||
    [isMail && carousel, knownPlacements, diskPlacements, slots, cards].filter(Boolean).join(', ');
  const marked = new Set();
  const counted = new WeakSet();
  // dirty: поддеревья для полного поиска; touched: узлы, у которых
  // достаточно проверить цепочку предков (изменился текст или дети).
  const dirty = new Set();
  const touched = new Set();
  let total = 0;
  let current = 0;
  let detected = 0;
  let debug = false;
  let frame = 0;
  let lastReport = '';
  let retry;

  function matchesAd(element) {
    if (!element.isConnected) return false;
    if (servicePlacements) return element.matches(servicePlacements);
    if (element.closest(protectedUI)) return false;
    // Диалоги и формы самого РСЯ внутри известного слота тоже часть рекламы.
    if (diskPlacements && element.matches(diskPlacements)) return true;
    if (element.querySelector(protectedUI)) return false;
    // Почта может держать пустую обёртку карусели даже без показа рекламы.
    if (isMail && element.matches(carousel)) return Boolean(element.childElementCount || element.textContent.trim());

    if (knownPlacements && element.matches(knownPlacements)) return true;

    const zone = element.parentElement?.closest(zones);
    if (!zone || element.matches(zones) || element.querySelector(zones)) return false;
    if (element.matches(slots)) return true;
    if (!element.matches(cards) || element.closest('[role="list"], [role="listitem"]')) return false;
    if (element.parentElement !== zone && element.parentElement.parentElement !== zone) return false;

    // Метка должна принадлежать этой карточке, а не вложенной карточке,
    // и находиться у её края (допускается один промежуточный контейнер).
    const nearbyLabels = element.querySelectorAll(':scope > *, :scope > * > *');
    return [element, ...nearbyLabels].some(label => {
      if (!label.matches(labels) || label.closest(cards) !== element) return false;
      const aria = label.getAttribute('aria-label')?.trim() ?? '';
      const text = label !== element && !label.childElementCount ? label.textContent.trim() : '';
      return adText.test(aria) || adText.test(text);
    });
  }

  function report(force = false) {
    // detected и debug входят в ключ, чтобы меню обновлялось и в режиме отладки.
    const key = `${current}/${total}/${detected}/${debug}`;
    if (!force && key === lastReport) return;
    lastReport = key;
    clearTimeout(retry);
    chrome.runtime.sendMessage({ type: 'ad-stats', current, total }).then(response => {
      if (!response?.ok && lastReport === key) retry = setTimeout(() => report(true), 1000);
    }).catch(() => {
      if (chrome.runtime.id && lastReport === key) retry = setTimeout(() => report(true), 1000);
    });
  }

  function hasDirtyAncestor(node) {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (dirty.has(parent)) return true;
    }
    return false;
  }

  function scan() {
    frame = 0;
    const pending = new Set(marked);
    // Цепочки предков у соседних изменений общие: каждый предок
    // проверяется на кандидата не больше одного раза за кадр.
    const visited = new Set();
    const checkAncestors = start => {
      for (let node = start; node && !visited.has(node); node = node.parentElement) {
        visited.add(node);
        if (node.matches(candidates)) pending.add(node);
      }
    };
    // Пакет за кадр: обходим только изменившиеся поддеревья и их
    // родителей-кандидатов. Полный поиск нужен при включении режима.
    for (const root of dirty) {
      if (!root.isConnected || hasDirtyAncestor(root)) continue;
      checkAncestors(root);
      for (const node of root.querySelectorAll(candidates)) pending.add(node);
    }
    for (const node of touched) {
      if (node.isConnected) checkAncestors(node);
    }
    dirty.clear();
    touched.clear();

    for (const node of pending) {
      if (matchesAd(node)) {
        marked.add(node);
        if (!node.hasAttribute(adAttribute)) node.setAttribute(adAttribute, '');
      } else if (marked.delete(node)) {
        node.removeAttribute(adAttribute);
      }
    }

    detected = 0;
    for (const node of marked) {
      if (node.parentElement?.closest(`[${adAttribute}]`)) continue;
      detected++;
      if (!debug && !counted.has(node)) {
        counted.add(node);
        total++;
      }
    }
    current = debug ? 0 : detected;
    report();
  }

  function scheduleScan() {
    if (!frame) frame = requestAnimationFrame(scan);
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      // Удаление может снять условие с уже помеченного блока.
      if (record.type === 'childList' && record.removedNodes.length && marked.size) scheduleScan();
      // В Почте реклама не бывает внутри писем, папок и редактора, а их
      // предки, содержащие такой интерфейс, тоже не реклама. Частые
      // изменения строк писем пропускаем без дорогих :has(). Атрибут
      // может сделать защищённым сам узел, поэтому для него смотрим с родителя.
      const guarded = record.type === 'attributes' ? target.parentElement : target;
      if (isMail && guarded?.closest(protectedUI)) continue;
      if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (node instanceof Element) dirty.add(node);
        }
        touched.add(target);
      } else if (record.type === 'characterData') {
        touched.add(target);
      } else {
        dirty.add(target);
      }
      scheduleScan();
    }
  });

  const isVideoPage = /^\/video(\/|$)/.test(location.pathname);
  function apply(settings) {
    const enabled = settings.enabled !== false
      && (!isYaRu || settings.yaRuEnabled !== false)
      && (!isVideoPage || settings.videoEnabled !== false);
    debug = enabled && settings.debug === true;
    document.documentElement.setAttribute(modeAttribute, enabled ? (debug ? 'debug' : 'on') : 'off');
    observer.disconnect();
    cancelAnimationFrame(frame);
    frame = 0;
    dirty.clear();
    touched.clear();

    if (enabled) {
      observer.observe(document.documentElement, {
        subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ['data-testid', 'data-rsya-block-id', 'data-ad-block-id', 'data-bem',
          'role', 'aria-label', 'id', 'href', 'contenteditable', 'class']
      });
      dirty.add(document.documentElement);
      scan();
    } else {
      for (const node of marked) node.removeAttribute(adAttribute);
      marked.clear();
      current = 0;
      detected = 0;
      report();
    }
  }

  let revision = 0;
  async function loadSettings() {
    const request = ++revision;
    const settings = await chrome.storage.local.get({ enabled: true, yaRuEnabled: true, videoEnabled: true, debug: false });
    if (request === revision) apply(settings);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('enabled' in changes || 'debug' in changes || 'videoEnabled' in changes || (isYaRu && 'yaRuEnabled' in changes))) {
      void loadSettings();
    }
  });
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'page-stats') respond({ current, detected, debug });
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) void loadSettings().then(() => report(true));
  });
  void loadSettings();
})();
