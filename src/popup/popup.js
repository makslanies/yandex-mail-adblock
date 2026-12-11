const enabled = document.querySelector('#enabled');
const debug = document.querySelector('#debug');
const current = document.querySelector('#current');
const currentLabel = document.querySelector('#current-label');
const lifetime = document.querySelector('#lifetime');
const status = document.querySelector('#status');
const reload = document.querySelector('#reload');
const supportedURL = /^https?:\/\/mail\.yandex\.(ru|by|kz)\/|^https:\/\/disk\.yandex\.ru\/|^https:\/\/forms\.yandex\.ru\/admin/;
const format = new Intl.NumberFormat('ru');
let saving = false;
let saveError = false;

function renderSettings(settings) {
  enabled.checked = settings.enabled !== false;
  debug.setAttribute('aria-pressed', String(settings.debug === true));
  enabled.disabled = saving;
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
      : 'Откройте вкладку Яндекс Почты, Диска или Форм, чтобы увидеть счётчик страницы.';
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
  debug.disabled = true;
  try {
    await chrome.storage.local.set(change);
    saveError = false;
  } catch {
    saveError = true;
  } finally {
    saving = false;
    renderSettings(await chrome.storage.local.get({ enabled: true, debug: false }));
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
debug.addEventListener('click', () => void save({ debug: debug.getAttribute('aria-pressed') !== 'true' }));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.counters) lifetime.textContent = format.format(changes.counters.newValue?.lifetime ?? 0);
  if (!saving && ('enabled' in changes || 'debug' in changes)) {
    void chrome.storage.local.get({ enabled: true, debug: false }).then(renderSettings);
  }
});

async function init() {
  const settings = await chrome.storage.local.get({ enabled: true, debug: false, counters: null });
  renderSettings(settings);
  lifetime.textContent = format.format(settings.counters?.lifetime ?? 0);
  await refreshPage();
  setInterval(refreshPage, 750);
}

void init();
