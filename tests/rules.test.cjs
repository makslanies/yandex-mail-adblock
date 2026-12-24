const assert = require('node:assert/strict');
const { cp, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { blockRulesServer } = require('./offline.cjs');
const { startServer } = require('./local-server.cjs');
const { answerDialog } = require('./dialog.cjs');

const root = resolve(__dirname, '..');
const rule = { host: 'ya.ru', path: '/', selector: 'body > main:nth-of-type(1) > div:nth-of-type(2)' };

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'adblock-test-'));
  const server = await startServer();
  t.after(async () => {
    await server.stop();
    await rm(directory, { recursive: true });
  });
  return { directory, server };
}

test('picker hides, persists and undoes blocks, sending only confirmed rules', { timeout: 30000 }, async t => {
  const { directory, server } = await setup(t);
  await cp(join(root, 'src'), join(directory, 'src'), { recursive: true });
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest));
  const background = join(directory, 'src/rule-sync.js');
  const source = await readFile(background, 'utf8');
  assert.ok(source.includes('https://blockads.2x2.ceo/rules'));
  await writeFile(background, source.replace('https://blockads.2x2.ceo/rules', server.url));

  const launch = () => chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory, ...blockRulesServer]
  });
  const browser = await launch();
  try {
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    const page = browser.pages()[0];
    // Набор доменов совпадает с сервером: правила с Переводчика тоже отправляются.
    assert.equal(await worker.evaluate(() => validRule({
      host: 'translate.yandex.ru', path: '/', selector: 'body > div:nth-of-type(1)'
    })), true);
    assert.equal(await worker.evaluate(() => validRule({
      host: 'example.com', path: '/', selector: 'body > div:nth-of-type(1)'
    })), false);
    await browser.route('https://ya.ru/', route => route.fulfill({
      contentType: 'text/html',
      body: '<main><div>First ad</div><div>Second ad</div></main>'
    }));
    await page.goto('https://ya.ru/');
    await page.waitForSelector('html[data-ymab-mode=on]');
    const command = message => worker.evaluate(async message => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return chrome.tabs.sendMessage(tab.id, typeof message === 'string' ? { type: message } : message);
    }, message);
    const blocks = page.locator('main > div');

    await command('start-block-picker');
    await blocks.first().hover();
    await page.keyboard.press('Escape');
    assert.equal(await blocks.first().getAttribute('data-ymab-pick-hover'), null);
    assert.equal(await blocks.first().isVisible(), true);

    for (const [index, confirmed] of [[0, false], [1, true]]) {
      assert.deepEqual(await command('start-block-picker'), { ok: true });
      await page.mouse.move(0, 0);
      const block = blocks.nth(index);
      await block.hover();
      assert.equal(await block.getAttribute('data-ymab-pick-hover'), '');
      await block.click();
      assert.match(await answerDialog(page, confirmed ? 'Отправить' : 'Отмена', 'blockads.2x2.ceo'), /blockads\.2x2\.ceo/);
      if (confirmed) await answerDialog(page, 'Понятно', 'отправлено на проверку');
      await block.waitFor({ state: 'hidden' });
      if (!confirmed) assert.deepEqual(server.requests, []);
    }

    for (let attempt = 0; attempt < 30 && server.requests.length === 0; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(server.requests.length, 1);
    assert.equal(server.requests[0].path, '/rules');
    const { details, ...submitted } = JSON.parse(server.requests[0].body);
    assert.deepEqual(submitted, rule);
    assert.deepEqual({ tag: details.tag, sign: details.sign }, { tag: 'div', sign: 'none' });
    assert.ok(details.width > 0 && details.height > 0);
    await page.reload();
    await blocks.first().waitFor({ state: 'hidden' });
    await blocks.last().waitFor({ state: 'hidden' });
    assert.deepEqual(await command('undo-picked-block'), { ok: true });
    await blocks.last().waitFor({ state: 'visible' });
    assert.equal(await blocks.first().isVisible(), false);
    const saved = await command('list-picked-blocks');
    assert.equal(saved.length, 1);
    for (const [status, notice] of [[503, /HTTP 503/], [201, /отправлено на проверку/]]) {
      server.state.submissionStatus = status;
      assert.deepEqual(await command({ type: 'share-picked-block', selector: saved[0] }), { ok: true });
      await answerDialog(page, 'Отправить', 'blockads.2x2.ceo');
      assert.match(await answerDialog(page, 'Понятно', notice), notice);
      assert.equal(await blocks.first().isVisible(), false);
    }
    assert.equal(server.requests.length, 3);
    assert.deepEqual(await command({ type: 'remove-picked-block', selector: saved[0] }), { ok: true });
    await blocks.first().waitFor({ state: 'visible' });
  } finally {
    await browser.close();
  }

  const second = await launch();
  try {
    const worker = second.serviceWorkers()[0] || await second.waitForEvent('serviceworker');
    const page = second.pages()[0];
    await second.route('https://ya.ru/**', route => route.fulfill({
      contentType: 'text/html',
      body: '<main><div>First ad</div><div>Second ad</div></main>'
    }));
    await page.goto('https://ya.ru/');
    const popup = await second.newPage();
    await popup.goto(new URL('/src/popup/popup.html', worker.url()).href);
    const sync = () => popup.evaluate(() => chrome.runtime.sendMessage({ type: 'sync-published-rules' }));
    const block = page.locator('main > div').last();

    assert.equal(await block.isVisible(), true);
    server.state.version = 'approved';
    // Правило незнакомого формата не мешает остальным.
    server.state.rules = [rule, { ...rule, selector: 'main .future-format' }];
    assert.deepEqual(await sync(), { ok: true });
    await block.waitFor({ state: 'hidden' });

    // Слишком большой список отклоняется, остаётся прежняя версия.
    server.state.version = 'oversized';
    server.state.rules = Array(2001).fill(rule);
    assert.deepEqual(await sync(), { ok: false });
    assert.equal(await worker.evaluate(async () =>
      (await chrome.storage.local.get('publishedRules')).publishedRules.version), 'approved');
    server.state.rules = [rule];

    server.state.unavailable = true;
    assert.deepEqual(await sync(), { ok: false });
    await page.reload();
    await block.waitFor({ state: 'hidden' });
    await page.goto('https://ya.ru/other');
    assert.equal(await block.isVisible(), true);
    await page.goto('https://ya.ru/');
    await block.waitFor({ state: 'hidden' });

    server.state.unavailable = false;
    server.state.version = 'revoked';
    server.state.rules = [];
    assert.deepEqual(await sync(), { ok: true });
    await block.waitFor({ state: 'visible' });
  } finally {
    await second.close();
  }
});
