chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.tab || sender.id !== chrome.runtime.id || message?.type !== "RASTERIZE_CLONE_OFFSCREEN") return;
  globalThis.notionHybridRasterize(message.visual)
    .then((capture) => respond({ ok: true, capture }))
    .catch((error) => respond({ ok: false, error: error.message }));
  return true;
});
