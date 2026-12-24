const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { blockRulesServer } = require('./offline.cjs');

const directory = resolve(__dirname, '..');
const storeURL = 'https://chromewebstore.google.com/detail/cdcpmpkncadmfbpndnpndkljhdoefmmm/reviews';

test('review prompt appears after 100 blocks, can be snoozed and stops after a visit', { timeout: 30000 }, async t => {
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory, ...blockRulesServer]
  });
  t.after(() => browser.close());
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await browser.route('https://ya.ru/**', route => route.fulfill({ contentType: 'text/html', body: '<main>ya</main>' }));
  const site = browser.pages()[0];
  await site.goto('https://ya.ru/');
  await site.waitForSelector('html[data-ymab-mode=on]');
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  const popup = await browser.newPage();
  await popup.addInitScript(tabId => {
    chrome.tabs.query = async () => [await chrome.tabs.get(tabId)];
    // Новая вкладка ушла бы в сеть, поэтому запоминаем только адрес.
    chrome.tabs.create = async ({ url }) => { globalThis.openedURL = url; };
  }, tabId);
  await popup.setViewportSize({ width: 350, height: 600 });
  const open = async state => {
    await worker.evaluate(async state => {
      await chrome.storage.local.remove('reviewPrompt');
      await chrome.storage.local.set(state);
    }, state);
    await popup.goto(new URL('/src/popup/popup.html', worker.url()).href);
    await popup.locator('#current', { hasText: /\d/ }).waitFor();
    // Скрытое по умолчанию предложение читает хранилище один раз при открытии.
    await popup.evaluate(() => renderReviewPrompt());
  };
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get('reviewPrompt')).reviewPrompt);
  const prompt = popup.locator('#review-prompt');
  const counters = lifetime => ({ counters: { lifetime, tabs: {} } });

  await open(counters(99));
  assert.equal(await prompt.isVisible(), false);
  await open(counters(100));
  assert.equal(await prompt.isVisible(), true);
  // Chrome ограничивает высоту меню 600 пикселями.
  // Системный шрифт зависит от ОС, поэтому проверяем и широкий.
  for (const font of ['system-ui', 'Verdana, "DejaVu Sans", sans-serif']) {
    const height = await popup.evaluate(font => {
      document.documentElement.style.fontFamily = font;
      return document.querySelector('main').getBoundingClientRect().height;
    }, font);
    assert.ok(height <= 600, `popup height is ${height} with ${font}`);
  }

  // Пока меню сообщает о проблеме, предложения нет.
  await popup.evaluate(() => { document.querySelector('#status').hidden = false; });
  assert.equal(await prompt.isVisible(), false);
  await popup.evaluate(() => { document.querySelector('#status').hidden = true; });

  await prompt.getByRole('button', { name: 'Не сейчас' }).click();
  assert.equal(await prompt.isVisible(), false);
  const { snoozedUntil } = await stored();
  assert.ok(Math.abs(snoozedUntil - Date.now() - 30 * 86400000) < 60000);
  await open({ ...counters(500), reviewPrompt: { snoozedUntil } });
  assert.equal(await prompt.isVisible(), false);

  await open({ ...counters(500), reviewPrompt: { snoozedUntil: Date.now() - 1 } });
  assert.equal(await prompt.isVisible(), true);
  await prompt.getByRole('link', { name: 'Оставить отзыв' }).click();
  await popup.waitForFunction(url => globalThis.openedURL === url, storeURL);
  assert.deepEqual(await stored(), { done: true });
  await open({ ...counters(500), reviewPrompt: { done: true } });
  assert.equal(await prompt.isVisible(), false);
});
