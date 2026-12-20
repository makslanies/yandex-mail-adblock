importScripts('selectors.js', 'rule-sync.js', 'preview-capture.js');

// Сколько документов одной вкладки помнить для защиты от двойного счёта.
// Старые записи нужны только при возврате назад из кэша страниц.
const documentsPerTab = 20;

let jobs = Promise.resolve();

function enqueue(task) {
  const operation = jobs.then(task);
  jobs = operation.catch(error => console.error('Яндекс без рекламы', error));
  return operation;
}

function setBadge(tabId, current) {
  return chrome.action.setBadgeText({
    tabId,
    text: current > 999 ? '999+' : current ? String(current) : ''
  }).catch(() => {
    // Вкладка могла закрыться, пока сохранялись счётчики.
  });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const { current, total } = message;
  const tabId = sender.tab?.id;
  if (message.type !== 'ad-stats' || tabId == null || sender.frameId !== 0 ||
      !sender.documentId || sender.documentLifecycle !== 'active' ||
      !Number.isSafeInteger(current) || !Number.isSafeInteger(total) ||
      current < 0 || total < current) return;

  enqueue(async () => {
    const { counters } = await chrome.storage.local.get({ counters: { lifetime: 0, tabs: {} } });
    const documents = counters.tabs[tabId] ?? {};
    const previous = documents[sender.documentId] ?? 0;
    if (total > previous) {
      // Одно сохранение для накопленного итога и принятого значения
      // документа. Повтор отчёта после остановки воркера безопасен.
      delete documents[sender.documentId];
      documents[sender.documentId] = total;
      const ids = Object.keys(documents);
      for (const id of ids.slice(0, Math.max(0, ids.length - documentsPerTab))) delete documents[id];
      counters.tabs[tabId] = documents;
      counters.lifetime += total - previous;
      await chrome.storage.local.set({ counters });
    }
    await setBadge(tabId, current);
  }).then(() => respond({ ok: true }), () => respond({ ok: false }));
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') void enqueue(() => setBadge(tabId, 0));
});

chrome.tabs.onRemoved.addListener(tabId => {
  void enqueue(async () => {
    const { counters } = await chrome.storage.local.get('counters');
    if (!counters || !(tabId in counters.tabs)) return;
    delete counters.tabs[tabId];
    await chrome.storage.local.set({ counters });
  });
});

chrome.runtime.onStartup.addListener(() => {
  void enqueue(async () => {
    const { counters } = await chrome.storage.local.get('counters');
    if (counters) await chrome.storage.local.set({ counters: { lifetime: counters.lifetime, tabs: {} } });
  });
});

// Chrome до 145 может проигнорировать topDomains и применить правило вне Яндекса.
async function updateRutubeAdRule() {
  const dnr = chrome.declarativeNetRequest;
  const chromium = navigator.userAgentData?.brands.find(item => item.brand === 'Chromium');
  if (!dnr || !(Number(chromium?.version) >= 145)) return;
  const settings = await chrome.storage.local.get({ enabled: true, yaRuEnabled: true, videoEnabled: true, debug: false });
  const rule = {
    id: 16,
    action: { type: 'block' },
    condition: {
      topDomains: settings.yaRuEnabled ? ['yandex.ru', 'ya.ru'] : ['yandex.ru'],
      initiatorDomains: ['rutube.ru'],
      urlFilter: '|https://yandex.ru/ads/system/adsdk.js^',
      resourceTypes: ['script']
    }
  };
  const active = settings.enabled && settings.videoEnabled !== false && !settings.debug;
  await dnr.updateSessionRules({
    removeRuleIds: [rule.id],
    addRules: active ? [rule] : []
  });
}

chrome.runtime.onStartup.addListener(() => enqueue(updateRutubeAdRule));
chrome.runtime.onInstalled.addListener(() => enqueue(updateRutubeAdRule));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ('enabled' in changes || 'yaRuEnabled' in changes || 'videoEnabled' in changes || 'debug' in changes)) {
    enqueue(updateRutubeAdRule);
  }
});
