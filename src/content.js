(() => {
  const modeAttribute = 'data-ymab-mode';
  const adAttribute = 'data-ymab-ad';
  const isYaRu = location.hostname === 'ya.ru';
  const isWeather = location.hostname === 'yandex.ru' && /^\/pogoda(?:\/|$)/.test(location.pathname);

  // Левая колонка: точный слот карусели из DOM Почты. Родительская
  // колонка содержит папки и кнопки, поэтому помечаем только сам слот.
  const carousel = '[data-testid="left-column"] > [data-testid="aside_container"] > div[data-testid="aside_promo_carousel_banner"]';

  // Шапка над панелью действий: собственная обёртка Директа и точка
  // монтирования РСЯ. Содержимое объявления может быть недоступно из DOM.
  const directLine = '[data-testid="content-header_container"] > .DirectLine:has(> #js-messages-direct)';
  // Правая колонка: сворачиваем весь рекламный рельс только при известной
  // структуре из двух детей: ссылки отключения рекламы и блока РСЯ.
  const rightRail = '#js-mail-layout .RightColumnRoot.js-scroller-right';
  const rightBanners = '.BannersBlock:has(> #js-main-rtb)';
  const adRail = `${rightRail}:has(> .BannersBlock:nth-child(2):last-child > #js-main-rtb):has(> div:first-child > a[class*="DisableAdsButton__button--"]:only-child)`;
  // Плавающая кнопка Алисы: скрываем только предложение подключить услугу.
  const alicePromo = '[data-testid="floating-buttons"] > #js-neuroexpert-button:has(> button[class*="NeuroexpertButton-m__promo--"] [class*="NeuroexpertButton-m__promoText--"])';
  // Диск: верхняя обёртка Директа в списке файлов. Скрываем обёртку
  // вместе с отведённым ей местом. Внутренние классы креатива меняются.
  const diskBanner = '#app .top-direct-line';
  // При переходе между папками Диск пересоздаёт обёртки. ID верхнего
  // слота и сочетание test ID контейнера с iframe Директа сохраняются.
  const diskDirect = '[data-testid="direct"]:has(iframe:is([data-testid="direct-iframe"], [src^="/direct.html?"]))';
  // Журнал, Корзина и Управление памятью: колонка целиком рекламная,
  // если её единственная панель содержит только кнопку и слот РСЯ.
  const diskRight = '#app [class*="right-column-module__rightColumn--"]';
  const diskAdPanel = '[class*="right-ad-column-module__content--"]';
  const diskAdButton = '[data-testid="right-ad-column-remove-ads"]';
  const diskPlacements = [
    `${diskBanner}:has(> #top-direct-line:only-child)`, '#app #top-direct-line',
    `#app ${diskDirect}`, '#app iframe[data-testid="direct-iframe"][src^="/direct.html?"]',
    `${diskRight}:has(> ${diskAdPanel}:only-child > ${diskAdButton}:first-child + #right-ad-column:last-child)`,
    `${diskRight} > ${diskAdPanel} > :is(#right-ad-column, ${diskAdButton})`
  ].join(', ');
  // Формы: верхняя плашка РСЯ и рекламная колонка админки. Убираем
  // зарезервированную правую область только если она содержит одну колонку.
  const formsTop = '.AdminAdvLayout-ContentWithTop > .TopLineAdv:has(> .g-card > button[id^="yandex_rtb_"])';
  const formsSideAd = '.SideColumnAdv:has(> button.SideColumnAdv-line[id^="yandex_rtb_"])';
  const formsSide = '.AdminAdvLayout > .AdminAdvLayout-RightSpace:has(> .SideColumnAdv:only-child > button.SideColumnAdv-line[id^="yandex_rtb_"])';
  const knownPlacements = [
    directLine, adRail, `${rightRail} > ${rightBanners}`, alicePromo,
    formsTop, formsSide, `.AdminAdvLayout-RightSpace > ${formsSideAd}`
  ].join(', ');

  // Шапка списка, верхние уровни списка и боковые колонки: узкие зоны
  // для рекламных карточек. Список с role=list исключён из поиска меток,
  // чтобы тема письма «Реклама» или «Промо» не стала основанием для скрытия.
  const zones = [
    '[data-testid="content-header_container"]',
    '[data-testid="messages-list_scroller_container"]',
    '[data-testid="messages-list_container"]:not([role="list"])',
    '[data-testid="aside_container"]',
    '[data-testid="right-column"]', rightRail,
    '#js-mail-layout-content aside[role="complementary"]'
  ].join(', ');

  // Явные слоты РСЯ и рекламные data-testid/data-bem внутри зон выше.
  // Это кандидаты; общие контейнеры с письмами и панелями отсекаются ниже.
  const slots = [
    'div[data-rsya-block-id]', 'div[data-ad-block-id]',
    'div[data-bem~="advertisement"]', 'div[data-bem~="direct-banner"]',
    '[data-testid="messages-list_ad-banner"]', '[data-testid="content-header_ad-banner"]',
    '[data-testid="left-column_ad-banner"]', '[data-testid="right-column_ad-banner"]'
  ].join(', ');

  // Текстовое правило работает только внутри ограниченной карточки и
  // читает короткие метки либо aria-label, без поиска подстрок в письмах.
  const cards = ':is(div, section, article)[role="group"], [role="banner"], article, [data-testid="promo-card"]';
  const labels = 'span, small, [aria-label], [data-testid="ad-label"]';
  const adText = /^(реклама|промо|яндекс\s*директ|yandex\s*direct)(?:\s*[·•]\s*\d{1,2}\+)?$/iu;

  // Эти DOM-границы защищают строки писем, чтение/написание, папки,
  // панель действий и уведомления. Проверяем и предков, и содержимое
  // кандидата: реклама может быть вложена в более широкую обёртку.
  const protectedUI = [
    '[data-testid^="messages-list_message-"]', '[data-testid^="message-view"]',
    '[data-testid^="compose"]', '[data-testid="main-content_second-pane_container"]',
    '[data-testid^="notifications_"]', '[data-testid^="toolbar"]',
    '[data-testid^="messages-toolbar"]', '[data-testid^="left-column_regular-folder"]',
    '[data-testid^="left-column_compose"]', '[data-testid^="orb-global-bar"]',
    '[data-testid="labels-list-container"]', '[data-testid^="left-column-filter"]',
    '[data-testid="left-column_scroll-footer"]', '[data-testid="left-column_ecosystem-footer"]',
    '[role="menubar"]', '[role="alert"]', '[role="status"]', '[role="dialog"]',
    '[contenteditable]', 'form', 'a[href^="#message/"]', 'a[href*="#/message/"]'
  ].join(', ');

  // Главная ya.ru: лента «Ритм», баннер Директа и персональные подсказки
  // Алисы под поиском. Скрываем отдельные виджеты внутри body__content.
  const homeContent = 'body > main.body__wrapper > div.body__content';
  const homePlacements = [
    `${homeContent}.body__content_feed_yes`,
    `${homeContent} > .main-home-banner__wrapper:has(.direct-close-block)`,
    `${homeContent} > .search-prompts-root:has(> .search-prompts .search-prompts__item)`
  ].join(', ');
  // Погода: верхнее размещение, вставки в прогноз, правый сайдбар,
  // нижняя витрина и оверлей. Имена CSS-модулей используются без хэшей.
  const weatherPlacements = [
    'div[class*="MainPage_topBlockWithMoney__"]:has(> div[class*="MainPage_moneyContainer__"]:only-child > article[class*="AppMoney_wrap__"])',
    'div[class*="MainPage_moneyContainer__"]:has(> article[class*="AppMoney_wrap__"]:only-child)',
    'li[class*="AppForecastMoney_wrap__"]:has(> article[class*="AppMoney_wrap__"]:only-child)',
    'div[class*="AppMoneySidebar_wrap__"]:has(> div[class*="AppMoneySidebar_container__"]:only-child)',
    'section#footer_ecom_adv:has(> article[class*="AppMoney_wrap__"]:only-child)',
    'article[class*="AppMoney_wrap__"]:has(> :is([id^="money-"], [id^="adv_R-"], [id^="yandex_rtb_"], #smartBanner))'
  ].join(', ');
  const servicePlacements = isYaRu ? homePlacements : isWeather ? weatherPlacements : '';
  const candidates = servicePlacements || [carousel, knownPlacements, diskPlacements, slots, cards].join(', ');
  const marked = new Set();
  const counted = new WeakSet();
  const dirty = new Set();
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
    if (element.matches(diskPlacements)) return true;
    if (element.querySelector(protectedUI)) return false;
    // Почта может держать пустую обёртку карусели даже без показа рекламы.
    if (element.matches(carousel)) return Boolean(element.childElementCount || element.textContent.trim());

    if (element.matches(knownPlacements)) return true;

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
    const key = `${current}/${total}`;
    if (!force && key === lastReport) return;
    lastReport = key;
    clearTimeout(retry);
    chrome.runtime.sendMessage({ type: 'ad-stats', current, total }).then(response => {
      if (!response?.ok && lastReport === key) retry = setTimeout(() => report(true), 1000);
    }).catch(() => {
      if (chrome.runtime.id && lastReport === key) retry = setTimeout(() => report(true), 1000);
    });
  }

  function scan() {
    frame = 0;
    const pending = new Set(marked);
    // Пакет за кадр: обходим только изменившиеся поддеревья и их
    // родителей-кандидатов. Полный поиск нужен при включении режима.
    for (const root of dirty) {
      if (!root.isConnected) continue;
      for (let node = root; node; node = node.parentElement) {
        if (node.matches(candidates)) pending.add(node);
      }
      for (const node of root.querySelectorAll(candidates)) pending.add(node);
    }
    dirty.clear();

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

  function queue(root) {
    if (!(root instanceof Element)) return;
    for (const node of dirty) {
      if (node.contains(root)) return;
      if (root.contains(node)) dirty.delete(node);
    }
    dirty.add(root);
    scheduleScan();
  }

  function scheduleScan() {
    if (!frame) frame = requestAnimationFrame(scan);
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (record.type === 'childList') {
        // Добавленные ветви проверяем отдельно. При удалении проверяем
        // ближайшую карточку и пересчитываем уже помеченные элементы.
        for (const node of record.addedNodes) queue(node);
        const parentCandidate = target?.closest(candidates);
        if (parentCandidate) queue(parentCandidate);
        if (record.removedNodes.length && marked.size) scheduleScan();
      } else {
        queue(target);
      }
    }
  });

  function apply(settings) {
    const enabled = settings.enabled !== false && (!isYaRu || settings.yaRuEnabled !== false);
    debug = enabled && settings.debug === true;
    document.documentElement.setAttribute(modeAttribute, enabled ? (debug ? 'debug' : 'on') : 'off');
    observer.disconnect();
    cancelAnimationFrame(frame);
    frame = 0;
    dirty.clear();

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
    const settings = await chrome.storage.local.get({ enabled: true, yaRuEnabled: true, debug: false });
    if (request === revision) apply(settings);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('enabled' in changes || 'debug' in changes || (isYaRu && 'yaRuEnabled' in changes))) {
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
