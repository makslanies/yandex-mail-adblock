const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { blockRulesServer } = require('./offline.cjs');
const { answerDialog } = require('./dialog.cjs');
const S = require('../src/selectors.js');

const directory = resolve(__dirname, '..');

async function launch(t, body) {
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory, ...blockRulesServer]
  });
  t.after(() => browser.close());
  await browser.route('https://yandex.ru/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body }));
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  return { worker, page: browser.pages()[0] };
}

const publish = (worker, rules) => worker.evaluate(
  rules => chrome.storage.local.set({ publishedRules: { version: 'test', rules } }), rules);

test('rule paths and selectors accept only the documented format', () => {
  for (const [pattern, path, expected] of [
    ['/realty/*', '/realty/moskva/kupit', true], ['/realty/*', '/realty/', true],
    ['/realty/*', '/realty', false], ['/realty/*', '/realtyx/a', false],
    ['/sprav/*/edit', '/sprav/1/edit', true], ['/sprav/*/edit', '/sprav/1/2/edit', false],
    ['/sprav/*/edit', '/sprav//edit', false], ['/a.b', '/axb', false], ['/', '/', true]
  ]) assert.equal(S.pathMatches(pattern, path), expected, `${pattern} ${path}`);
  for (const [selector, expected] of [
    ['body > div:nth-of-type(1)', true], ['[id="promo"]', true],
    ['[data-testid="side"] > div:nth-of-type(2)', true], ['body', false],
    ['[class="promo"]', false], ['[id="a"], body', false], ['[id="a"] div', false]
  ]) assert.equal(S.ruleSelector.test(selector), expected, selector);
});

test('shared rules follow path patterns and check ads before hiding', { timeout: 30000 }, async t => {
  const { worker, page } = await launch(t, `
    <main><section data-testid="promo-slot"><span>Реклама</span><p>Ad text</p></section>
    <section data-testid="useful"><p>Useful block</p></section>
    <section data-testid="late"><p>Loading</p></section></main>`);
  const rule = (name, adOnly) => ({ host: 'yandex.ru', path: '/realty/*', selector: `[data-testid="${name}"]`, adOnly });
  await publish(worker, [rule('promo-slot', true), rule('useful', true), rule('late', true)]);
  await page.goto('https://yandex.ru/realty/moskva/kupit');
  const block = name => page.locator(`[data-testid="${name}"]`);
  await block('promo-slot').waitFor({ state: 'hidden' });
  assert.equal(await block('useful').isVisible(), true);
  assert.equal(await block('late').isVisible(), true);

  // Реклама загрузилась позже, затем сайт занял это место своим блоком.
  await block('late').evaluate(node => { node.innerHTML = '<div id="yandex_rtb_R-A-1"></div>'; });
  await block('late').waitFor({ state: 'hidden' });
  await block('late').evaluate(node => { node.innerHTML = '<p>Useful again</p>'; });
  await block('late').waitFor({ state: 'visible' });

  // Правило без проверки скрывает блок всегда, другой раздел не затронут.
  await publish(worker, [rule('useful', false)]);
  await block('useful').waitFor({ state: 'hidden' });
  await block('promo-slot').waitFor({ state: 'visible' });
  await page.goto('https://yandex.ru/maps/moskva');
  await page.waitForSelector('html[data-ymab-mode=on]');
  assert.equal(await block('useful').isVisible(), true);
});

test('picker anchors rules to stable attributes and describes the block', { timeout: 30000 }, async t => {
  const { worker, page } = await launch(t, `
    <main id="app-12345"><aside data-testid="side"><div>Menu</div>
      <div id="u8f3a1c9d"><a href="https://yabs.yandex.ru/count/1" style="display:block;width:300px;height:100px">Buy</a></div>
    </aside><div data-testid="row">One</div><div data-testid="row">Two</div></main>`);
  await page.goto('https://yandex.ru/realty/a');
  await page.waitForSelector('html[data-ymab-mode=on]');
  const pick = async locator => {
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return chrome.tabs.sendMessage(tab.id, { type: 'start-block-picker' });
    });
    await locator.click();
    return answerDialog(page, 'Отмена', 'blockads.2x2.ceo');
  };
  const link = page.getByText('Buy');
  const text = await pick(link);
  // Сгенерированный id пропущен, опорой стал data-testid.
  assert.match(text, /CSS-селектор: \[data-testid="side"\] > div:nth-of-type\(2\) > a:nth-of-type\(1\)\n/);
  assert.match(text, /Тип блока: a\nРазмер: 300×100\nПризнак рекламы: рекламная ссылка/);
  await link.waitFor({ state: 'hidden' });
  await page.reload();
  await link.waitFor({ state: 'hidden' });
  // Неуникальный атрибут и id с номером не подходят.
  assert.match(await pick(page.getByText('Two')), /CSS-селектор: body > main:nth-of-type\(1\) > div:nth-of-type\(2\)\n/);
});
