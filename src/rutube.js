(() => {
  const origins = location.ancestorOrigins;
  const topOrigin = origins[origins.length - 1];
  if (!/^https:\/\/(ya|yandex)\.ru$/.test(topOrigin)) return;
  if (origins.length !== 1 && !(origins.length === 2 && origins[0] === 'https://yastatic.net')) return;

  const ad = '[data-testid="advert-banner"], #raichu-banner, [class*="advert-module__advert"]';
  const skip = 'button[data-testid="advert-skip"][aria-label="Пропустить рекламу"]';
  const style = document.createElement('style');
  const clicked = new WeakSet();
  function isAdVideo(video) {
    return /advert|raichu/i.test(video.className) || !!video.closest('[class*="advert-module"]');
  }
  function skipAds() {
    for (const button of document.querySelectorAll(skip)) {
      if (button.disabled) {
        clicked.delete(button);
      } else if (!clicked.has(button) && button.getClientRects().length &&
                 getComputedStyle(button).visibility === 'visible') {
        clicked.add(button);
        button.click();
      }
    }
    for (const video of document.querySelectorAll('video')) {
      if (!isAdVideo(video) || video.ended || !(video.duration > 0)) continue;
      video.muted = true;
      if (video.currentTime < video.duration - 0.3) {
        try { video.currentTime = video.duration - 0.3; } catch {}
      }
    }
  }

  let active = false;
  const observer = new MutationObserver(skipAds);
  function onMedia() { if (active) skipAds(); }
  const defaults = { enabled: true, yaRuEnabled: true, videoEnabled: true, debug: false };
  async function refresh() {
    const settings = await chrome.storage.local.get(defaults);
    active = false;
    observer.disconnect();
    style.remove();
    if (!settings.enabled || settings.videoEnabled === false || (topOrigin === 'https://ya.ru' && !settings.yaRuEnabled)) return;
    style.textContent = settings.debug
      ? ad + ' { outline: 3px solid red !important; }'
      : ad + ' { display: none !important; }';
    document.documentElement.append(style);
    if (settings.debug) return;
    active = true;
    observer.observe(document, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['disabled', 'hidden', 'class', 'aria-label', 'data-testid']
    });
    skipAds();
  }
  document.addEventListener('loadedmetadata', onMedia, true);
  document.addEventListener('durationchange', onMedia, true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(defaults).some(key => key in changes)) refresh();
  });
  refresh();
})();
