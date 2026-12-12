const savedBlocks = document.querySelector('#saved-blocks');
const savedBlocksNote = document.querySelector('#saved-blocks-note');
const savedBlockRow = document.querySelector('#saved-block-row');
const savedBlocksHeading = document.querySelector('#saved-blocks-heading');
const rulesStatus = document.querySelector('#rules-status');
const syncRules = document.querySelector('#sync-rules');
const ruleRows = new Map();
let refreshId = 0;

async function activePageMessage(message) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
}

function createRuleRow(selector) {
  const row = savedBlockRow.content.firstElementChild.cloneNode(true);
  const remove = row.querySelector('.remove-rule');
  row.querySelector('code').textContent = selector;
  const share = row.querySelector('.share-rule');
  share.addEventListener('click', async () => {
    share.disabled = true;
    const result = await activePageMessage({ type: 'share-picked-block', selector }).catch(() => null);
    if (result?.ok) {
      window.close();
      return;
    }
    share.disabled = false;
    rulesStatus.textContent = 'Не удалось открыть подтверждение. Проверьте, что вкладка с правилом открыта.';
    rulesStatus.hidden = false;
  });
  const create = row.querySelector('.create-preview');
  create.addEventListener('click', async () => {
    create.disabled = true;
    remove.disabled = true;
    const result = await activePageMessage({ type: 'create-rule-preview', selector }).catch(() => null);
    create.disabled = false;
    remove.disabled = false;
    if (result?.ok) {
      showRulePreview(row, result.preview);
      if (document.activeElement === document.body) row.querySelector('summary').focus();
    }
    rulesStatus.textContent = result?.ok ? 'Превью сохранено.' :
      'Не удалось создать превью. Убедитесь, что блок есть на открытой вкладке.';
    rulesStatus.hidden = false;
  });

  remove.addEventListener('click', async () => {
    remove.disabled = true;
    const result = await activePageMessage({ type: 'remove-picked-block', selector }).catch(() => null);
    rulesStatus.textContent = result?.ok ? 'Правило удалено.' : 'Не удалось удалить правило.';
    rulesStatus.hidden = false;
    if (result?.ok) {
      await renderSavedBlocks();
      return;
    }
    remove.disabled = false;
    if (document.activeElement === document.body) remove.focus();
  });
  return row;
}

function showRulePreview(row, preview) {
  const image = row.querySelector('.rule-preview');
  const valid = /^data:image\/(?:webp|png);base64,[A-Za-z0-9+/=]+$/.test(preview ?? '');
  if (valid && image.getAttribute('src') !== preview) image.src = preview;
  if (!valid) image.removeAttribute('src');
  image.hidden = !valid;
  row.querySelector('.create-preview').hidden = valid;
}

async function renderSavedBlocks() {
  const id = ++refreshId;
  const selectors = await activePageMessage({ type: 'list-picked-blocks', includePreviews: true }).catch(() => null);
  if (id !== refreshId) return;

  const incoming = new Map((selectors ?? []).map(({ selector, preview }) => [selector, preview]));
  for (const [selector, row] of ruleRows) {
    if (incoming.has(selector)) continue;
    if (row.contains(document.activeElement) ||
      (row.querySelector('.remove-rule').disabled && document.activeElement === document.body)) {
      savedBlocksHeading.focus();
    }
    row.remove();
    ruleRows.delete(selector);
  }

  [...incoming.keys()].forEach((selector, index) => {
    let row = ruleRows.get(selector);
    if (!row) {
      row = createRuleRow(selector);
      ruleRows.set(selector, row);
      savedBlocks.append(row);
    }
    showRulePreview(row, incoming.get(selector));
    const label = `Блок ${index + 1}`;
    const tail = selector.split(' > ').at(-1);
    row.querySelector('summary span').textContent = `${label} · ${tail}`;
    row.querySelector('.remove-rule').setAttribute('aria-label', `Удалить правило «${label}»`);
  });

  savedBlocks.hidden = !incoming.size;
  savedBlocksNote.hidden = incoming.size > 0;
  savedBlocksNote.textContent = selectors
    ? 'На этой странице пока нет сохранённых блоков.'
    : 'Откройте поддерживаемую страницу или обновите её.';
}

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
