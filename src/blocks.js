// Описание блока на странице: устойчивый селектор и признаки рекламы.
// Используют picker.js и published-rules.js.
(() => {
  const { adText, slots, stableAttributes, ruleSelector } = globalThis.ymabSelectors;

  const adSlots = [
    slots, '[id^="yandex_rtb_"]', '[id^="adv_R-"]', '[data-rsya-block-id]', '[data-ad-block-id]',
    '.DirectInline', '.DirectLine', '#js-main-rtb', '#sidebar-direct', '#right-ad-column'
  ].join(', ');
  const adFrames = [
    'iframe[src*="//yandex.ru/ads/"]', 'iframe[src*="//an.yandex.ru/"]',
    'iframe[src*="yastatic.net/safeframe-bundles/"]', 'iframe[src^="/direct.html?"]'
  ].join(', ');
  const adLinks = [
    'a[href*="//an.yandex.ru/"]', 'a[href*="//yabs.yandex."]', 'a[href*="//yandex.ru/an/"]'
  ].join(', ');
  const labelNodes = 'span, small, div, p, a, [aria-label]';
  const maxLabelNodes = 500;

  function hasLabel(element) {
    const nodes = element.querySelectorAll(labelNodes);
    for (let index = 0; index < nodes.length && index < maxLabelNodes; index++) {
      const node = nodes[index];
      if (adText.test(node.getAttribute('aria-label')?.trim() ?? '')) return true;
      if (!node.childElementCount && node.textContent.length <= 60 && adText.test(node.textContent.trim())) return true;
    }
    return false;
  }

  // slot, frame, link, label или none. Не зависит от видимости блока.
  function adSign(element) {
    const has = selector => element.matches(selector) || element.querySelector(selector);
    if (element.closest(adSlots) || element.querySelector(adSlots)) return 'slot';
    if (has(adFrames)) return 'frame';
    if (has(adLinks)) return 'link';
    return hasLabel(element) ? 'label' : 'none';
  }

  function describe(element) {
    const rect = element.getBoundingClientRect();
    const size = value => Math.min(100000, Math.max(0, Math.round(value)));
    return { tag: element.localName, width: size(rect.width), height: size(rect.height), sign: adSign(element) };
  }

  // Атрибут годится как опора, если он единственный на странице и не похож
  // на сгенерированный: номера и хэши меняются и могут указывать на
  // конкретного пользователя или объект.
  function anchor(node) {
    for (const name of stableAttributes) {
      const value = node.getAttribute(name);
      if (!value || /\d{3}/.test(value) || (value.match(/\d/g)?.length ?? 0) > 3) continue;
      const selector = `[${name}="${value}"]`;
      if (ruleSelector.test(selector) && document.querySelectorAll(selector).length === 1) return selector;
    }
    return null;
  }

  function buildSelector(element) {
    const parts = [];
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      const start = anchor(node);
      if (start) return [start, ...parts].join(' > ');
      let position = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.localName === node.localName) position++;
      }
      parts.unshift(`${node.localName}:nth-of-type(${position})`);
    }
    return ['body', ...parts].join(' > ');
  }

  globalThis.ymabBlocks = Object.freeze({ adSign, describe, buildSelector });
})();
