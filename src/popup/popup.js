const enabled = document.querySelector('#enabled');
const yaRuEnabled = document.querySelector('#ya-ru-enabled');
const debug = document.querySelector('#debug');
const current = document.querySelector('#current');
const currentLabel = document.querySelector('#current-label');
const lifetime = document.querySelector('#lifetime');
const status = document.querySelector('#status');
const reload = document.querySelector('#reload');
const supportedURL = /^https?:\/\/mail\.yandex\.(ru|by|kz)\/|^https:\/\/disk\.yandex\.ru\/|^https:\/\/forms\.yandex\.ru\/admin|^https:\/\/ya\.ru\/|^https:\/\/yandex\.ru\/pogoda(?:[/?#]|$)/;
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
      : 'Откройте Почту, Диск, Формы, Погоду или главную Яндекса, чтобы увидеть счётчик.';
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
  setInterval(refreshPage, 750);
}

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

const savedBlocks = document.querySelector('#saved-blocks');
const removeBlock = document.querySelector('#remove-block');
const rulesStatus = document.querySelector('#rules-status');
const syncRules = document.querySelector('#sync-rules');
syncRules.hidden = !chrome.runtime.getManifest().host_permissions?.includes('http://127.0.0.1/*');

async function activePageMessage(message) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
}

async function renderSavedBlocks() {
  const selectors = await activePageMessage({ type: 'list-picked-blocks' }).catch(() => []);
  const options = (selectors ?? []).map(selector => new Option(selector, selector));
  savedBlocks.replaceChildren(...options);
  removeBlock.disabled = !options.length;
}

removeBlock.addEventListener('click', async () => {
  const result = await activePageMessage({ type: 'remove-picked-block', selector: savedBlocks.value })
    .catch(() => null);
  rulesStatus.textContent = result?.ok ? 'Правило удалено.' : 'Не удалось удалить правило.';
  rulesStatus.hidden = false;
  await renderSavedBlocks();
});

syncRules.addEventListener('click', async () => {
  syncRules.disabled = true;
  const result = await chrome.runtime.sendMessage({ type: 'sync-published-rules' }).catch(() => null);
  rulesStatus.textContent = result?.ok ? 'Общий список обновлён.' : 'Список недоступен. Используется сохранённая версия.';
  rulesStatus.hidden = false;
  syncRules.disabled = false;
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith('picked-block:'))) {
    void renderSavedBlocks();
  }
});
void renderSavedBlocks();
