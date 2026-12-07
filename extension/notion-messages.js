const CHAT_HOSTS = new Set(["chatgpt.com", "www.chatgpt.com", "chat.openai.com"]);
const NOTION_HOSTS = new Set(["www.notion.so", "notion.so", "www.notion.com", "notion.com", "app.notion.com"]);

function permittedTab(sender, hosts) {
  if (!sender.tab || sender.frameId !== 0) return false;
  try {
    const url = new URL(sender.url);
    return url.protocol === "https:" && hosts.has(url.hostname);
  } catch {
    return false;
  }
}

async function handleNotionMessage(message, sender) {
  const options = sender.url === chrome.runtime.getURL("options.html");
  const chat = permittedTab(sender, CHAT_HOSTS);
  const marker = globalThis.notionHybridMarker;
  switch (message.type) {
    case "NHC_CONNECT_DIRECT":
      if (!options) break;
      await connectDirect(message.token);
      return { ok: true };
    case "NHC_DISCONNECT_DIRECT":
      if (!options) break;
      await disconnectDirect();
      return { ok: true };
    case "NHC_SETTINGS_STATUS":
      if (!options) break;
      return { ok: true, direct: await hasDirectConnection() };
    case "NHC_OPTIONS":
      if (!chat) break;
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    case "NHC_PAGE_PROGRESS": {
      if (!permittedTab(sender,NOTION_HOSTS)) break;
      const page=marker.pageId(new URL(sender.url));
      const ids=Array.isArray(message.ids) && message.ids.length<=32 ? message.ids.map(marker.normalize).filter(Boolean) : [];
      if (!page || !ids.length) break;
      return {ok:true,groups:await readPageProgress(page,ids)};
    }
    case "NHC_CHART_LIST":
      if (!options) break;
      return { ok: true, charts: await listSavedCharts() };
    case "NHC_CHART_OPEN": {
      if (!options) break;
      const record = await readSavedChart(message.id);
      const chart = record.visual.chart;
      return { ok: true, chart: { id: record.id, revision: record.revision, pending: record.pending,
        columns: chart?.columns, edits: chart?.edits, original: chart?.rows, rows: chart?.currentRows || chart?.rows,
        card: record.visual.card, series:record.visual.seriesCharts, functionModel:record.visual.model?.limits ? {
          base:record.visual.model.values, saved:record.visual.model.currentValues, limits:record.visual.model.limits } : null } };
    }
    case "NHC_PAGE_CHARTS":
    case "NHC_PAGE_CHART_OPEN":
    case "NHC_PAGE_CHART_SAVE": {
      if (!permittedTab(sender,NOTION_HOSTS)) break;
      const page=marker.pageId(new URL(sender.url));
      if (!page) break;
      if(message.type==="NHC_PAGE_CHARTS")return {ok:true,charts:(await listSavedCharts()).filter(record=>record.page===page&&record.chartControls)};
      const record=await readSavedChart(message.id);
      if(record.page!==page || !(record.visual.chart || record.visual.seriesCharts?.length || record.visual.model || record.visual.widget)) break;
      if(message.type==="NHC_PAGE_CHART_SAVE")return {ok:true,revision:await saveSavedChart(record.id,message.revision,message.rows,message.edited)};
      const prepared=await globalThis.notionHybridBuildHtml(record.visual,false);
      return {ok:true,html:prepared,revision:record.revision,pending:Boolean(record.pending),theme:record.visual.theme};
    }
    case "NHC_CHART_SAVE":
      if (!options) break;
      return { ok: true, revision: await saveSavedChart(message.id, message.revision, message.rows, message.edited) };
    case "NHC_IMAGE_READ":
      if (!chat) break;
      return readGrantedImage(message.source);
    case "NHC_CONNECTION":
      if (!chat) break;
      return { ok: true, connected: await hasDirectConnection() };
    case "NHC_STAGE_BEGIN":
    case "NHC_STAGE_ASSET":
    case "NHC_STAGE_CANCEL": {
      if (!chat) break;
      const key = marker.normalize(message.key);
      if (!key) throw new Error("복사 데이터를 식별할 수 없습니다.");
      await changeDirectData(() => {
        if (message.type === "NHC_STAGE_BEGIN") return beginDirectStage(key);
        if (message.type === "NHC_STAGE_CANCEL") return cancelDirectStage(key);
        return stageDirectAsset(key, message);
      });
      return { ok: true };
    }
    case "NHC_DRAFT":
    case "NHC_STAGE": {
      if (!chat) break;
      const key = marker.normalize(message.key);
      if (!key) throw new Error("복사 데이터를 식별할 수 없습니다.");
      await stageDirectCopy(key, message.bundle, message.type === "NHC_DRAFT");
      return { ok: true };
    }
    case "NHC_PASTE":
    case "NHC_PASTE_STATUS": {
      if (!permittedTab(sender, NOTION_HOSTS)) break;
      const key = marker.normalize(message.key);
      if (!key) throw new Error("복사 데이터를 식별할 수 없습니다.");
      if (message.type === "NHC_PASTE_STATUS") return directPasteStatus(key);
      const page = marker.normalize(message.page);
      if (!page || marker.pageId(new URL(sender.url)) !== page) {
        throw new Error("현재 Notion 페이지가 바뀌었습니다. 해당 페이지 본문에서 다시 붙여넣으세요.");
      }
      const anchors = Array.isArray(message.anchors)
        ? message.anchors.slice(0, 8).map(marker.normalize).filter(Boolean) : [];
      return startDirectPaste(key, page, anchors, typeof message.dark === "boolean" ? message.dark : undefined, message.approve);
    }
  }
  throw new Error("이 탭에서 처리할 수 없는 Notion 요청입니다.");
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || typeof message?.type !== "string" || !message.type.startsWith("NHC_")) return;
  void handleNotionMessage(message, sender).then(respond, (error) => respond({
    ok: false, error: error.message || "Notion 요청을 처리하지 못했습니다."
  }));
  return true;
});

