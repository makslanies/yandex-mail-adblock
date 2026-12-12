async function captureRulePreview(tab, bounds) {
  if (!Array.isArray(bounds) || bounds.length !== 4 ||
      !bounds.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) return null;
  const [left, top, right, bottom] = bounds;
  if (right <= left || bottom <= top) return null;

  const isActive = async () => {
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    return active?.id === tab.id && (!active.url || !tab.url || active.url === tab.url);
  };
  if (!await isActive()) return null;
  const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  if (!await isActive()) return null;

  const bitmap = await createImageBitmap(await (await fetch(screenshot)).blob());
  try {
    const width = (right - left) * bitmap.width;
    const height = (bottom - top) * bitmap.height;
    const scale = Math.min(1, 240 / width, 140 / height);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)));
    canvas.getContext('2d').drawImage(bitmap, left * bitmap.width, top * bitmap.height,
      width, height, 0, 0, canvas.width, canvas.height);
    const data = await canvas.convertToBlob({ type: 'image/webp', quality: 0.65 });
    if (data.size > 24 * 1024) return null;
    const bytes = new Uint8Array(await data.arrayBuffer());
    return 'data:' + data.type + ';base64,' + btoa(String.fromCharCode(...bytes));
  } finally {
    bitmap.close();
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type !== 'capture-rule-preview' || !sender.tab || sender.frameId !== 0 ||
      sender.documentLifecycle !== 'active') return;
  captureRulePreview(sender.tab, message.bounds).then(respond, () => respond(null));
  return true;
});
