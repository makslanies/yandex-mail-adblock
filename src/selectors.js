// Единый источник селекторов. Его читают content.js, picker.js,
// published-rules.js и rule-sync.js, а scripts/build-styles.cjs генерирует
// из него src/styles.css. После правок запустите npm run build:styles.
(() => {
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
  const mailPlacements = [directLine, adRail, `${rightRail} > ${rightBanners}`, alicePromo];

  // Формы: верхняя плашка РСЯ и рекламная колонка админки. Убираем
  // зарезервированную правую область только если она содержит одну колонку.
  const formsSideAd = '.SideColumnAdv:has(> button.SideColumnAdv-line[id^="yandex_rtb_"])';
  const formsPlacements = [
    '.AdminAdvLayout-ContentWithTop > .TopLineAdv:has(> .g-card > button[id^="yandex_rtb_"])',
    '.AdminAdvLayout > .AdminAdvLayout-RightSpace:has(> .SideColumnAdv:only-child > button.SideColumnAdv-line[id^="yandex_rtb_"])',
    `.AdminAdvLayout-RightSpace > ${formsSideAd}`
  ];

  // Диск: верхняя обёртка Директа в списке файлов. При переходе между
  // папками Диск пересоздаёт обёртки, но ID верхнего слота и сочетание
  // test ID контейнера с iframe Директа сохраняются. Журнал, Корзина и
  // Управление памятью: колонка целиком рекламная, если её единственная
  // панель содержит только кнопку и слот РСЯ.
  const diskRight = '#app [class*="right-column-module__rightColumn--"]';
  const diskAdPanel = '[class*="right-ad-column-module__content--"]';
  const diskAdButton = '[data-testid="right-ad-column-remove-ads"]';
  const diskPlacements = [
    '#app .top-direct-line:has(> #top-direct-line:only-child)',
    '#app #top-direct-line',
    '#app [data-testid="direct"]:has(iframe:is([data-testid="direct-iframe"], [src^="/direct.html?"]))',
    '#app iframe[data-testid="direct-iframe"][src^="/direct.html?"]',
    `${diskRight}:has(> ${diskAdPanel}:only-child > ${diskAdButton}:first-child + #right-ad-column:last-child)`,
    `${diskRight} > ${diskAdPanel} > :is(#right-ad-column, ${diskAdButton})`
  ];

  // Главная ya.ru: лента «Ритм», баннер Директа и персональные подсказки
  // Алисы под поиском. Скрываем отдельные виджеты внутри body__content.
  const homeContent = 'body > main.body__wrapper > div.body__content';
  const homePlacements = [
    `${homeContent}.body__content_feed_yes`,
    `${homeContent} > .main-home-banner__wrapper:has(.direct-close-block)`,
    `${homeContent} > .search-prompts-root:has(> .search-prompts .search-prompts__item)`,
    // Картинки (ya.ru/images): слоты Директа в просмотрщике, справа от
    // картинки и под ней. Обёртку скрываем целиком, чтобы освободить место,
    // но только если внутри действительно блок DirectInline.
    '.ImagesViewerGrid-SidebarAd:has(> .DirectInline)',
    '.ImagesViewerGrid-UnderImageAd:has(> .DirectInline)',
    // Видео (ya.ru/video): обёртка Директа в просмотрщике, например под
    // плеером. Слот внутри получает id вида video-viewer-<место>.
    '.VideoViewer-Direct:has(> [id^="video-viewer-"])'
  ];

  // Погода: верхнее размещение, вставки в прогноз, правый сайдбар,
  // нижняя витрина и оверлей. Имена CSS-модулей используются без хэшей.
  const weatherPlacements = [
    'div[class*="MainPage_topBlockWithMoney__"]:has(> div[class*="MainPage_moneyContainer__"]:only-child > article[class*="AppMoney_wrap__"])',
    'div[class*="MainPage_moneyContainer__"]:has(> article[class*="AppMoney_wrap__"]:only-child)',
    'li[class*="AppForecastMoney_wrap__"]:has(> article[class*="AppMoney_wrap__"]:only-child)',
    'div[class*="AppMoneySidebar_wrap__"]:has(> div[class*="AppMoneySidebar_container__"]:only-child)',
    'section#footer_ecom_adv:has(> article[class*="AppMoney_wrap__"]:only-child)',
    'article[class*="AppMoney_wrap__"]:has(> :is([id^="money-"], [id^="adv_R-"], [id^="yandex_rtb_"], #smartBanner))'
  ];

  // Переводчик: правая колонка с Директом. Колонку скрываем целиком, только
  // если в ней один слот #sidebar-direct; иначе скрываем только слот РСЯ.
  const translatePlacements = [
    'body > .page > .side-block:has(> #sidebar-direct:only-child)',
    '#sidebar-direct:has([id^="yandex_rtb_"])'
  ];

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

  // Рабочий интерфейс Почты: строки писем, чтение и написание, папки,
  // панель действий. Такие элементы не скрывают ни встроенные, ни
  // пользовательские, ни общие правила.
  const ruleProtectedUI = [
    "iframe.VideoPlayer-Sandbox",
    '[data-testid^="messages-list_message-"]', '[data-testid^="message-view"]',
    '[data-testid^="compose"]', '[data-testid="main-content_second-pane_container"]',
    '[data-testid^="notifications_"]', '[data-testid^="toolbar"]',
    '[data-testid^="messages-toolbar"]', '[data-testid^="left-column_regular-folder"]',
    '[data-testid^="left-column_compose"]', '[data-testid^="orb-global-bar"]',
    '[data-testid="labels-list-container"]', '[data-testid^="left-column-filter"]',
    '[data-testid="left-column_scroll-footer"]', '[data-testid="left-column_ecosystem-footer"]',
    '[role="menubar"]', '[contenteditable]', 'a[href^="#message/"]', 'a[href*="#/message/"]'
  ];
  // Встроенные правила дополнительно не трогают диалоги, уведомления и
  // формы. Для ручных правил эти границы не годятся: в слотах РСЯ бывают
  // собственные формы и диалоги.
  const protectedUI = [...ruleProtectedUI, '[role="alert"]', '[role="status"]', '[role="dialog"]', 'form'];

  // Правило начинается от body или от устойчивого атрибута. Тот же формат
  // проверяет сервер (rules_server/validation.py).
  const stableAttributes = ['data-testid', 'data-test-id', 'data-qa', 'data-auto', 'data-zone-name', 'id'];
  const step = ' > [a-z][a-z0-9-]*:nth-of-type\\([1-9][0-9]*\\)';
  const ruleSelector = new RegExp(
    `^(?:body(?:${step})+|\\[(?:${stableAttributes.join('|')})="[A-Za-z][A-Za-z0-9_-]{1,79}"\\](?:${step})*)$`);

  // Путь общего правила точный или с шаблоном модератора: * заменяет один
  // сегмент, а в конце любой остаток. Сервер: rules_server/patterns.py.
  function pathMatches(pattern, path) {
    if (!pattern.includes('*')) return pattern === path;
    const expected = pattern.split('/');
    const actual = path.split('/');
    const open = expected.at(-1) === '*';
    if (open ? actual.length < expected.length : actual.length !== expected.length) return false;
    return expected.every((segment, index) => {
      if (segment !== '*') return segment === actual[index];
      return index === expected.length - 1 || actual[index] !== '';
    });
  }

  function isYandexFamily(hostname) {
    return hostname === 'ya.ru' || hostname.endsWith('.ya.ru') ||
      /(^|\.)yandex\.(ru|by|kz|com|net|org)$/.test(hostname);
  }

  function service(location) {
    const { hostname, pathname } = location;
    if (/^mail\.yandex\.(?:ru|by|kz|com)$/.test(hostname)) return 'mail';
    if (/^disk\.yandex\.(?:ru|by|kz|com)$/.test(hostname)) return 'disk';
    if (/^forms\.yandex\.(?:ru|by|kz|com)$/.test(hostname)) return 'forms';
    if (/^translate\.yandex\.(?:ru|by|kz|com)$/.test(hostname)) return 'translate';
    if (hostname === 'ya.ru' || hostname.endsWith('.ya.ru')) return 'home';
    if (/^yandex\.(?:ru|by|kz|com|net|org)$/.test(hostname) && /^\/pogoda(?:\/|$)/.test(pathname)) return 'weather';
    if (isYandexFamily(hostname)) return 'yandex';
    return '';
  }

  // CSS для правила из выбора блока или общего списка. Правило не скрывает
  // элемент, который входит в рабочий интерфейс или содержит его.
  function ruleCSS(selector, condition = '') {
    const guard = ruleProtectedUI.join(', ');
    const scope = selector.startsWith('body') ? '> ' : '';
    return `html[data-ymab-mode="on"] ${scope}${selector}${condition}:not(:is(${guard}), :is(${guard}) *, :has(${guard})) { display: none !important; }`;
  }

  const selectors = Object.freeze({
    carousel, mailPlacements, formsPlacements, diskPlacements, homePlacements, weatherPlacements, translatePlacements,
    zones, slots, cards, labels, adText,
    protectedUI: protectedUI.join(', '), protectedList: protectedUI,
    ruleProtectedUI: ruleProtectedUI.join(', '),
    ruleSelector, stableAttributes, pathMatches, service, ruleCSS
  });
  globalThis.ymabSelectors = selectors;
  if (typeof module === 'object') module.exports = selectors;
})();
