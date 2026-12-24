const rulesEndpoint = 'https://blockads.2x2.ceo/rules';
const { ruleSelector } = globalThis.ymabSelectors;
// Правила меняются редко. Кнопка в меню обновляет список сразу.
const syncPeriodMinutes = 60;
// Ограничения защищают storage.local (около 10 МБ на всё расширение).
const maxPublishedRules = 2000;
const maxVersionLength = 200;
const rulePath = /^\/[^?#\x00-\x20]{0,511}$/;
const allowedHostSuffixes = ['yandex.ru', 'yandex.com', 'yandex.by', 'yandex.kz', 'yandex.net', 'yandex.org', 'ya.ru'];

function allowedHost(host) {
  return typeof host === 'string' && allowedHostSuffixes.some(domain => host === domain || host.endsWith('.' + domain));
}

let syncInFlight;

function validRule(rule) {
  return rule && allowedHost(rule.host) && typeof rule.path === 'string' &&
    rulePath.test(rule.path) && typeof rule.selector === 'string' &&
    rule.selector.length <= 1024 && ruleSelector.test(rule.selector);
}

function syncPublishedRules() {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      const response = await fetch(rulesEndpoint + '?format=2', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) return false;
      const snapshot = await response.json();
      if (typeof snapshot.version !== 'string' || snapshot.version.length > maxVersionLength ||
          !Array.isArray(snapshot.rules) || snapshot.rules.length > maxPublishedRules) return false;
      // Незнакомое правило пропускаем, остальные продолжают работать.
      // Сохраняем только проверенные поля, без лишних данных сервера.
      const rules = snapshot.rules.filter(validRule)
        .map(({ host, path, selector, adOnly }) => ({ host, path, selector, adOnly: adOnly === true }));
      await chrome.storage.local.set({ publishedRules: { version: snapshot.version, rules } });
      return true;
    } catch {
      return false;
    }
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
}

function scheduleRuleSync() {
  chrome.alarms.create('published-rules', { periodInMinutes: syncPeriodMinutes });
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
  // Звёздочка в пути означает шаблон, его задаёт только модератор.
  if (!validRule(rule) || rule.path.includes('*')) {
    respond({ ok: false, invalid: true });
    return;
  }
  fetch(rulesEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message.details ? { ...rule, details: message.details } : rule),
    signal: AbortSignal.timeout(5000)
  }).then(response => respond({ ok: response.ok, status: response.status }), () => respond({ ok: false }));
  return true;
});
