const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { blockRulesServer } = require('./offline.cjs');
const { resolve } = require('node:path');

test('Disk hides known ad slots when opening folders and replacing the DOM', { timeout: 20000 }, async () => {
  const directory = resolve(__dirname, '..');
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory, ...blockRulesServer]
  });
  try {
    await browser.route('https://disk.yandex.ru/**', route => route.fulfill({
      contentType: 'text/html',
      body: '<div id="app"><div class="top-direct-line"><div id="top-direct-line">Top ad</div></div></div>'
    }));
    const page = browser.pages()[0];
    await page.goto('https://disk.yandex.ru/client/disk');
    await page.waitForSelector('html[data-ymab-mode=on]');
    await page.locator('.top-direct-line').waitFor({ state: 'hidden' });

    await page.evaluate(() => {
      history.pushState({}, '', '/client/disk/Folder');
      document.querySelector('#app').innerHTML = `
        <section><div id="top-direct-line">Folder ad</div><button>Upload files</button></section>
        <aside data-testid="direct"><div><iframe data-testid="direct-iframe"></iframe></div></aside>
        <div role="list"><div role="listitem">Document</div></div>
        <aside data-testid="direct">Unrelated panel</aside>
      `;
    });
    assert.equal(await page.locator('#top-direct-line').isVisible(), false);
    assert.equal(await page.locator('aside:has(iframe)').isVisible(), false);
    assert.equal(await page.getByRole('button', { name: 'Upload files' }).isVisible(), true);
    assert.equal(await page.getByRole('listitem').isVisible(), true);
    assert.equal(await page.getByText('Unrelated panel').isVisible(), true);

    for (const [index, section] of ['journal', 'trash', 'memory-management'].entries()) {
      await page.evaluate(({ section, index }) => {
        history.pushState({}, '', '/client/' + section);
        document.querySelector('#app').innerHTML = `
          <main>Files</main>
          <div class="right-column-module__rightColumn--${index}">
            <div class="right-ad-column-module__content--${index}">
              <button data-testid="right-ad-column-remove-ads">Remove ads</button>
              <div id="right-ad-column">Advertisement</div>
            </div>
            ${index === 2 ? '<aside>Storage tools</aside>' : ''}
          </div>`;
      }, { section, index });
      assert.equal(await page.locator('#right-ad-column').isVisible(), false);
      assert.equal(await page.getByRole('button', { name: 'Remove ads' }).isVisible(), false);
      assert.equal(await page.getByRole('main').isVisible(), true);
      assert.equal(await page.locator('[class^="right-column-module"]').isVisible(), index === 2);
    }
    assert.equal(await page.getByText('Storage tools').isVisible(), true);
  } finally {
    await browser.close();
  }
});
