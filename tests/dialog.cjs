// Окно расширения на странице (shadow DOM открыт, Playwright видит его).
const dialogSelector = '[data-ymab-dialog] dialog';

// Ждёт окно с текстом, нажимает кнопку и возвращает текст окна.
async function answerDialog(page, button, hasText) {
  const dialog = page.locator(dialogSelector, hasText ? { hasText } : {});
  await dialog.waitFor();
  const text = await dialog.locator('p').textContent();
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  return text;
}

module.exports = { answerDialog, dialogSelector };
