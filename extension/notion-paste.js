(() => {
  const marker = globalThis.notionHybridMarker;
  const request = globalThis.notionHybridRequest;
  const STAGED_MARKER = "nhcStageMarker";
  let known;
  let markerChanged = false;
  void chrome.storage.local.get(STAGED_MARKER).then((items) => { if (!markerChanged) known = items[STAGED_MARKER]; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.hasOwn(changes, STAGED_MARKER)) {
      markerChanged = true;
      known = changes[STAGED_MARKER].newValue;
    }
  });
  let active = false;
  let timeout;
  const sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay));
  const editorSelector = '[contenteditable="true"],[contenteditable="plaintext-only"]';

  function show(message, error = false) {
    let toast = document.getElementById("nhc-web-status");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "nhc-web-status";
      toast.setAttribute("role", "status");
      toast.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;max-width:400px;padding:12px 16px;border-radius:8px;color:#fff;font:14px/1.45 system-ui;box-shadow:0 6px 24px #0005";
      document.documentElement.append(toast);
    }
    toast.style.background = error ? "#8e3029" : "#222";
    toast.textContent = message;
    clearTimeout(timeout);
    timeout = setTimeout(() => toast.remove(), error ? 10000 : 5000);
  }

  function elementFor(node) {
    return node instanceof Element ? node : node?.parentElement;
  }

  function pageTheme(editor) {
    for (let element = editor; element; element = element.parentElement) {
      const channels = getComputedStyle(element).backgroundColor.match(/[\d.]+/g)?.map(Number) || [];
      if (channels.length < 3 || (channels[3] ?? 1) < .94) continue;
      const [r, g, b] = channels;
      return (299 * r + 587 * g + 114 * b) / 1000 < 135;
    }
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    return scheme === "dark" ? true : scheme === "light" ? false : undefined;
  }

  function targetAt(event, page) {
    const target = elementFor(event.composedPath()[0]);
    const blocked = 'input,textarea,nav,aside,[role="navigation"],[role="dialog"],[role="menu"],[role="search"],[role="combobox"],[aria-modal="true"]';
    if (!target?.isContentEditable || target.closest(blocked)) return null;
    const editor = target.closest(editorSelector);
    if (!editor) return null;

    // Notion can put multiple blocks inside a single editable root.
    const caret = elementFor(document.getSelection()?.focusNode);
    const point = caret?.isContentEditable && editor.contains(caret) && !caret.closest(blocked) ? caret : target;
    const row = point.closest("[data-block-id]");
    const own = marker.normalize(row?.getAttribute("data-block-id"));
    if (own === page) return null;
    if (!own) return editor.closest(".notion-page-content") ? { page, anchors: [], dark: pageTheme(editor) } : null;
    const anchors = new Set([own]);
    for (let cursor = row.previousElementSibling, i = 0; cursor && i < 6; cursor = cursor.previousElementSibling, i++) {
      const block = cursor.matches("[data-block-id]") ? cursor : cursor.querySelector("[data-block-id]");
      const id = marker.normalize(block?.getAttribute("data-block-id"));
      if (id && id !== page) anchors.add(id);
    }
    return { page, anchors: Array.from(anchors), dark: pageTheme(editor) };
  }

  async function deliver(key, position) {
    active = true;
    show("Notion에 본문·시각화·수식을 추가하고 있습니다.");
    try {
      const started = await request("NHC_PASTE", { key, ...position });
      if (started.duplicate && started.phase === "done") {
        show("이미 붙여넣은 복사입니다. 다시 넣으려면 ChatGPT에서 N을 다시 누르세요.");
        return;
      }
      for (let i = 0; i < 850; i++) {
        const result = await request("NHC_PASTE_STATUS", { key });
        if (result.phase === "approval") {
          show(result.message || "일부 파일을 업로드하지 못했습니다.",true);
          clearTimeout(timeout);
          const toast = document.getElementById("nhc-web-status");
          const accepted = await new Promise(resolve => {
            for (const [label,value] of [["취소",false],["준비된 항목 삽입",true]]) {
              const button=document.createElement("button");
              button.type="button";button.dataset.nhcApprove="";
              button.style.cssText="margin:8px 4px 0;padding:4px 8px";
              button.textContent=label;button.onclick=()=>resolve(value);toast.append(button);
            }
          });
          if (!accepted) { show("붙여넣기를 취소했습니다."); return; }
          await request("NHC_PASTE", { key, ...position, approve: result.errors.length });
          continue;
        }
        if (result.phase === "done") {
          globalThis.nhcRefreshInlineCharts?.();
          show(result.message + " 보이지 않으면 페이지를 새로고침하세요.", Boolean(result.partial));
          if (result.errors?.length || result.batches?.length) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "전송 진단 복사";
            button.style.cssText = "display:block;margin-top:8px;padding:4px 8px";
            const report = { packageId: key, packageVersion: "0.5.8", errors: result.errors, preparation:result.preparation, assets:result.assets, batches:result.batches };
            button.onclick = () => navigator.clipboard.writeText(JSON.stringify(report, null, 2)).then(
              () => { button.textContent = "복사 완료"; }, () => { button.textContent = "진단 복사 실패"; }
            );
            document.getElementById("nhc-web-status")?.append(button);
          }
          return;
        }
        if (["failed", "uncertain", "unknown"].includes(result.phase)) {
          show(result.message || "복사 데이터가 만료되었습니다.", true);
          if (result.lastBatch) {
            const diagnostic = document.createElement("button");
            diagnostic.type = "button";
            diagnostic.textContent = "전송 진단 복사";
            diagnostic.onclick = () => navigator.clipboard.writeText(JSON.stringify({packageId:key,phase:result.phase,lastBatch:result.lastBatch,batches:result.batches},null,2));
            document.getElementById("nhc-web-status")?.append(diagnostic);
          }
          return;
        }
        if (result.progress) {
          const { uploaded, assets, inserted, blocks } = result.progress;
          show("파일 " + uploaded + "/" + assets + " 처리 · 블록 " + inserted + "/" + blocks + " 삽입");
        }
        await sleep(700);
      }
      throw new Error("전송이 아직 진행 중입니다. 중복을 피하려면 페이지에서 결과를 먼저 확인하세요.");
    } catch (error) {
      show(error.message || String(error), true);
    } finally {
      active = false;
    }
  }

  function onPaste(event) {
    if (!globalThis.notionHybridRuntimeReady()) {
      window.removeEventListener("paste", onPaste, true);
      return;
    }
    if (!event.isTrusted || !event.clipboardData) return;
    const key = marker.identify(event.clipboardData.getData("text/html"), event.clipboardData.getData("text/plain"));
    if (!key) return;
    if (known?.key !== key || known.expires <= Date.now()) return;
    const url = new URL(location.href);
    const page = marker.pageId(url);
    const position = page ? targetAt(event, page) : null;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!position) {
      show(url.searchParams.has("p")
        ? "Notion 항목을 전체 페이지로 연 뒤 본문에서 Ctrl+V를 누르세요."
        : "붙여넣을 Notion 페이지의 본문에 커서를 놓고 Ctrl+V를 누르세요.", true);
      return;
    }
    if (!active) void deliver(key, position);
  }
  window.addEventListener("paste", onPaste, true);
})();
