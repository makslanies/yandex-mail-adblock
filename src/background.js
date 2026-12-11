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
      documents[sender.documentId] = total;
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

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type !== 'submit-picked-rule' || sender.frameId !== 0 || !sender.tab || !sender.url) return;
  const { selector } = message;
  if (typeof selector !== 'string' || selector.length > 1024 ||
      !/^body(?: > [a-z][a-z0-9-]*:nth-of-type\([1-9][0-9]*\))+$/.test(selector)) {
    respond({ ok: false });
    return;
  }

  const host = new URL(sender.url).hostname;
  fetch('http://127.0.0.1:8765/rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ host, selector }),
    signal: AbortSignal.timeout(5000)
  }).then(response => respond({ ok: response.ok }), () => respond({ ok: false }));
  return true;
});
