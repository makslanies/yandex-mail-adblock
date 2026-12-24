const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { blockRulesServer } = require('./offline.cjs');
const { answerDialog } = require('./dialog.cjs');

const directory = resolve(__dirname, '..');

// Упрощённая копия DOM Почты: реклама в каждой известной зоне и письма,
// в теме которых есть слово «Реклама».
const mailPage = `
<div id="js-mail-layout">
  <div data-testid="left-column">
    <div data-testid="aside_container">
      <div data-testid="aside_promo_carousel_banner"><a href="#promo">Promo carousel</a></div>
      <div data-testid="left-column_regular-folder-inbox">Входящие</div>
    </div>
  </div>
  <div data-testid="content-header_container">
    <div class="DirectLine"><div id="js-messages-direct">Direct line</div></div>
  </div>
  <div data-testid="messages-list_scroller_container">
    <div data-testid="messages-list_ad-banner">List banner</div>
    <article><span>Реклама</span><p>Card ad</p></article>
    <div data-testid="messages-list_container" role="list">
      <div role="listitem" data-testid="messages-list_message-1">
        <article role="group"><span>Реклама</span><a href="#message/1">Letter about ads</a></article>
      </div>
    </div>
  </div>
  <div class="RightColumnRoot js-scroller-right">
    <div><a class="DisableAdsButton__button--x" href="#disable">Отключить рекламу</a></div>
    <div class="BannersBlock"><div id="js-main-rtb">Right ad</div></div>
  </div>
</div>`;

async function launch(t) {
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory, ...blockRulesServer]
  });
  t.after(() => browser.close());
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const page = browser.pages()[0];
  const stats = () => worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return chrome.tabs.sendMessage(tab.id, { type: 'page-stats' }, { frameId: 0 });
  });
  const settings = values => worker.evaluate(values => chrome.storage.local.set(values), values);
  return { browser, worker, page, stats, settings };
}

async function waitFor(check, message) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail(message);
}

test('Mail hides ad placements, keeps letters and counts blocks', { timeout: 30000 }, async t => {
  const { browser, worker, page, stats, settings } = await launch(t);
  await browser.route('https://mail.yandex.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: mailPage }));
  await page.goto('https://mail.yandex.ru/');
  await page.waitForSelector('html[data-ymab-mode=on]');

  const hidden = ['[data-testid="aside_promo_carousel_banner"]', '.DirectLine',
    '[data-testid="messages-list_ad-banner"]', 'text=Card ad', '.RightColumnRoot'];
  for (const selector of hidden) await page.locator(selector).waitFor({ state: 'hidden' });
  assert.equal(await page.getByText('Входящие').isVisible(), true);
  assert.equal(await page.getByText('Letter about ads').isVisible(), true);
  await waitFor(async () => (await stats()).current === 5, 'Mail should count five outer ad blocks');

  // Новые письма и новая реклама после загрузки.
  await page.evaluate(() => {
    const list = document.querySelector('[role="list"]');
    list.insertAdjacentHTML('beforeend', `<div role="listitem" data-testid="messages-list_message-2">
      <article role="group"><span>Промо</span><a href="#message/2">Second letter</a></article></div>`);
    document.querySelector('[data-testid="messages-list_scroller_container"]')
      .insertAdjacentHTML('afterbegin', '<div data-rsya-block-id="R-1">Late ad</div>');
  });
  await page.getByText('Late ad').waitFor({ state: 'hidden' });
  assert.equal(await page.getByText('Second letter').isVisible(), true);
  await waitFor(async () => (await stats()).current === 6, 'Late ad should be counted');

  // Текст метки появляется позже карточки.
  await page.evaluate(() => {
    document.querySelector('[data-testid="messages-list_scroller_container"]')
      .insertAdjacentHTML('afterbegin', '<article id="late-card"><span></span><p>Late card</p></article>');
  });
  await page.waitForTimeout(100);
  assert.equal(await page.getByText('Late card').isVisible(), true);
  await page.evaluate(() => { document.querySelector('#late-card span').textContent = 'Реклама'; });
  await page.getByText('Late card').waitFor({ state: 'hidden' });

  // Фоновый скрипт сохраняет счётчик после отчёта страницы.
  await waitFor(() => worker.evaluate(async () =>
    (await chrome.storage.local.get('counters')).counters.lifetime >= 7), 'lifetime counter should reach 7');

  // Меню обновляет счётчик по сообщению страницы, без опроса.
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  const popup = await browser.newPage();
  await popup.addInitScript(tabId => {
    chrome.tabs.query = async () => [await chrome.tabs.get(tabId)];
  }, tabId);
  await popup.goto(new URL('/src/popup/popup.html', worker.url()).href);
  await popup.locator('#current', { hasText: /^7$/ }).waitFor();
  await page.evaluate(() => document.querySelector('[data-testid="messages-list_scroller_container"]')
    .insertAdjacentHTML('afterbegin', '<div data-ad-block-id="R-2">Another ad</div>'));
  await popup.locator('#current', { hasText: /^8$/ }).waitFor({ timeout: 3000 });
  await popup.close();

  // Отладка показывает рекламу с рамкой и сообщает число найденного.
  await settings({ debug: true });
  await page.waitForSelector('html[data-ymab-mode=debug]');
  await page.getByText('Card ad').waitFor();
  assert.equal(await page.locator('.DirectLine').getAttribute('data-ymab-ad'), '');
  const debugStats = await stats();
  assert.equal(debugStats.debug, true);
  assert.equal(debugStats.current, 0);
  assert.equal(debugStats.detected, 8);

  await settings({ debug: false, enabled: false });
  await page.waitForSelector('html[data-ymab-mode=off]');
  await page.getByText('Card ad').waitFor();
  assert.equal(await page.locator('[data-ymab-ad]').count(), 0);
});

test('Mail rules never hide letters, folders or the editor', { timeout: 30000 }, async t => {
  const { browser, worker, page, settings } = await launch(t);
  await browser.route('https://mail.yandex.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: mailPage }));
  // Позиционные селекторы: шапка без писем и список с письмами.
  const header = 'body > div:nth-of-type(1) > div:nth-of-type(2)';
  const list = 'body > div:nth-of-type(1) > div:nth-of-type(3)';
  await settings({
    publishedRules: { version: 'test', rules: [{ host: 'mail.yandex.ru', path: '/', selector: header }] },
    ['picked-block:https://mail.yandex.ru/:' + list]: Date.now()
  });
  await page.goto('https://mail.yandex.ru/');
  await page.waitForSelector('html[data-ymab-mode=on]');
  await page.locator('[data-testid="content-header_container"]').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('[data-testid="messages-list_scroller_container"]').isVisible(), true);
  assert.equal(await page.getByText('Letter about ads').isVisible(), true);

  // Выбор блока отказывается сохранять письмо.
  const started = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return chrome.tabs.sendMessage(tab.id, { type: 'start-block-picker' }, { frameId: 0 });
  });
  assert.deepEqual(started, { ok: true });
  await page.getByText('Letter about ads').click();
  assert.match(await answerDialog(page, 'Понятно'), /Правило не сохранено/);
  const keys = await worker.evaluate(async () => Object.keys(await chrome.storage.local.get(null)));
  assert.deepEqual(keys.filter(key => key.startsWith('picked-block:')), ['picked-block:https://mail.yandex.ru/:' + list]);
  assert.equal(await page.getByText('Letter about ads').isVisible(), true);
});

test('ya.ru, Weather, Translate and Forms hide their placements', { timeout: 30000 }, async t => {
  const { browser, page, settings } = await launch(t);
  await browser.route('https://ya.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <main class="body__wrapper"><div class="body__content">
      <form><input aria-label="Поиск"></form>
      <div class="main-home-banner__wrapper"><div class="direct-close-block"></div>Home banner</div>
      <div class="search-prompts-root"><div class="search-prompts"><div class="search-prompts__item">Alice prompt</div></div></div>
    </div></main>` }));
  await browser.route('https://yandex.ru/pogoda**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <ul>
      <li class="AppForecastMoney_wrap__a1"><article class="AppMoney_wrap__b2"><div id="adv_R-1">Forecast ad</div></article></li>
      <li>Завтра +3</li>
    </ul>` }));
  await browser.route('https://forms.yandex.ru/admin**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <div class="AdminAdvLayout">
      <div class="AdminAdvLayout-ContentWithTop">
        <div class="TopLineAdv"><div class="g-card"><button id="yandex_rtb_1">Top ad</button></div></div>
        <form><button>Создать форму</button></form>
      </div>
      <div class="AdminAdvLayout-RightSpace"><div class="SideColumnAdv"><button class="SideColumnAdv-line" id="yandex_rtb_2">Side ad</button></div></div>
    </div>` }));

  await page.goto('https://ya.ru/');
  await page.waitForSelector('html[data-ymab-mode=on]');
  await page.getByText('Home banner').waitFor({ state: 'hidden' });
  await page.getByText('Alice prompt').waitFor({ state: 'hidden' });
  assert.equal(await page.getByRole('textbox', { name: 'Поиск' }).isVisible(), true);
  await settings({ yaRuEnabled: false });
  await page.waitForSelector('html[data-ymab-mode=off]');
  await page.getByText('Home banner').waitFor();
  await settings({ yaRuEnabled: true });

  // Просмотрщик Картинок: реклама справа и под картинкой.
  await browser.route('https://ya.ru/images/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <div class="Modal Modal_visible"><div role="dialog">
      <div class="GridJustifier-Card"><div>
        <img alt="Картинка" width="100" height="100">
        <div class="ImagesViewerGrid-SidebarAd"><div class="DirectInline DirectInline_filled">
          <div class="DirectInlineContainer" id="viewer-grid-sidebar">Sidebar ad</div></div></div>
        <div class="ImagesViewerGrid-UnderImageAd"><div class="DirectInline DirectInline_filled">
          <div id="viewer-grid-under-image">Under image ad</div></div></div>
        <div class="ImagesViewerGrid-Sidebar">Похожие картинки</div>
      </div></div>
    </div></div>` }));
  await page.goto('https://ya.ru/images/search?text=cat');
  await page.waitForSelector('html[data-ymab-mode=on]');
  await page.getByText('Sidebar ad').waitFor({ state: 'hidden' });
  await page.getByText('Under image ad').waitFor({ state: 'hidden' });
  assert.equal(await page.getByText('Похожие картинки').isVisible(), true);
  assert.equal(await page.getByRole('img', { name: 'Картинка' }).isVisible(), true);

  // Просмотрщик Видео: реклама под плеером.
  await browser.route('https://ya.ru/video/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <div class="UniApp"><div class="Modal Modal_visible"><div role="dialog">
      <div class="VideoViewer-Layout"><div class="VideoViewer-Block VideoViewer-LayoutMain">
        <div class="VideoViewer-Player">Плеер</div>
        <div class="VideoViewer-Direct VideoViewer-Direct_placement_under-player">
          <div id="video-viewer-under-player"><div class="csr-uniq3">Under player ad</div></div></div>
        <div class="VideoViewer-Title">Название видео</div>
      </div></div>
    </div></div></div>` }));
  await page.goto('https://ya.ru/video/preview/1');
  await page.waitForSelector('html[data-ymab-mode=on]');
  await page.locator('.VideoViewer-Direct').waitFor({ state: 'hidden' });
  assert.equal(await page.getByText('Плеер').isVisible(), true);
  assert.equal(await page.getByText('Название видео').isVisible(), true);

  await browser.route('https://yandex.ru/medicine**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <div class="MedicineAppHomeLayout">
      <div class="MedicineAppHomeLayout-Content">
        <div id="adfox__R_4_"><div id="af-2453025962">
          <iframe id="id6424" style="width:300px;height:250px"></iframe>
        </div></div>
        <div class="MedicineContent">Записаться к врачу</div>
      </div>
    </div>` }));
  await page.goto('https://yandex.ru/medicine');
  await page.waitForSelector('html[data-ymab-mode=on]');
  assert.equal(await page.getByText('Записаться к врачу').isVisible(), true);

  await page.goto('https://yandex.ru/pogoda/moscow');
  await page.waitForSelector('html[data-ymab-mode=on]');
  await page.locator('li[class^="AppForecastMoney"]').waitFor({ state: 'hidden' });
  assert.equal(await page.getByText('Завтра +3').isVisible(), true);

  await browser.route('https://translate.yandex.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <div class="page page_vertical-menu">
      <main><textarea aria-label="Текст для перевода"></textarea></main>
      <div class="side-block"><div id="sidebar-direct"><div><div>
        <div id="yandex_rtb_R-I-2147964-21">Translate ad</div>
        <button aria-label="Скрыть рекламу">×</button>
      </div></div></div></div>
    </div>` }));
  await page.goto('https://translate.yandex.ru/');
  await page.waitForSelector('html[data-ymab-mode=on]');
  await page.locator('.side-block').waitFor({ state: 'hidden' });
  assert.equal(await page.getByRole('textbox', { name: 'Текст для перевода' }).isVisible(), true);

  await page.goto('https://forms.yandex.ru/admin/');
  await page.waitForSelector('html[data-ymab-mode=on]');
  await page.getByText('Top ad').waitFor({ state: 'hidden' });
  await page.locator('.AdminAdvLayout-RightSpace').waitFor({ state: 'hidden' });
  assert.equal(await page.getByRole('button', { name: 'Создать форму' }).isVisible(), true);
});
