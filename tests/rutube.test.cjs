const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('Rutube banner and available skip button only in Yandex Video', async t => {
  const dir = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir]
  });
  t.after(() => context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  async function checkRule(domains) {
    await worker.evaluate(async expected => {
      for (let i = 0; i < 100; i++) {
        const [rule] = await chrome.declarativeNetRequest.getSessionRules();
        if (JSON.stringify(rule?.condition.topDomains?.sort() || []) === JSON.stringify(expected)) return;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error('Unexpected Rutube network rule');
    }, domains);
  }
  await checkRule(['ya.ru', 'yandex.ru']);
  await worker.evaluate(() => chrome.storage.local.set({ yaRuEnabled: false }));
  await checkRule(['yandex.ru']);
  const page = context.pages()[0];
  const embed = 'https://rutube.ru/play/embed/test/';
  const wrapper = 'https://yastatic.net/video-player/test';
  const video = 'https://yandex.ru/video/preview/1';
  const html = {
    [video]: `<iframe class="VideoPlayer-Sandbox" src="${wrapper}"></iframe>`,
    [wrapper]: `<iframe src="${embed}"></iframe>`,
    [embed]: '<video></video><div data-testid="advert-banner">Ad</div>' +
      '<button data-testid="advert-skip" disabled aria-label="Пропустить рекламу" onclick="this.textContent=1">0</button>'
  };
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html[route.request().url()] || '' }));
  await page.goto(video);
  const frame = page.frame({ url: embed });
  const banner = frame.locator('[data-testid=advert-banner]');
  await banner.waitFor({ state: 'hidden', timeout: 3000 });
  assert.ok(await frame.locator('video').isVisible());
  assert.equal(await frame.locator('button').innerText(), '0');
  await frame.locator('button').evaluate(b => b.disabled = false);
  await frame.getByText('1').waitFor({ timeout: 3000 });
  await worker.evaluate(() => chrome.storage.local.set({ debug: true }));
  await checkRule([]);
  await banner.waitFor({ timeout: 3000 });
  assert.equal(await banner.evaluate(b => getComputedStyle(b).outlineStyle), 'solid');
  await worker.evaluate(() => chrome.storage.local.set({ debug: false, enabled: false }));
  await checkRule([]);
  await frame.waitForFunction(() => getComputedStyle(document.querySelector('div')).outlineStyle === 'none');
  await worker.evaluate(() => chrome.storage.local.set({ enabled: true }));
  await banner.waitFor({ state: 'hidden', timeout: 3000 });
  await checkRule(['yandex.ru']);
  await page.goto(embed);
  assert.ok(await page.getByText('Ad').isVisible());
});
