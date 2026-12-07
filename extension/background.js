importScripts("paste-marker.js", "media-source.js", "chart-runtime.js", "card-runtime.js", "control-runtime.js", "widget-runtime.js", "interactive-html.js", "notion-writer.js", "notion-direct.js", "notion-packet.js", "chart-storage.js", "notion-messages.js");

async function readGrantedImage(source) {
  let url;
  try { url = new URL(source); } catch { throw new Error("image_source"); }
  const scope = url.origin + "/*";
  if (url.protocol !== "https:" || url.username || url.password || url.hash || typeof source!=="string" || source.length>8000
    || !(globalThis.nhcMediaSource.imageProxy(source)
      || chrome.runtime.getManifest().optional_host_permissions.includes(scope)
        && await chrome.permissions.contains({origins:[scope]}))) throw new Error("image_access_not_granted");
  const response=await fetch(url,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
    headers:{Accept:"image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8"},
    cache:"no-store",signal:AbortSignal.timeout(8500)});
  const type=response.headers.get("Content-Type")?.split(";",1)[0] || "";
  const limit=12*1024*1024;
  if(!response.ok||!/^image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml)$/i.test(type)
    || Number(response.headers.get("Content-Length"))>limit||!response.body)throw new Error("image_http_or_type");
  const reader=response.body.getReader();
  const chunks=[];
  let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>limit)throw new Error("image_size");
      chunks.push(value);
    }
  }finally { await reader.cancel().catch(()=>{}); }
  if(!size)throw new Error("image_empty");
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const pieces=[];
  for(let i=0;i<bytes.length;i+=8192)pieces.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
  return {ok:true,type,data:btoa(pieces.join(""))};
}

async function injectAndSend(tab, message) {
  if (!tab || typeof tab.id !== "number") return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["vendor/katex.min.js", "vendor/katex-css.js", "visual-model.js", "widget-source.js", "widget-runtime.js", "chart-data.js", "xlsx-reader.js", "plotly-labels.js", "control-runtime.js", "card-model.js", "control-extractor.js", "notion-preview.js", "media-source.js", "image-extractor.js", "code-extractor.js", "notion-blocks.js", "paste-marker.js", "extension-message.js", "content.js"]
    });
    await chrome.tabs.sendMessage(tab.id, message);
  } catch (error) {
    console.warn("ChatGPT to Notion: could not reach this tab", error);
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#b42318" });
    await chrome.action.setTitle({ tabId: tab.id, title: "Open a ChatGPT conversation, then try again" });
  }
}

chrome.action.onClicked.addListener((tab) => {
  void injectAndSend(tab, { type: "COPY_HYBRID" });
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (command === "copy-hybrid") {
    await injectAndSend(tab, { type: "COPY_HYBRID" });
  } else if (command === "manual-capture") {
    await injectAndSend(tab, { type: "START_MANUAL_CAPTURE" });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "CAPTURE_VISIBLE" || sender.id !== chrome.runtime.id || !permittedTab(sender, CHAT_HOSTS)) return;
  captureSourceTab(sender.tab)
    .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
    .catch((error) => {
      const detail = error.message || String(error);
      const needsActivation = /activeTab|<all_urls>|permission.*captureVisibleTab/i.test(detail);
      sendResponse({ ok: false, error: detail, needsActivation });
    });
  return true;
});

let creatingRenderer;
let rendererJobs = 0;
let closeRendererTimer;
let closingRenderer;

async function ensureRenderer() {
  if (closingRenderer) await closingRenderer;
  if (!creatingRenderer) {
    const path = "rasterizer.html";
    creatingRenderer = (async () => {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [chrome.runtime.getURL(path)]
      });
      if (!contexts.length) {
        await chrome.offscreen.createDocument({
          url: path, reasons: ["BLOBS"], justification: "Convert a copied HTML or SVG visual into a PNG file."
        });
      }
    })().finally(() => { creatingRenderer = null; });
  }
  await creatingRenderer;
}

async function renderInBackground(visual) {
  rendererJobs++;
  clearTimeout(closeRendererTimer);
  try {
    await ensureRenderer();
    return await chrome.runtime.sendMessage({ type: "RASTERIZE_CLONE_OFFSCREEN", visual });
  } finally {
    rendererJobs--;
    if (!rendererJobs) {
      closeRendererTimer = setTimeout(() => {
        if (!rendererJobs) {
          closingRenderer = chrome.offscreen.closeDocument().catch(() => {}).finally(() => { closingRenderer = null; });
        }
      }, 5000);
    }
  }
}

async function captureSourceTab(tab) {
  if (tab?.id == null || tab.windowId == null) throw new Error("The source tab is unavailable.");
  const checkActive = async () => {
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    if (active?.id !== tab.id) throw new Error("Keep the ChatGPT tab active until copying completes.");
  };
  await checkActive();
  const png = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  await checkActive();
  return png;
}

