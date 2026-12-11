const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('store ZIP loads and supports local picking without sending rules', { timeout: 30000 }, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'adblock-store-'));
  t.after(() => rm(temp, { recursive: true }));
  const zip = execFileSync('python3', ['scripts/package_extension.py', '--output', temp], {
    encoding: 'utf8'
  }).trim();
  const directory = join(temp, 'extension');
  execFileSync('unzip', ['-q', zip, '-d', directory]);
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.permissions.includes('alarms'), false);

  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory]
  });
  try {
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    const page = browser.pages()[0];
    await browser.route('https://ya.ru/', route => route.fulfill({
      contentType: 'text/html', body: '<main><div>Advertisement</div></main>'
    }));
    await page.goto('https://ya.ru/');
    await page.waitForSelector('html[data-ymab-mode=on]');
    const reply = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return chrome.tabs.sendMessage(tab.id, { type: 'start-block-picker' });
    });
    assert.deepEqual(reply, { ok: true });
    const dialogs = [];
    page.on('dialog', async dialog => {
      dialogs.push(dialog.message());
      await dialog.dismiss();
    });
    const block = page.locator('main > div');
    await block.click();
    await block.waitFor({ state: 'hidden' });
    assert.deepEqual(dialogs, []);
    const popup = await browser.newPage();
    await popup.goto(new URL('/src/popup/popup.html', worker.url()).href);
    assert.equal(await popup.locator('#sync-rules').isVisible(), false);
  } finally {
    await browser.close();
  }
});
