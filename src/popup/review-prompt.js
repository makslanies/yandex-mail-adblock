// Предложение оценить расширение. Показывается только в меню и только
// тем, кому расширение уже помогло. После перехода больше не появляется.
const reviewPrompt = document.querySelector('#review-prompt');
const reviewAfterBlocks = 100;
const reviewSnooze = 30 * 24 * 60 * 60 * 1000;

async function renderReviewPrompt() {
  const { counters, reviewPrompt: state } = await chrome.storage.local.get(['counters', 'reviewPrompt']);
  const lifetime = counters?.lifetime ?? 0;
  reviewPrompt.hidden = lifetime < reviewAfterBlocks || state?.done === true || Date.now() < (state?.snoozedUntil ?? 0);
}

for (const link of document.querySelectorAll('[data-review-link]')) {
  link.addEventListener('click', async event => {
    // Меню закрывается при открытии вкладки, поэтому сначала сохраняем отметку.
    event.preventDefault();
    await chrome.storage.local.set({ reviewPrompt: { done: true } }).catch(() => {});
    await chrome.tabs.create({ url: link.href });
  });
}

document.querySelector('#review-later').addEventListener('click', async () => {
  reviewPrompt.hidden = true;
  await chrome.storage.local.set({ reviewPrompt: { snoozedUntil: Date.now() + reviewSnooze } }).catch(() => {});
});

void renderReviewPrompt();
