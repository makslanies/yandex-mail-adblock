const enabled = document.querySelector('#enabled');
const yaRuEnabled = document.querySelector('#ya-ru-enabled');
const debug = document.querySelector('#debug');
const current = document.querySelector('#current');
const currentLabel = document.querySelector('#current-label');
const lifetime = document.querySelector('#lifetime');
const status = document.querySelector('#status');
const reload = document.querySelector('#reload');
const supportedURL = /^https:\/\/mail\.yandex\.(ru|by|kz)\/|^https:\/\/disk\.yandex\.ru\/|^https:\/\/forms\.yandex\.ru\/admin|^https:\/\/ya\.ru\/|^https:\/\/yandex\.ru\/pogoda(?:[/?#]|$)|^https:\/\/translate\.yandex\.ru\//;
const format = new Intl.NumberFormat('ru');
const defaults = { enabled: true, yaRuEnabled: true, debug: false };
let saving = false;
let saveError = false;

function renderSettings(settings) {
  enabled.checked = settings.enabled !== false;
  debug.setAttribute('aria-pressed', String(settings.debug === true));
  enabled.disabled = saving;
  yaRuEnabled.checked = settings.yaRuEnabled !== false;
  yaRuEnabled.disabled = saving || !enabled.checked;
  debug.disabled = saving || !enabled.checked;
}

async function refreshPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let message = '';
  let value = '—';
  let label = 'На странице';
  let needsReload = false;
  try {
    const result = await chrome.tabs.sendMessage(tab.id, { type: 'page-stats' }, { frameId: 0 });
    value = format.format(result.current);
    if (enabled.checked && result.debug) {
      label = 'Найдено на странице';
      value = format.format(result.detected);
      message = 'Отладка показывает рамки. Выключите её, чтобы скрыть рекламу.';
    }
  } catch {
    needsReload = supportedURL.test(tab?.url ?? '');
    message = needsReload
      ? 'Расширение ещё не подключено к этой вкладке.'
      : 'Откройте Почту, Диск, Формы, Погоду, Переводчик или главную Яндекса, чтобы увидеть счётчик.';
  }
  if (currentLabel.textContent !== label) currentLabel.textContent = label;
  if (current.textContent !== value) current.textContent = value;
  const statusText = saveError ? 'Не удалось сохранить настройки. Попробуйте ещё раз.' : message;
  if (status.textContent !== statusText) status.textContent = statusText;
  status.hidden = !statusText;
  reload.hidden = !needsReload;
}

async function save(change) {
  saving = true;
  enabled.disabled = true;
  yaRuEnabled.disabled = true;
  debug.disabled = true;
  try {
    await chrome.storage.local.set(change);
    saveError = false;
  } catch {
    saveError = true;
  } finally {
    saving = false;
    renderSettings(await chrome.storage.local.get(defaults));
    await refreshPage();
  }
}

reload.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (supportedURL.test(tab?.url ?? '')) {
    await chrome.tabs.reload(tab.id);
    window.close();
  }
});

enabled.addEventListener('change', () => void save({ enabled: enabled.checked }));
yaRuEnabled.addEventListener('change', () => void save({ yaRuEnabled: yaRuEnabled.checked }));
debug.addEventListener('click', () => void save({ debug: debug.getAttribute('aria-pressed') !== 'true' }));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.counters) lifetime.textContent = format.format(changes.counters.newValue?.lifetime ?? 0);
  if (!saving && Object.keys(defaults).some(key => key in changes)) {
    void chrome.storage.local.get(defaults).then(renderSettings);
  }
});

async function init() {
  const settings = await chrome.storage.local.get({ ...defaults, counters: null });
  renderSettings(settings);
  lifetime.textContent = format.format(settings.counters?.lifetime ?? 0);
  await refreshPage();
}

// Меню обновляется по событиям вместо постоянного опроса вкладки:
// content.js сообщает об изменении счётчиков, а смена вкладки или
// навигация меняют доступность страницы.
async function isActiveTab(tabId) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id === tabId;
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type !== 'ad-stats' || sender.frameId !== 0 || sender.tab?.id == null) return;
  void isActiveTab(sender.tab.id).then(active => active && refreshPage());
});
chrome.tabs.onActivated.addListener(() => void refreshPage());
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status || change.url) void isActiveTab(tabId).then(active => active && refreshPage());
});

void init();

async function sendPickerCommand(type) {
  const note = document.querySelector('#picker-status');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 });
    if (type === 'start-block-picker' && result?.ok) {
      window.close();
      return;
    }
    if (type === 'start-block-picker') {
      note.textContent = 'Включите блокировку на этой странице и выключите режим отладки.';
    } else {
      note.textContent = result?.ok ? 'Последний блок восстановлен.' : 'На этой странице нет сохранённых блоков.';
    }
  } catch {
    note.textContent = 'Откройте поддерживаемую страницу или обновите её.';
  }
  note.hidden = false;
}

document.querySelector('#pick-block').addEventListener('click', () => void sendPickerCommand('start-block-picker'));
document.querySelector('#undo-block').addEventListener('click', () => void sendPickerCommand('undo-picked-block'));
