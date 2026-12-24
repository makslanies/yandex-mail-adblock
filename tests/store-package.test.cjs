const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { blockRulesServer } = require('./offline.cjs');
const { answerDialog } = require('./dialog.cjs');

test('store ZIP loads and includes HTTPS rule sync and lets users decline sharing', { timeout: 30000 }, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'adblock-store-'));
  t.after(() => rm(temp, { recursive: true }));
  const zip = execFileSync('python3', ['scripts/package_extension.py', '--output', temp], {
    encoding: 'utf8'
  }).trim();
  const directory = join(temp, 'extension');
  execFileSync('unzip', ['-q', zip, '-d', directory]);
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.host_permissions, ['https://blockads.2x2.ceo/*']);
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok((await readFile(join(directory, 'src/rule-sync.js'), 'utf8'))
    .includes('https://blockads.2x2.ceo/rules'));
  assert.match(await readFile(join(directory, 'src/popup/popup.html'), 'utf8'),
    /<footer>Разработчик: <a href="https:\/\/2x2\.ceo\/ru\/"/);

  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory, ...blockRulesServer]
  });
  try {
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    const page = browser.pages()[0];
    await browser.route('https://ya.ru/', route => route.fulfill({
      contentType: 'text/html', body: '<main><div>Advertisement</div></main>'
    }));
    await page.goto('https://ya.ru/');
    await page.waitForSelector('html[data-ymab-mode=on]');
    const screenshot = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    // Simulate the toolbar click's activeTab grant while exercising the real crop code.
    const reply = await worker.evaluate(async screenshot => {
      chrome.tabs.captureVisibleTab = async () => screenshot;

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return chrome.tabs.sendMessage(tab.id, { type: 'start-block-picker' });
    }, screenshot);
    assert.deepEqual(reply, { ok: true });
    const block = page.locator('main > div');
    await block.click();
    assert.match(await answerDialog(page, 'Отмена'), /blockads\.2x2\.ceo/);
    await block.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-ymab-dialog]').count(), 0);
    const pageTabId = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return tab.id;
    });
    const previewKey = await worker.evaluate(async tabId => {
      chrome.tabs.query = async () => [await chrome.tabs.get(tabId)];
      const storage = await chrome.storage.local.get(null);
      const key = Object.keys(storage).find(key => key.startsWith('picked-block:'));
      if (!storage[key]?.preview?.startsWith('data:image/webp;base64,')) {
        throw new Error('The picker did not save a cropped preview');
      }
      await chrome.storage.local.set({ [key]: storage[key].savedAt });
      return key;
    }, pageTabId);
    const popup = await browser.newPage();
    // An extension page opened as a test tab is itself active, unlike an action popup.
    await popup.addInitScript(tabId => {
      chrome.tabs.query = async () => [await chrome.tabs.get(tabId)];
    }, pageTabId);
    await popup.emulateMedia({ colorScheme: 'dark' });
    await popup.goto(new URL('/src/popup/popup.html', worker.url()).href);
    assert.equal(await popup.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light');
    assert.equal(await popup.locator('body').evaluate(body => getComputedStyle(body).backgroundColor), 'rgb(255, 255, 255)');
    const protectionTab = popup.getByRole('tab', { name: 'Блокировка' });
    const rulesTab = popup.getByRole('tab', { name: 'Правила' });
    assert.equal(await protectionTab.getAttribute('aria-selected'), 'true');
    assert.equal(await popup.locator('#pick-block').isVisible(), true);
    assert.equal(await popup.locator('#undo-block').isVisible(), true);
    assert.equal(await popup.locator('#debug').isVisible(), true);
    assert.equal(await popup.locator('#sync-rules').isVisible(), false);
    const pick = popup.locator('#pick-block');
    await pick.hover();
    assert.equal(await pick.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(27, 67, 131)');
    const enabled = popup.locator('#enabled');
    assert.equal(await enabled.getAttribute('aria-pressed'), 'true');
    assert.equal(await popup.locator('#ya-ru-enabled').getAttribute('aria-pressed'), 'true');
    assert.equal(await popup.locator('#video-enabled').getAttribute('aria-pressed'), 'true');
    await protectionTab.focus();
    await popup.keyboard.press('ArrowRight');
    assert.equal(await rulesTab.getAttribute('aria-selected'), 'true');
    assert.equal(await rulesTab.evaluate(tab => document.activeElement === tab), true);
    assert.equal(await popup.locator('#pick-block').isVisible(), false);
    assert.equal(await popup.locator('#sync-rules').isVisible(), true);
    assert.equal(await popup.locator('#enabled').isVisible(), false);
    const row = popup.locator('#saved-blocks li');
    const summary = row.locator('summary');
    await summary.waitFor();
    assert.match(await summary.textContent(), /Блок 1/);
    const selector = row.locator('code');
    assert.equal(await row.locator('details').evaluate(details => details.open), false);
    await summary.press('Enter');
    assert.match(await selector.textContent(), /main.*div/);
    assert.equal(await row.locator('details').evaluate(details => details.open), true);
    await row.getByRole('button', { name: 'Создать превью' }).click();
    const image = row.getByRole('img', { name: 'Превью заблокированного блока' });
    await image.waitFor();
    await image.evaluate(image => image.decode());
    assert.ok(await image.evaluate(image => image.naturalWidth <= 240 && image.naturalHeight <= 140));
    await block.waitFor({ state: 'hidden' });
    await row.getByRole('button', { name: /Удалить правило/ }).click();
    await block.waitFor({ state: 'visible' });
    await row.waitFor({ state: 'detached' });
    await popup.getByText('На этой странице пока нет сохранённых блоков.').waitFor();
    await popup.getByText('Правило удалено.', { exact: true }).waitFor();
    assert.deepEqual(await worker.evaluate(key => chrome.storage.local.get(key), previewKey), {});
    await protectionTab.click();
    assert.equal(await popup.locator('#enabled').isVisible(), true);
    assert.equal(await popup.locator('#sync-rules').isVisible(), false);
  } finally {
    await browser.close();
  }
});
