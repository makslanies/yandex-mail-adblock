const rulesEndpoint = 'https://blockads.2x2.ceo/rules';
const ruleSelector = /^body(?: > [a-z][a-z0-9-]*:nth-of-type\([1-9][0-9]*\))+$/;
const rulePath = /^\/[^?#\x00-\x20]{0,511}$/;
const ruleHosts = new Set([
  'mail.yandex.ru', 'mail.yandex.by', 'mail.yandex.kz',
  'disk.yandex.ru', 'forms.yandex.ru', 'ya.ru', 'yandex.ru'
]);
let syncInFlight;

function validRule(rule) {
  return rule && ruleHosts.has(rule.host) && typeof rule.path === 'string' &&
    rulePath.test(rule.path) && typeof rule.selector === 'string' &&
    rule.selector.length <= 1024 && ruleSelector.test(rule.selector);
}

function syncPublishedRules() {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      const response = await fetch(rulesEndpoint, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) return false;
      const snapshot = await response.json();
      if (typeof snapshot.version !== 'string' || !Array.isArray(snapshot.rules) ||
          !snapshot.rules.every(validRule)) return false;
      await chrome.storage.local.set({ publishedRules: snapshot });
      return true;
    } catch {
      return false;
    }
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
}

function scheduleRuleSync() {
  chrome.alarms.create('published-rules', { periodInMinutes: 5 });
  void syncPublishedRules();
}

chrome.runtime.onInstalled.addListener(scheduleRuleSync);
chrome.runtime.onStartup.addListener(scheduleRuleSync);
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'published-rules') void syncPublishedRules();
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === 'sync-published-rules' && sender.url === chrome.runtime.getURL('src/popup/popup.html')) {
    syncPublishedRules().then(ok => respond({ ok }));
    return true;
  }
  if (message.type !== 'submit-picked-rule' || sender.frameId !== 0 || !sender.tab || !sender.url) return;

  const url = new URL(sender.url);
  const rule = { host: url.hostname, path: message.path, selector: message.selector };
  // The trusted content script reads the current SPA path. MessageSender.url
  // can refer to the document URL from before an in-page navigation.
  if (!validRule(rule)) {
    respond({ ok: false, invalid: true });
    return;
  }
  fetch(rulesEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rule),
    signal: AbortSignal.timeout(5000)
  }).then(response => respond({ ok: response.ok, status: response.status }), () => respond({ ok: false }));
  return true;
});
