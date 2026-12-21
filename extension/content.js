(() => {
  if (window.__notionHybridCopyVersion === "0.5.8") return;
  window.__notionHybridCopyVersion = "0.5.8";

  globalThis.notionHybridChartFiles = new WeakMap();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const CHAT_HOSTS = new Set(["chatgpt.com", "www.chatgpt.com", "chat.openai.com"]);
  const ASSISTANT_SELECTOR = [
    '[data-message-author-role="assistant"]',
    '[data-author-role="assistant"]',
    '[data-turn="assistant"]',
    '[data-testid="assistant-message"]'
  ].join(",");
  const OTHER_ROLE_SELECTOR = [
    '[data-message-author-role]:not([data-message-author-role="assistant"])',
    '[data-author-role]:not([data-author-role="assistant"])',
    '[data-turn="user"]',
    '[data-testid="user-message"]',
    ".user-message-bubble-color",
    ".user-message",
    ".bg-token-message-user-bg"
  ].join(",");
  const TURN_SELECTOR = '[data-turn], [data-testid^="conversation-turn-"], article, [data-message-id]';
  const CHAT_REGION = 'main, [role="main"], #thread';
  const BODY_SELECTOR = '.markdown, .prose, [data-message-content], [data-testid="message-content"]';
  const CONTENT_BLOCK_SELECTOR = 'p, table, pre, blockquote, ul, ol, h1, h2, h3, h4, h5, h6';
  const COPY_ACTION_SELECTOR = '[data-testid="copy-turn-action-button"], [data-testid="copy-response-button"]';
  const EDIT_ACTION_SELECTOR = '[data-testid="edit-turn-action-button"], [data-testid="edit-message-button"]';
  const RESPONSE_ACTION_SELECTOR =
    '[data-testid="good-response-turn-action-button"], [data-testid="bad-response-turn-action-button"], [data-testid="voice-play-turn-action-button"], [data-testid="read-aloud-turn-action-button"], [data-testid="read-aloud-button"]';
  const COMPOSER_SELECTOR = '#prompt-textarea, textarea, input, select, [role="textbox"][contenteditable]';
  const PDF_ACTION_SELECTOR = '[id^="acrobat-chatgpt-"],[data-testid^="acrobat-chatgpt-"]';
  const COPY_OMIT_SELECTOR =
    'button, [role="toolbar"], nav, form, script, style, [data-testid$="-action-button"], [data-testid="copy-button"], [data-notion-hybrid-control],' + PDF_ACTION_SELECTOR + ',' + COMPOSER_SELECTOR;

  function isPdfAction(node) {
    if (!node.matches('button,a,[role="button"]')) return false;
    const label = (node.getAttribute("aria-label") || node.getAttribute("title") || node.textContent).trim();
    return /^(?:(?:채팅을\s*)?PDF로\s*변환|convert(?:\s+(?:chat|response))?\s+to\s+PDF)$/i.test(label);
  }
  const MATH_SELECTOR = ".katex, .katex-display, mjx-container, [data-latex], [data-tex], [data-math-display]";
  const VISUAL_SELECTOR = [
    "iframe",
    "canvas",
    "figure",
    "[data-visualization-model]:not(script)",
    ".recharts-wrapper",
    ".vega-embed",
    ".plotly",
    ".mermaid",
    '[data-testid*="chart"]',
    '[data-d-component*="chart"]',
    '[data-testid*="visualization"]',
    '[data-testid*="diagram"]',
    '[data-testid*="widget"]'
  ].join(",");

  function showToast(message, isError = false, duration = 4200) {
    const old = document.getElementById("__notion_hybrid_copy_toast");
    old?.remove();
    const toast = document.createElement("div");
    toast.id = "__notion_hybrid_copy_toast";
    toast.textContent = message;
    Object.assign(toast.style, {
      position: "fixed",
      right: "20px",
      bottom: "20px",
      zIndex: "2147483647",
      maxWidth: "min(480px, calc(100vw - 40px))",
      padding: "12px 16px",
      borderRadius: "10px",
      background: isError ? "#8f1d18" : "#202123",
      color: "#fff",
      boxShadow: "0 4px 20px rgba(0,0,0,.28)",
      font: "14px/1.4 system-ui, sans-serif"
    });
    document.documentElement.appendChild(toast);
    setTimeout(() => toast.remove(), duration);
  }

  function isRendered(element) {
    const style = getComputedStyle(element);
    return style.visibility === "visible" && (element.getClientRects().length > 0 || style.display === "contents");
  }

  function isTextBlock(block) {
    if (block.closest(COPY_OMIT_SELECTOR + ", .sr-only, .visually-hidden")) return false;
    return isRendered(block) && Boolean((block.innerText ?? block.textContent).trim());
  }

  function imageTrigger(image) {
    const button = image.closest('button,[role="button"]');
    if (!button || isPdfAction(button) || button.closest('nav, [role="toolbar"], [data-notion-hybrid-control], [data-testid$="-action-button"]')) return null;
    return image.matches("img") ? button : null;
  }

  function isEmptyImage(image) {
    return !globalThis.nhcImageExtractor.address(image) && !image.naturalWidth
      && !image.alt.trim() && !image.srcset && !image.closest("picture")?.querySelector("source[srcset]");
  }

  function isCitationIcon(image) {
    const chip=image.closest('a,button,[role="button"],[data-testid*="citation"],[data-d-component*="citation"]');
    if(!chip || !chip.textContent.trim() || !chip.closest("p,li"))return false;
    const box=image.getBoundingClientRect();
    return box.width<=32&&box.height<=32;
  }

  function isVisualContent(visual) {
    if (visual.matches("img") && globalThis.nhcImageExtractor.address(visual)) {
      return !visual.closest("nav,[role=toolbar]") && isRendered(visual);
    }
    if (visual.closest(COPY_OMIT_SELECTOR + ', [role="button"]')) return false;
    const bounds = visual.getBoundingClientRect();
    return isRendered(visual) && bounds.width >= 32 && bounds.height >= 24;
  }

  function hasAnswerContent(element, before = null, requireBody = false) {
    if (!isRendered(element) || element.closest(OTHER_ROLE_SELECTOR + "," + COPY_OMIT_SELECTOR)) return false;
    const precedesButton = (node) => !before || (!node.contains(before)
      && Boolean(node.compareDocumentPosition(before) & Node.DOCUMENT_POSITION_FOLLOWING));
    for (const block of element.querySelectorAll(CONTENT_BLOCK_SELECTOR + "," + BODY_SELECTOR + ",.cm-content,.view-lines")) {
      if (precedesButton(block) && isTextBlock(block)) return true;
    }
    for (const visual of element.querySelectorAll("img, svg, " + VISUAL_SELECTOR)) {
      if (precedesButton(visual) && isVisualContent(visual)) return true;
    }
    if (requireBody) return false;
    // Marked responses sometimes use text nodes directly inside a div.
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue.trim() && precedesButton(node) && isTextBlock(node.parentElement)) return true;
    }
    return false;
  }

  function hasUserControls(turn) {
    if (turn.matches(OTHER_ROLE_SELECTOR) || turn.closest(OTHER_ROLE_SELECTOR)
      || turn.querySelector(OTHER_ROLE_SELECTOR + "," + EDIT_ACTION_SELECTOR)) return true;
    return Array.from(turn.querySelectorAll("button[aria-label], button[title]")).some((button) =>
      /^(edit( message| prompt)?|메시지 수정|프롬프트 수정|수정|편집)$/i.test(
        (button.getAttribute("aria-label") || button.title).trim()
      )
    );
  }

  function nativeCopyButtons(region) {
    const matches = Array.from(region.querySelectorAll(COPY_ACTION_SELECTOR + ', button[aria-label], button[title], [role="button"][aria-label]'))
      .filter((element) => {
        const button = element.closest('button, [role="button"]') || element;
        if (button.closest('nav, aside, header, form, pre, table, [data-notion-hybrid-control]')) return false;
        if (!isRendered(button)) return false;
        if (element.matches(COPY_ACTION_SELECTOR)) return true;
        return /^(copy( response| answer)?|복사(하기)?|답변 복사(하기)?)$/i.test(
          (button.getAttribute("aria-label") || button.getAttribute("title") || "").trim()
        );
      })
      .map((element) => element.closest('button, [role="button"]') || element);
    return Array.from(new Set(matches));
  }

  function findTurnForCopy(button, region) {
    const boundary = button.closest(TURN_SELECTOR);
    if (boundary && hasUserControls(boundary)) return null;
    if (boundary && boundary !== region && region.contains(boundary)
      && nativeCopyButtons(boundary).length === 1 && hasAnswerContent(boundary, button)) return boundary;
    // A saved turn may have no role or turn attributes. Find its own response
    // body above the native copy row without walking into the entire thread.
    for (let node = button.parentElement; node && node !== region; node = node.parentElement) {
      if (!region.contains(node) || hasUserControls(node)) break;
      if (nativeCopyButtons(node).length > 1) break;
      if (hasAnswerContent(node, button, true)) return node;
    }
    return null;
  }

  function findAnswers() {
    const candidates = new Map();
    for (const marker of document.querySelectorAll(ASSISTANT_SELECTOR)) {
      // Keep the whole marked response, including widgets outside the Markdown div.
      const container = marker.closest('[data-turn="assistant"], [data-testid^="conversation-turn-"]');
      const turn = container && !container.querySelector(OTHER_ROLE_SELECTOR) ? container : null;
      const candidate = turn || marker.closest('[data-message-author-role="assistant"]') || marker;
      if (hasAnswerContent(candidate)) candidates.set(candidate, null);
    }
    // Some layouts mark the response controls but omit the role on the turn.
    for (const action of document.querySelectorAll(RESPONSE_ACTION_SELECTOR)) {
      const turn = action.closest(TURN_SELECTOR);
      if (!turn || hasUserControls(turn)) continue;
      if (hasAnswerContent(turn, action)) candidates.set(turn, null);
    }
    for (const button of new Set(nativeCopyButtons(document))) {
      const region = button.closest(CHAT_REGION);
      const outer = button.closest(TURN_SELECTOR);
      const turn = region ? findTurnForCopy(button, region) : (candidates.has(outer) ? outer : null);
      if (turn && hasAnswerContent(turn)) candidates.set(turn, button);
    }
    const ordered = Array.from(candidates.keys()).filter((element, _, all) =>
      !all.some((other) => other !== element && other.contains(element))
    );
    ordered.sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    return ordered.map((answer) => ({ answer, anchor: candidates.get(answer) || nativeCopyButtons(answer)[0] || null }));
  }

  function getSelectedAnswer() {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0).cloneRange();
    const ancestor = range.commonAncestorContainer;
    const element = ancestor.nodeType === Node.ELEMENT_NODE ? ancestor : ancestor.parentElement;
    if (!element || element.closest("nav, form," + COMPOSER_SELECTOR)) return null;
    if (element.matches("html, body")) return null;
    // Include the surrounding tag for a partial paragraph or list item.
    return { answer: element.closest(".markdown") || element.parentElement || element, range };
  }

  function getScrollContainer(el) {
    let parent = el.parentElement;
    while (parent && parent !== document.body && parent !== document.documentElement) {
      const style = getComputedStyle(parent);
      if (/(auto|scroll|overlay)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 4) return parent;
      parent = parent.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  function saveScrollState(el) {
    const nodes = [];
    let node = el.parentElement;
    while (node && node !== document.documentElement) {
      if (node.scrollHeight > node.clientHeight + 4 || node.scrollWidth > node.clientWidth + 4) {
        nodes.push({ node, top: node.scrollTop, left: node.scrollLeft });
      }
      node = node.parentElement;
    }
    return {
      x: window.scrollX,
      y: window.scrollY,
      nodes
    };
  }

  function restoreScrollState(state) {
    window.scrollTo(state.x, state.y);
    for (const saved of state.nodes) {
      saved.node.scrollTop = saved.top;
      saved.node.scrollLeft = saved.left;
    }
  }

  function childPath(root, target) {
    const path = [];
    let node = target;
    while (node && node !== root) {
      const parent = node.parentNode;
      if (!parent) return null;
      path.unshift(Array.prototype.indexOf.call(parent.childNodes, node));
      node = parent;
    }
    return node === root ? path : null;
  }

  function followPath(root, path) {
    if (path == null) return null;
    let node = root;
    for (const index of path) node = node?.childNodes[index];
    return node || null;
  }

  function isLargeSvg(el) {
    const rect = el.getBoundingClientRect();
    return rect.width >= 180 && rect.height >= 80;
  }

  const searchImageFrame = '[data-d-component="image"],[class~="group/search-image"]';
  function imageFrameSource(node) {
    if (!node.matches(searchImageFrame)) return null;
    const pictures = [...node.querySelectorAll("img")].filter(image => !isEmptyImage(image));
    return pictures.length === 1 ? pictures[0] : null;
  }

  function imageLayout(element) {
    if (element.matches(BODY_SELECTOR + ",article,main") || element.closest("table,li,pre")) return null;
    const style = getComputedStyle(element);
    const kind = /(?:auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 4
      ? "carousel" : style.display.includes("grid") ? "grid" : style.display.includes("flex") ? "flex" : "";
    if (!kind) return null;
    const extras = [...element.children].filter(node=>node.matches("button,[role=button]")
      && !node.querySelector("img,canvas") && node.querySelector("svg") && !node.textContent.trim());
    const cells = [...element.children].filter(node=>isRendered(node) && !extras.includes(node));
    if (cells.length < 2 || cells.length > 60 || cells.some(cell => !cell.matches("img") && cell.querySelectorAll("img").length !== 1
      || cell.querySelector("canvas,iframe,table,form,pre")
      || cell.querySelectorAll(headings).length>1
      || [...cell.querySelectorAll("svg")].some(svg=>isLargeSvg(svg)))) return null;
    const groupId = crypto.randomUUID();
    const boxes = cells.map((cell, i) => {
      const box = cell.getBoundingClientRect();
      const image = cell.matches("img") ? cell : cell.querySelector("img");
      const css = getComputedStyle(image);
      return { id:groupId + "-" + i, i, left:box.left, top:box.top, width:box.width, height:box.height,
        fit:css.objectFit, position:css.objectPosition,
        caption:(cell.querySelector("figcaption")?.textContent || (!cell.matches("img") ? cell.textContent : "")).trim(),
        imageSize:[image.clientWidth,image.clientHeight], ratio:image.clientWidth / Math.max(1,image.clientHeight) };
    });
    if (boxes.some(box => box.width < 24 || box.height < 20)) return null;
    let rows = [];
    if(kind==="carousel"){
      for(let i=0;i<boxes.length;i+=3)rows.push(boxes.slice(i,i+3));
    }else{
      for (const box of boxes) {
        let row = rows.find(line => Math.abs(line[0].top - box.top) < 7);
        if (!row) rows.push(row = []);
        row.push(box);
      }
      rows.sort((a,b) => a[0].top - b[0].top);
      rows.forEach(row => row.sort((a,b) => a.left - b.left));
      rows=rows.flatMap(row=>Array.from({length:Math.ceil(row.length/4)},(_,i)=>row.slice(i*4,i*4+4)));
    }
    if (rows.every(row => row.length < 2) && kind !== "carousel") return null;
    const ordered = rows.flat();
    const simple = ordered.every((box,i) => box.i === i)
      && rows.every(row=>row.every((box,x)=>!x || box.left >= row[x-1].left+row[x-1].width-4));
    const spec = {groupId,kind,gap:[style.rowGap,style.columnGap], rows:rows.map((row,y) => {
      const width = row.reduce((sum,box) => sum + box.width,0);
      return row.map((box,x) => ({...box,row:y,column:x,widthRatio:box.width / width}));
    }), simple };
    return { spec, cells, extras };
  }

  function looksLikeCardGroup(element) {
    return Boolean(globalThis.nhcCards?.candidates(element));
  }

  function findBarChartCards(root) {
    const grouped = new Map();
    for (const bar of root.querySelectorAll("div, span, i")) {
      if (bar.closest("table, pre, code, form, button, " + MATH_SELECTOR)) continue;
      const { left, top, width, height } = bar.getBoundingClientRect();
      if (height < 2 || height > 35 || width < 32 || width / height < 3.5
        || bar.querySelector(CONTENT_BLOCK_SELECTOR) || bar.textContent.trim().length > 24) continue;
      const style = getComputedStyle(bar);
      const parentStyle = getComputedStyle(bar.parentElement);
      const accent = style.backgroundColor !== "rgba(0, 0, 0, 0)"
        && style.backgroundColor !== "transparent" && style.backgroundColor !== parentStyle.backgroundColor;
      if (!(accent || style.backgroundImage.startsWith("linear-gradient")) || !isRendered(bar)) continue;
      for (let box = bar.parentElement, depth = 0; box && box !== root && depth < 9; box = box.parentElement, depth++) {
        if (box.matches(BODY_SELECTOR + ",article,main")) break;
        if (!box.matches("div,section,figure,aside")) continue;
        if (!grouped.has(box)) grouped.set(box, []);
        grouped.get(box).push({ left, top, height });
      }
    }
    const enclosed = [];
    const groups = [];
    for (const [box, bars] of grouped) {
      if (bars.length < 3) continue;
      const r = box.getBoundingClientRect();
      const s = getComputedStyle(box);
      const aligned = bars.filter((bar) => bars.filter((other) => Math.abs(other.left - bar.left) <= 12).length >= 3);
      const lanes = [];
      for (const bar of aligned.sort((a, b) => a.top - b.top)) {
        if (!lanes.length || bar.top - lanes.at(-1).top >= 9) lanes.push(bar);
      }
      if (lanes.length < 3 || r.width < 160 || r.height > 1800) continue;
      const span = lanes.at(-1).top + lanes.at(-1).height - lanes[0].top;
      if (span < r.height * 0.25) continue;
      if (parseFloat(s.borderTopWidth) > 0 && (parseFloat(s.paddingTop) >= 4 || parseFloat(s.borderRadius) >= 4)) {
        enclosed.push(box);
      } else if (box.children.length >= 2 && box.querySelectorAll("p").length <= 3) {
        groups.push(box);
      }
    }
    return enclosed.concat(groups.filter((box) => !enclosed.some((card) => box.contains(card) || card.contains(box))));
  }

  function visualBoundary(visual, root) {
    const inner = visual.getBoundingClientRect();
    for (let shell = visual.parentElement, level = 0; shell && shell !== root && level < 4; shell = shell.parentElement, level++) {
      if (!root.contains(shell) || shell.matches(BODY_SELECTOR + ",article,main,table,pre,p,li,blockquote")) break;
      if (shell.matches("figure")) return shell;
      if (!shell.matches("div,section,aside")) continue;
      const style = getComputedStyle(shell);
      const bounds = shell.getBoundingClientRect();
      const hasBorder = parseFloat(style.borderTopWidth) > 0 || parseFloat(style.borderLeftWidth) > 0;
      const hasRadius = parseFloat(style.borderTopLeftRadius) > 0;
      const roomy = bounds.height <= inner.height * 1.32 + 36 && bounds.width <= inner.width * 1.35 + 60;
      const otherBlock = Array.from(shell.querySelectorAll(CONTENT_BLOCK_SELECTOR + ",img,svg,iframe,canvas"))
        .some((node) => node !== visual && !visual.contains(node) && !node.contains(visual)
          && !(node.matches("svg") && !isLargeSvg(node) && !node.textContent.trim())
          && (isRendered(node) && !node.closest(COPY_OMIT_SELECTOR)));
      if (hasBorder && hasRadius && roomy && !otherBlock) return shell;
    }
    return visual;
  }

  const answerBoundary = [ASSISTANT_SELECTOR, BODY_SELECTOR, "[data-message-id]", "[data-turn]", '[data-testid^="conversation-turn-"]', 'main,[role="main"]'].join(",");
  const headings = "h1,h2,h3,h4,h5,h6";
  const checkboxSelector = 'input[type="checkbox"],[role="checkbox"]';
  const fieldsSelector = 'input[type="text"],input[type="number"],input:not([type]),select,textarea';
  const widgetSelector = 'input[type="range"],[role="slider"],input[type="radio"],[role="radio"],' + checkboxSelector + "," + fieldsSelector;
  const taskCompanions = 'input:not([type="checkbox"]),[role="slider"],[role="radio"],select,textarea,canvas,iframe,[data-visualization-model]';

  function nativeTasks(answer) {
    const tasks = new Map();
    const verified = new Map();
    for (const check of answer.querySelectorAll(checkboxSelector)) {
      if (check.closest(OTHER_ROLE_SELECTOR) || !isRendered(check)) continue;
      const state = check.matches("input") ? check.indeterminate ? "mixed" : String(check.checked) : check.getAttribute("aria-checked");
      if (!["true","false","mixed"].includes(state)) continue;
      const item = check.closest("li");
      if (item && answer.contains(item)) {
        if (!tasks.has(item)) tasks.set(item, { check, state });
        continue;
      }
      if (state === "mixed") continue;
      const owner = widgetOwner(check, answer) || check.closest("form,fieldset,[role=group]");
      if (owner?.querySelector(taskCompanions) || owner?.matches("[data-visualization-model]")) continue;
      if (owner && !verified.has(owner)) verified.set(owner, Boolean(globalThis.nhcControlExtractor.inspect([owner]).progress));
      if (verified.get(owner)) continue;

      const candidates = [check.closest("label"), ...(check.labels || [])];
      for (let node = check.parentElement; node && node !== (owner || answer) && node !== answer; node = node.parentElement) {
        if (node.matches(answerBoundary) || !answer.contains(node)) break;
        if (node.querySelectorAll(checkboxSelector).length > 1 || node.querySelector(taskCompanions + ",p,table,ul,ol,img," + headings)) break;
        candidates.push(node);
      }
      const row = candidates.find(node => node && answer.contains(node) && node.textContent.trim()) || check;
      if (!row || tasks.has(row)) continue;
      const labels = check.getAttribute("aria-labelledby")?.split(/\s+/).map(id => answer.ownerDocument.getElementById(id))
        .filter(node => node && answer.contains(node)).map(node => node.textContent.trim()).join(" ");
      const name = labels || check.getAttribute("aria-label") || row.textContent.trim();
      if (name && name.length <= 500) tasks.set(row, { check, state, name });
    }
    return tasks;
  }
  const semanticVisual = 'figure,fieldset,.mermaid,.plotly,.recharts-wrapper,.vega-embed,[data-visualization-model]:not(script),[data-testid*="chart"],[data-testid*="diagram"],[data-testid*="widget"]';
  function blockCounts(node) {
    return {headings:node.querySelectorAll(headings).length, paragraphs:node.querySelectorAll("p").length,
      tables:node.querySelectorAll("table").length, code:globalThis.nhcCodeExtractor.roots(node).length,
      frames:node.querySelectorAll("iframe").length, images:node.querySelectorAll("img").length,
      svg:node.querySelectorAll("svg").length, controls:node.querySelectorAll(widgetSelector).length};
  }

  function isWidgetCard(node) {
    if (!node.matches("div,section,form,fieldset,figure,aside")
      || node.matches(answerBoundary) || node.closest("pre,code,table,li")) return false;
    if (node.matches("fieldset,figure")) return true;
    const style = getComputedStyle(node);
    return parseFloat(style.borderTopLeftRadius) >= 4
      && (parseFloat(style.borderTopWidth) >= 1 || !["transparent","rgba(0, 0, 0, 0)"].includes(style.backgroundColor));
  }

  function widgetOwner(control, answer) {
    for (let node = control.parentElement; node && node !== answer; node = node.parentElement) {
      if (node.matches(answerBoundary + ",pre,table,li")) break;
      if (!isWidgetCard(node)) continue;
      const bounds = node.getBoundingClientRect();
      if (bounds.width < 160 || bounds.height < 72) continue;
      const counts = blockCounts(node);
      if (counts.code || counts.tables || counts.frames || counts.headings > 1 || counts.images > 1) continue;
      if (counts.controls >= 2 || node.querySelector("svg,canvas,progress,[role=progressbar]")
        || [...node.querySelectorAll("img")].some(img => img.clientWidth >= 120)) return node;
    }
    return null;
  }

  function boundaryProblem(node, root, counts) {
    if (node === root || node.matches(answerBoundary) || node.querySelector(answerBoundary)) return "answer_wrapper";
    if (counts.code || node.closest("pre,code,.cm-content,.view-lines")) return "code_editor";
    if (node.matches("img,svg,iframe,canvas,input")) return "";
    if (counts.tables && mixedCard(node)) return "native_mixed_card";
    if (framedDiagram(node)) return "";
    if (counts.frames > 1) return "independent_frames";
    if (counts.images > 1 && !counts.frames && !counts.controls && !node.querySelector("canvas")
      && ![...node.querySelectorAll("svg")].some(isLargeSvg)) {
      const layout = imageLayout(node);
      if (!layout || layout.spec.simple) return "image_gallery";
    }
    if (looksLikeCardGroup(node) && !counts.frames && !counts.tables && !counts.controls) return "";
    // An explicit child chart owns its labels and controls. Prose outside that
    // child belongs to the answer even if a parent has a chart-like class.
    const islands = [...node.querySelectorAll(semanticVisual + ",iframe")].filter(child => {
      const owner = child.parentElement.closest(semanticVisual + ",iframe");
      return owner === node || !owner || !node.contains(owner);
    });
    const outside = [...node.querySelectorAll(headings + ",p,table,pre,ul,ol,blockquote")].filter(block =>
      !islands.some(island => island.contains(block)) && !block.closest("svg,figcaption,fieldset,table td,table th")
      && !(block.matches("ul,ol") && block.closest(".sr-only,.visually-hidden,[hidden]")));
    if (islands.length > 1 && (outside.length || !node.matches("figure,fieldset") && !looksLikeCardGroup(node))) return "independent_visuals";
    const ownsDesign = node.matches(semanticVisual) || looksLikeCardGroup(node)
      || counts.controls > 0 && isWidgetCard(node);
    if (islands.length && !ownsDesign && outside.length) return "visual_and_document_siblings";
    if (outside.filter(b => b.matches(headings)).length > 1 && outside.some(b => b.matches("p,table,ul,ol,blockquote"))) return "multiple_document_sections";
    if (!ownsDesign && outside.some(b => b.matches("table,blockquote,ul,ol"))) return "native_document";
    if (!ownsDesign && outside.some(b => b.matches("p")) && (counts.images || counts.frames || outside.length > 1)) return "document_prose";
    if (counts.frames && counts.images && !node.matches("figure")) return "independent_media";
    return "";
  }

  function mixedCard(node) {
    if (!isWidgetCard(node) || !node.querySelector("img") || !node.querySelector("table") || !node.querySelector(MATH_SELECTOR)
      || node.querySelector("pre,iframe,input,textarea,form") || ![...node.querySelectorAll("svg")].some(isLargeSvg)) return false;
    return node.querySelectorAll("table").length===1 && node.querySelectorAll(headings).length<=4
      && Boolean(node.querySelector("h1,h2,h3,h4,strong,b"));
  }

  function framedDiagram(node) {
    if(!isWidgetCard(node) || node.querySelector("table,img,canvas,iframe,pre,input,button"))return false;
    const pictures=[...node.querySelectorAll("svg")].filter(isLargeSvg);
    if(pictures.length!==1 || !pictures[0].querySelector("line[marker-end],path[marker-end],marker"))return false;
    const box=node.getBoundingClientRect(), image=pictures[0].getBoundingClientRect();
    return box.height<=image.height*1.35+42 && !node.querySelector("h1,h2,h3,h4,h5,h6")
      && [...node.querySelectorAll("p,li")].filter(part=>!pictures[0].contains(part)).every(part=>part.textContent.trim().length<=110);
  }

  function hasVisualLayout(element) {
    if (element.matches(BODY_SELECTOR) || element.querySelector("pre")) return false;
    const style = getComputedStyle(element);
    const children = Array.from(element.children).filter(isRendered);
    const layout = style.display.includes("grid") || (style.display.includes("flex") && style.flexDirection.startsWith("row"));
    const group = children.filter(child => child.getBoundingClientRect().width >= 45 && (style.display.includes("grid") || child.matches("div,article,section,aside,figure,svg,img,label,fieldset")));
    const widgets = children.some(child => child.matches(widgetSelector)
      || child.matches("label") && child.querySelector(widgetSelector));
    return Boolean(widgets && !children.some((child) => child.matches("ul,ol") && !child.closest("form"))
      || layout && group.length >= 2 && group.length === children.length);
  }

  function collectVisuals(root, marked = new Set(), audit = new Map(), rejected = [], excluded = new Set(), tasks = nativeTasks(root), widgets=globalThis.nhcWidgetSource.find(root), widgetParts=[]) {
    const found = new Map();
    const add = (node, reason) => { if (!found.has(node)) found.set(node, reason); };
    for (const node of root.querySelectorAll(VISUAL_SELECTOR)) add(node, "visual_element");
    for (const card of findBarChartCards(root)) add(card, "bar_chart_card");
    for (const svg of root.querySelectorAll("svg")) {
      if (isLargeSvg(svg)) { add(svg,"svg"); add(visualBoundary(svg, root),"svg_frame"); }
    }
    for (const el of root.querySelectorAll("[data-testid], [class]")) {
      const hint = `${el.getAttribute("data-testid") || ""} ${el.className?.baseVal || el.className || ""}`;
      if (!/(^|[^a-z])(chart|visuali[sz]ation|diagram|widget|mermaid|flowchart|card-group|cards)([^a-z]|$)/i.test(String(hint))) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width >= 180 && rect.height >= 80) add(el,"visual_hint");
    }

    for (const element of root.querySelectorAll("div,section,article,aside,fieldset,figure,form")) {
      const rect = element.getBoundingClientRect();
      if (rect.width >= 160 && rect.height >= 72 && framedDiagram(element)) add(element,"framed_diagram");
      if (rect.width >= 160 && rect.height >= 72 && (isWidgetCard(element) || element.matches("form"))
        && element.querySelectorAll(fieldsSelector).length >= 2) add(element,"field_group");
      if (rect.width >= 160 && rect.height >= 72 && (looksLikeCardGroup(element) || hasVisualLayout(element))) add(element,"local_layout");
    }
    const imageFrames = new Map([...root.querySelectorAll(searchImageFrame)].map(frame=>[frame,imageFrameSource(frame)]).filter(([,image])=>image));
    for (const img of root.querySelectorAll("img")) {
      if (isCitationIcon(img)) continue;
      const source = globalThis.nhcImageExtractor.address(img);
      if (source?.protocol === "chrome-extension:") continue;
      const frame = img.closest(searchImageFrame);
      if (frame && imageFrames.get(frame) === img) found.set(frame,"search_image");
      else if (!isEmptyImage(img)) add(img, "original_image");
    }
    for (const link of root.querySelectorAll("a[href]")) {
      if (globalThis.nhcMediaSource.attachment(link)) add(link,"attachment");
    }
    for (const node of root.querySelectorAll("iframe,canvas")) { add(node, "media_element"); add(visualBoundary(node, root),"media_frame"); }
    for (const control of root.querySelectorAll(widgetSelector)) {
      if (control.closest("li") && !control.closest("fieldset,figure")) continue;
      const card = widgetOwner(control, root);
      if (card) add(card, "widget_card");
      else if (control.matches('input[type="range"],[role="slider"],input[type="checkbox"],[role="checkbox"]')) {
        add(control.closest("label") || control, "local_control");
      }
    }
    for (const element of marked) found.set(element, "manual_selection");
    for (const owner of widgets.keys()) found.set(owner,"verified_widget");

    const candidates = Array.from(found.keys()).filter((el) => {
      const widget=widgets.has(el);
      if (excluded.has(el) || el.closest(OTHER_ROLE_SELECTOR + "," + PDF_ACTION_SELECTOR)
        || !widget && ([...widgets.keys(),...widgetParts].some(owner=>owner.contains(el)||el.contains(owner))
          || [...tasks.keys()].some(row => el.contains(row) || row.contains(el)))) return false;
      const action = el.closest('button,a,[role="button"]');
      if (action && isPdfAction(action)) return false;
      const counts = blockCounts(el);
      const ownImage = imageFrames.has(el);
      const frame = el.closest(searchImageFrame);
      if (frame !== el && imageFrames.has(frame)) return false;
      if (!ownImage && [...imageFrames.keys()].some(imageFrame=>el.contains(imageFrame))
        && !el.querySelector("canvas,iframe") && ![...el.querySelectorAll("svg")].some(isLargeSvg)) return false;
      const problem = ownImage || widget ? "" : boundaryProblem(el,root,counts);
      const tag = el.localName;
      const safeTag = /^[a-z][a-z0-9]{0,11}$/.test(tag) ? tag : "element";
      const parent = el.parentElement;
      const position = parent ? Array.prototype.indexOf.call(parent.children,el) + 1 : 1;
      const entry = {selectedTag:safeTag, sanitizedSelector:safeTag+":nth-child("+position+")",
        classificationReason:found.get(el), descendantBlockCounts:counts,
        ancestorRole:el.closest(ASSISTANT_SELECTOR) ? "assistant" : "document", boundaryRejectedReason:problem || null};
      if (problem) { rejected.push(entry); return false; }
      audit.set(el,entry);
      const rect = el.getBoundingClientRect();
      if (el.matches("figure") && el.querySelectorAll("img").length === 1 && !hasVisualLayout(el) && el.querySelector("img") && !el.querySelector("canvas, iframe, svg")
        && !marked.has(el)) return false;
      if (el.closest("pre, code") || el.querySelector("pre")) return false;
      const smallImage = ownImage || el.matches("img") || found.get(el) === "attachment";
      const localControl = found.get(el) === "local_control";
      const scope = (smallImage && imageTrigger(el)?.parentElement)
        || (localControl || ["widget_card","field_group"].includes(found.get(el)) ? el.parentElement : el);
      return root !== el && root.contains(el) && (widget || smallImage || localControl || (rect.width >= 100 && rect.height >= 45) || marked.has(el))
        && isRendered(el) && (!scope.closest(COPY_OMIT_SELECTOR) || el.matches("svg,canvas") && action?.matches("button,[role=button]")
          || el.matches("form") && counts.controls >= 1 && !el.parentElement.closest(COPY_OMIT_SELECTOR))
        && !el.closest(".katex, .katex-display, mjx-container, math, [data-latex], [data-math-display]");
    }).sort((a, b) => {
      const position = a.compareDocumentPosition(b);
      if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });

    // All surviving containers have passed the document/ownership checks.
    const outermost = [];
    for (const candidate of candidates) {
      if (!marked.has(candidate) && Array.from(marked).some((el) => candidate.contains(el))) continue;
      if (outermost.some((existing) => existing === candidate || existing.contains(candidate))) continue;
      for (let index = outermost.length - 1; index >= 0; index--) {
        if (candidate.contains(outermost[index])) outermost.splice(index, 1);
      }
      outermost.push(candidate);
    }
    return outermost;
  }

  async function requestScreenshot() {
    const response = await chrome.runtime.sendMessage({ type: "CAPTURE_VISIBLE" });
    if (response?.needsActivation) {
      throw new CaptureActivationError();
    }
    if (!response?.ok) throw new Error(response?.error || "Chrome could not capture the visible tab.");
    return response.dataUrl;
  }

  class CaptureActivationError extends Error {
    constructor() {
      super("Chrome 도구 모음에서 ChatGPT to Notion 확장 아이콘을 눌러 이 탭의 캡처를 허용하세요.");
    }
  }

  async function dataUrlToBitmap(dataUrl) {
    const [header, encoded] = dataUrl.split(",", 2);
    const mime = header.match(/data:([^;]+)/)?.[1] || "image/png";
    const bytes = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
    return createImageBitmap(new Blob([bytes], { type: mime }));
  }

  function originalCanvas(element) {
    if (!element.matches("canvas") || !element.width || !element.height) return null;
    try {
      const thumbnail = document.createElement("canvas");
      thumbnail.width = thumbnail.height = 28;
      const context = thumbnail.getContext("2d");
      context.drawImage(element, 0, 0, 28, 28);
      const pixels = context.getImageData(0, 0, 28, 28).data;
      if (!pixels.some((value, index) => index % 4 === 3 && value > 0)) return null;
      const dataUrl = element.toDataURL("image/png");
      const bounds = element.getBoundingClientRect();
      return dataUrl.startsWith("data:image/png;base64,")
        ? { dataUrl, width: Math.round(bounds.width), height: Math.round(bounds.height), original: true }
        : null;
    } catch {
      return null;
    }
  }

  async function getOriginalImage(element) {
    const extractor = globalThis.nhcImageExtractor;
    const image = await extractor.read(element).catch(async error => {
      if (!extractor.canReadRendered(error)) throw error;
      const rendered = await extractor.readRendered(element);
      if (!rendered) throw error;
      return rendered;
    });
    return { ...image, dataUrl: await extractor.asDataUrl(image.blob) };
  }

  function visibleBounds(element) {
    const visible = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    for (let parent = element.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
      if (parent === document.scrollingElement) continue;
      const style = getComputedStyle(parent);
      const rect = parent.getBoundingClientRect();
      if (/auto|scroll|hidden|clip|overlay/.test(style.overflowX)) {
        visible.left = Math.max(visible.left, rect.left + parent.clientLeft);
        visible.right = Math.min(visible.right, rect.left + parent.clientLeft + parent.clientWidth);
      }
      if (/auto|scroll|hidden|clip|overlay/.test(style.overflowY)) {
        visible.top = Math.max(visible.top, rect.top + parent.clientTop);
        visible.bottom = Math.min(visible.bottom, rect.top + parent.clientTop + parent.clientHeight);
      }
    }
    return visible;
  }

  function checkObstruction(element, left, top, right, bottom) {
    for (const xPart of [0.1, 0.5, 0.9]) {
      for (const yPart of [0.03, 0.5, 0.97]) {
        const hit = document.elementFromPoint(left + (right - left) * xPart, top + (bottom - top) * yPart);
        if (hit && !element.contains(hit) && !hit.contains(element)) {
          throw new Error("Another page element is covering the visual.");
        }
      }
    }
  }

  async function quietCapture(element) {
    const controls = Array.from(document.querySelectorAll("[data-notion-hybrid-control]"), (node) => [node, node.style.visibility]);
    controls.forEach(([node]) => { node.style.visibility = "hidden"; });
    try { return await captureElement(element); }
    finally { controls.forEach(([node, visibility]) => { node.style.visibility = visibility; }); }
  }

  async function captureElement(element, maxHeight = 9000) {
    const saved = saveScrollState(element);
    const container = getScrollContainer(element);
    const isDocumentScroller = container === document.scrollingElement || container === document.documentElement;
    const { width: cssWidth, height: cssHeight } = element.getBoundingClientRect();

    if (!cssWidth || !cssHeight) throw new Error("The visual block has no visible size.");
    if (cssHeight > maxHeight) throw new Error(`The visual block is too tall (${cssHeight}px); use manual selection for this block.`);

    let canvas = null;
    let context = null;
    let pixelRatioX = 1;
    let pixelRatioY = 1;
    let covered = 0;

    try {
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      while (covered < cssHeight - 0.5) {
        const clip = visibleBounds(element);
        if (clip.bottom - clip.top < 30) throw new Error("The visual is inside a clipped region.");
        const before = element.getBoundingClientRect();
        const space = clip.bottom - clip.top;
        const desiredTop = cssHeight <= space ? clip.top + (space - cssHeight) / 2 : clip.top + Math.min(56, space / 5);
        const delta = before.top + covered - desiredTop;
        if (isDocumentScroller) window.scrollBy({ top: delta, behavior: "instant" });
        else container.scrollBy({ top: delta, behavior: "instant" });
        await sleep(560);
        if (!element.isConnected) throw new Error("The visual changed while scrolling.");
        const rect = element.getBoundingClientRect();
        const bounds = visibleBounds(element);
        const left = Math.max(bounds.left, rect.left);
        const right = Math.min(bounds.right, rect.right);
        const top = Math.max(bounds.top, rect.top + covered);
        const bottom = Math.min(bounds.bottom, rect.bottom);
        if (Math.abs(rect.width - cssWidth) > 1 || Math.abs(rect.height - cssHeight) > 1
          || right - left < cssWidth - 0.75 || top - rect.top > covered + 0.75 || bottom <= top + 0.5) {
          throw new Error("Chrome cannot capture the whole visual without clipping.");
        }
        checkObstruction(element, left, top, right, bottom);

        const screenshot = await requestScreenshot();
        const after = element.getBoundingClientRect();
        if (Math.abs(rect.top - after.top) > 1 || Math.abs(rect.left - after.left) > 1) {
          throw new Error("The page moved during capture.");
        }
        const bitmap = await dataUrlToBitmap(screenshot);
        const ratioX = bitmap.width / window.innerWidth;
        const ratioY = bitmap.height / window.innerHeight;
        if (!canvas) {
          pixelRatioX = ratioX;
          pixelRatioY = ratioY;
          const pixelWidth = Math.ceil(cssWidth * pixelRatioX);
          const pixelHeight = Math.ceil(cssHeight * pixelRatioY);
          if (pixelWidth * pixelHeight > 24_000_000) {
            bitmap.close();
            throw new Error("The captured image would be too large.");
          }
          canvas = document.createElement("canvas");
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
          context = canvas.getContext("2d");
        }

        const sourceX = Math.round(left * ratioX);
        const sourceY = Math.round(top * ratioY);
        const targetX = Math.round((left - rect.left) * pixelRatioX);
        const targetY = Math.round((top - rect.top) * pixelRatioY);
        const sourceWidth = Math.min(canvas.width - targetX, Math.round(right * ratioX) - sourceX);
        const sourceHeight = Math.min(canvas.height - targetY, Math.round(bottom * ratioY) - sourceY);
        if (sourceWidth > 0 && sourceHeight > 0) {
          context.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, targetX, targetY, sourceWidth, sourceHeight);
        }
        bitmap.close();
        covered = bottom - rect.top;
      }
    } finally {
      restoreScrollState(saved);
      await sleep(80);
    }

    if (!canvas) throw new Error("Could not capture the visual block.");
    const corners = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"];
    const style = getComputedStyle(element);
    const length = (value, cssSize, scale) => value.endsWith("%")
      ? parseFloat(value) * cssSize * scale / 100 : parseFloat(value) * scale;
    const radii = corners.map((corner) => {
      const [horizontal, vertical = horizontal] = style[corner].split(/\s+/);
      return { x: length(horizontal, cssWidth, pixelRatioX) || 0, y: length(vertical, cssHeight, pixelRatioY) || 0 };
    });
    if (radii.some(({ x, y }) => x > 0 && y > 0)) {
      context.globalCompositeOperation = "destination-in";
      context.beginPath();
      context.roundRect(0, 0, canvas.width, canvas.height, radii);
      context.fill();
      context.globalCompositeOperation = "source-over";
    }
    return { dataUrl: canvas.toDataURL("image/png"), width: Math.round(cssWidth), height: Math.round(cssHeight) };
  }

  function computedInlineStyle(source, copyRoot = source) {
    const computed = getComputedStyle(source);
    const props = [
      "font-family", "font-size", "font-weight", "font-style", "line-height", "color",
      "text-align", "text-decoration", "white-space", "vertical-align", "background-color",
      "margin-top", "margin-bottom", "margin-left", "margin-right", "padding-top", "padding-bottom",
      "padding-left", "padding-right", "border-top", "border-right", "border-bottom", "border-left",
      "border-radius", "list-style-type"
    ];
    const style = [];
    for (const prop of props) {
      const value = computed.getPropertyValue(prop);
      if (!value) continue;
      if (prop === "color") {
        const classes = Array.from(source.classList || []);
        const explicitColor = Boolean(source.style?.color || source.getAttribute("color")
          || classes.some((name) => /^text-(red|blue|green|yellow|purple|orange|pink|cyan|teal|lime|indigo|violet|emerald|rose|sky|amber|fuchsia)-/i.test(name)));
        let copiedBackground = false;
        let node = source;
        while (node && node.nodeType === Node.ELEMENT_NODE) {
          const background = getComputedStyle(node).backgroundColor;
          if (background && background !== "rgba(0, 0, 0, 0)" && background !== "transparent") {
            copiedBackground = true;
            break;
          }
          if (node === copyRoot) break;
          node = node.parentElement;
        }
        if (!explicitColor && !copiedBackground) continue;
        const channels = value.match(/[\d.]+/g)?.slice(0, 3).map(Number);
        if (channels?.length === 3 && Math.min(...channels) > 220 && !copiedBackground) continue;
      }
      if (prop === "background-color" && (value === "rgba(0, 0, 0, 0)" || value === "transparent")) continue;
      if (["margin-top", "margin-bottom", "margin-left", "margin-right", "padding-top", "padding-bottom", "padding-left", "padding-right"].includes(prop) && value === "0px") continue;
      if (prop.startsWith("border-") && (value === "none" || value === "0px none rgb(0, 0, 0)")) continue;
      style.push(`${prop}:${value}`);
    }
    return style.join(";");
  }

  function cloneWithInlineStyles(root) {
    const clone = root.cloneNode(true);
    const originalNodes = [root, ...root.querySelectorAll("*")];
    const cloneNodes = [clone, ...clone.querySelectorAll("*")];
    for (let index = 0; index < Math.min(originalNodes.length, cloneNodes.length); index++) {
      const source = originalNodes[index];
      const target = cloneNodes[index];
      if (source.nodeType !== Node.ELEMENT_NODE || target.nodeType !== Node.ELEMENT_NODE) continue;
      if (source !== root && source.matches('[hidden], [aria-hidden="true"], .sr-only, .visually-hidden')
        && !source.closest(MATH_SELECTOR)
        && (!isRendered(source) || source.matches(".sr-only, .visually-hidden"))) {
        target.setAttribute("data-notion-hybrid-omit", "");
      }
      if (source.closest(COPY_OMIT_SELECTOR + "," + MATH_SELECTOR)) continue;
      const inline = computedInlineStyle(source, root);
      if (inline) target.setAttribute("style", `${target.getAttribute("style") || ""};${inline}`);
    }
    return clone;
  }

  const DISPLAY_MATH = '.katex-display, mjx-container[display="true"], [data-math-display]:not([data-math-display="false"])';

  function normalizeLatex(value) {
    let expression = value.trim();
    let display = false;
    const outer = /^(\\{1,2}\[|\\{1,2}\(|\$\$|\$)([\s\S]*?)(\\{1,2}\]|\\{1,2}\)|\$\$|\$)$/.exec(expression);
    if (outer) {
      const [ , open, body, close] = outer;
      const expected = open.endsWith("[") ? "]" : open.endsWith("(") ? ")" : open;
      const matching = expected === "]" || expected === ")" ? close.endsWith(expected) : close === expected;
      if (matching) {
        display = expected === "]" || open === "$$";
        expression = body.trim().replace(/^\\[ \t]*\r?\n|\r?\n[ \t]*\\$/g, "").trim();
      }
    }
    return { expression, display };
  }

  function mathNode(expression, display) {
    const replacement = document.createElement("span");
    replacement.dataset.notionEquation = expression;
    replacement.dataset.notionEquationMode = display ? "display" : "inline";
    if (display) replacement.style.cssText = "display:block;margin:8px 0";
    replacement.textContent = "$$" + expression + "$$";
    return replacement;
  }

  function replaceRawMath(node) {
    const delimiters = /\\{1,2}\[([\s\S]+?)\\{1,2}\]|\\{1,2}\(([\s\S]+?)\\{1,2}\)|\$\$([\s\S]+?)\$\$/g;
    const source = node.nodeValue;
    const fragment = document.createDocumentFragment();
    let start = 0;
    for (const match of source.matchAll(delimiters)) {
      const { expression, display } = normalizeLatex(match[0]);
      if (!expression) continue;
      fragment.append(source.slice(start, match.index), mathNode(expression, display));
      start = match.index + match[0].length;
    }
    if (!start) return;
    fragment.append(source.slice(start));
    node.replaceWith(fragment);
  }

  function convertMathToText(clone) {
    for (const node of clone.querySelectorAll(MATH_SELECTOR)) {
      if (!clone.contains(node) || node.closest("pre, code")) continue;
      const sourceNode = node.matches("[data-latex], [data-tex]") ? node : node.querySelector("[data-latex], [data-tex]");
      const raw = sourceNode?.getAttribute("data-latex") || sourceNode?.getAttribute("data-tex")
        || node.querySelector('annotation[encoding="application/x-tex"], annotation[encoding="application/tex"]')?.textContent;
      if (!raw?.trim()) continue;
      const { expression, display } = normalizeLatex(raw);
      if (expression) node.replaceWith(mathNode(expression, display || node.matches(DISPLAY_MATH)));
    }
    const elements = clone.querySelectorAll("p, div");
    for (const element of elements) {
      if (!element.querySelector(":scope > br") || element.closest(MATH_SELECTOR + ",pre,code")) continue;
      if (Array.from(element.children).every((child) => child.matches("br"))) {
        const text = Array.from(element.childNodes).map((node) => node.nodeName === "BR" ? "\n" : node.textContent).join("");
        if (/\\[\[(]|\$\$/.test(text)) element.textContent = text;
      }
    }
    const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
    const rawText = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement.closest(MATH_SELECTOR + ",pre,code,[data-notion-equation],annotation")) rawText.push(node);
    }
    rawText.forEach(replaceRawMath);
    clone.querySelectorAll("annotation").forEach((node) => node.remove());
    clone.querySelectorAll(".katex").forEach((node) => {
      if (node.querySelector(".katex-html")) node.querySelectorAll(".katex-mathml").forEach((part) => part.remove());
    });
  }

  function styleTables(clone) {
    clone.querySelectorAll("table").forEach((table) => {
      table.style.borderCollapse = "collapse";
      table.style.maxWidth = "100%";
      table.style.margin = "8px 0";
      table.querySelectorAll("th, td").forEach((cell) => {
        cell.style.border = cell.style.border || "1px solid #aeb4bf";
        cell.style.padding = cell.style.padding || "6px 10px";
        cell.style.verticalAlign = "top";
      });
    });
  }

  async function writeClipboard(html, plain) {
    if (navigator.clipboard?.write && window.ClipboardItem) {
      try {
        const values = {
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" })
        };
        await navigator.clipboard.write([new ClipboardItem(values)]);
        return;
      } catch (error) {
        console.warn("Async clipboard write failed; trying HTML copy fallback", error);
      }
    }

    let delivered = false;
    const copyListener = (event) => {
      if (!event.clipboardData) return;
      event.clipboardData.setData("text/html", html);
      event.clipboardData.setData("text/plain", plain);
      event.preventDefault();
      event.stopImmediatePropagation();
      delivered = true;
    };
    window.addEventListener("copy", copyListener, { capture: true, once: true });
    const temp = document.createElement("div");
    temp.contentEditable = "true";
    temp.style.cssText = "position:fixed;left:-10000px;top:0;opacity:0";
    temp.textContent = plain;
    document.body.appendChild(temp);
    const selection = getSelection();
    const oldRange = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    try {
      selection.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(temp);
      selection.addRange(range);
      if (!document.execCommand("copy") || !delivered) {
        throw new Error("Chrome이 클립보드 쓰기를 허용하지 않았습니다. 이 탭에서 Notion 복사 아이콘을 다시 누르세요.");
      }
    } finally {
      selection.removeAllRanges();
      if (oldRange) selection.addRange(oldRange);
      temp.remove();
      window.removeEventListener("copy", copyListener, true);
    }
  }

  function buildCopy(answer, range, marked, excluded) {
    const clone = cloneWithInlineStyles(answer);
    const groups = range ? undefined : new Map();
    const widgets=globalThis.nhcWidgetSource.find(answer,groups);
    for (const [anchor,parts] of groups || []) {
      if ([anchor,...parts].some(part=>excluded.has(part) || [...marked].some(node=>part.contains(node)))) {
        widgets.delete(anchor);
        groups.delete(anchor);
      }
    }
    const widgetParts=groups ? [...groups.values()].flat() : [];
    const mixedNativeParts=[];
    for(const node of answer.querySelectorAll("div,section,figure,aside")){
      if(!mixedCard(node) || range && !range.intersectsNode(node))continue;
      const target=followPath(clone,childPath(answer,node));
      if (!target || target.closest("[data-nhc-mixed-card]")) continue;
      target.dataset.nhcMixedCard="";
      const headerSource=node.querySelector(':scope > [data-d-component="row"]:has(> h3):has(> [data-d-component="badge"])');
      if (headerSource) {
        const header=followPath(clone,childPath(answer,headerSource));
        if (header) {
          header.dataset.nhcMixedHeader="";
          mixedNativeParts.push(headerSource);
        }
      }
      const gridSource=node.querySelector(':scope > [data-d-component="grid"]');
      const grid=gridSource && followPath(clone,childPath(answer,gridSource));
      if (grid?.children.length>=2 && grid.children.length<=4
        && [...grid.children].every(cell=>cell.matches('[data-d-component="grid-item"]') && cell.querySelector('[data-d-component="title"]'))) {
        grid.dataset.nhcGrid=JSON.stringify([Array.from(grid.children,()=>1/grid.children.length)]);
        for (const [index,cell] of [...grid.children].entries()) {
          cell.dataset.nhcGridCell=String(index);
          cell.querySelector('[data-d-component="title"]').dataset.nhcMetricValue="";
        }
        mixedNativeParts.push(gridSource);
      }
      for (const token of target.querySelectorAll('[style*="--color-text-success"]')) token.dataset.nhcTextColor="green";
      for (const caption of target.querySelectorAll(':scope > [data-d-component="caption"],[data-nhc-grid-cell] [data-d-component="caption"]'))
        caption.dataset.nhcTextColor="gray";
    }
    const tasks = nativeTasks(answer);
    for (const [row, { check, state, name }] of tasks) {
      if (range && name && !range.intersectsNode(row)) continue;
      const target = followPath(clone, childPath(answer, row));
      const indicator = followPath(clone, childPath(answer, check));
      if (!target || !indicator) continue;
      target.setAttribute("data-nhc-task", state);
      if (name) target.setAttribute("data-nhc-task-label", name);
      if (target !== indicator && target.contains(indicator)) indicator.setAttribute("data-notion-hybrid-omit", "");
    }
    const visualTargets = new Map(), audit = new Map(), rejected = [], imageLayouts = [];
    for (const node of answer.querySelectorAll("div,section,figure,aside")) {
      const layout = imageLayout(node);
      if (!layout || !layout.spec.simple || (range && !range.intersectsNode(node))) continue;
      const group = followPath(clone, childPath(answer,node));
      if (!group || group.closest("[data-nhc-grid]")) continue;
      const cells = layout.cells.map(cell => followPath(clone, childPath(answer, cell)));
      const extras = layout.extras.map(extra => followPath(clone, childPath(answer, extra)));
      if (cells.some(cell => !cell) || extras.some(extra => !extra)) continue;
      group.dataset.nhcGrid = JSON.stringify(layout.spec.rows.map(row => row.map(cell => cell.widthRatio)));
      for (const [i, cell] of cells.entries()) cell.dataset.nhcGridCell = String(i);
      for (const extra of extras) extra.setAttribute("data-notion-hybrid-omit", "");
      imageLayouts.push(layout.spec);
    }
    const protectedParts=[...widgetParts,...mixedNativeParts];
    for (const [index, visual] of collectVisuals(answer, marked, audit, rejected, excluded, tasks, widgets, protectedParts).entries()) {
      if (range && !range.intersectsNode(visual)) continue;
      const target = followPath(clone, childPath(answer, visual));
      if (!target) throw new Error("시각화 위치를 찾지 못했습니다. 원본 답변을 다시 열고 복사하세요.");
      const key = String(index);
      target.setAttribute("data-notion-hybrid-visual", key);
      visualTargets.set(key, visual);
    }

    for (const img of answer.querySelectorAll("img")) {
      if (!isEmptyImage(img) && !isCitationIcon(img)) continue;
      followPath(clone, childPath(answer,img))?.setAttribute("data-notion-hybrid-omit", "");
    }
    const partOwners = new Map();
    for (const [key, anchor] of visualTargets) {
      for (const part of groups?.get(anchor) || []) partOwners.set(part,key);
    }
    [...partOwners.keys()].map(part=>followPath(clone,childPath(answer,part))).forEach(node=>node?.remove());
    const visualOwners=[...visualTargets,...[...partOwners].map(([part,key])=>[key,part])];
    if (range) {
      const start = followPath(clone, childPath(answer, range.startContainer));
      const end = followPath(clone, childPath(answer, range.endContainer));
      if (!start || !end) throw new Error("선택한 범위를 찾지 못했습니다. 답변 본문을 다시 선택하고 복사하세요.");
      const copiedRange = document.createRange();
      copiedRange.setStart(start, range.startOffset);
      copiedRange.setEnd(end, range.endOffset);
      clone.replaceChildren(copiedRange.cloneContents());
    } else {
      clone.querySelectorAll(OTHER_ROLE_SELECTOR).forEach(node => node.remove());
    }

    clone.querySelectorAll(PDF_ACTION_SELECTOR).forEach(node => node.remove());
    // Image viewer controls often put the actual answer image inside a button.
    for (const button of clone.querySelectorAll('button,a,[role="button"]')) {
      if (isPdfAction(button)) { button.remove(); continue; }
      if (button.matches("a:not([role=button])")) continue;
      if (!button.querySelector("[data-notion-hybrid-visual]")) continue;
      const wrapper = document.createElement("span");
      wrapper.append(...button.childNodes);
      button.replaceWith(wrapper);
    }

    const ids = new Map();
    const sourceInventory = [...answer.querySelectorAll("h1,h2,h3,h4,h5,h6,p,ul,ol,li,table,pre,div,section,figure,img,canvas,svg,iframe,input")]
      .filter(node => !node.closest(PDF_ACTION_SELECTOR + "," + OTHER_ROLE_SELECTOR) && (!range || range.intersectsNode(node))
        && (!node.matches("div,section,figure") || audit.has(node) || imageLayouts.length && imageLayout(node)))
      .map((node,index)=>{
        const id="source-"+(index+1);
        ids.set(node,id);
        const parent = [...function*(){ for(let at=node.parentElement;at&&at!==answer;at=at.parentElement)yield at; }()].find(at=>ids.has(at));
        const owner = visualOwners.find(([,target])=>target.contains(node));
        const type = node.matches("img") ? "image" : node.matches("canvas,svg") ? "graphic" : node.matches("pre") ? "code"
          : node.matches("input") ? "control" : audit.has(node) ? "visual_candidate" : node.localName;
        return {id,type,order:index+1,parentId:ids.get(parent)||null,componentId:owner ? Number(owner[0])+1 : null};
      });
    return { clone, visualTargets, audit, rejected, imageLayouts, sourceInventory, widgets };
  }

  let copying = false;
  let closePreview = null;
  let previewCopy = null;
  let cancelPick = null;
  let pendingCapture = null;

  function getCopyTarget() {
    const selected = getSelectedAnswer();
    const answer = selected?.answer || findAnswers().at(-1)?.answer;
    if (!answer) {
      showToast("답변을 자동으로 찾지 못했습니다. 이 페이지에서 답변 본문을 드래그해 선택한 뒤 Alt+Shift+Y를 누르거나 확장 아이콘을 다시 클릭하세요.", true, 12000);
      return null;
    }
    return { answer, range: selected?.range };
  }

  function safeFailure(error) {
    const message = String(error?.message || "unknown_error");
    // Internal codes and fixed messages only. Browser errors can contain private URLs.
    const internal = /^(?:Another page element is covering the visual\.|The visual (?:block has no visible size|is inside a clipped region|changed while scrolling)\.|Chrome cannot capture the whole visual without clipping\.|The page moved during capture\.|The captured image would be too large\.|Could not capture the visual block\.|The visual block is too tall \(\d+px\); use manual selection for this block\.)$/;
    const known = /^(?:multiple_frames|inaccessible_frame|root_transform|unsupported_(?:media(?:_or_tree_limit)?|style_or_element)|clone_(?:asset_limit|assets_unavailable|geometry_limit|tree_limit|size_limit)|invalid_svg_serialization|capture_empty|Failed to fetch|The operation was aborted\.|Canvas의 원본을 읽지 못했습니다\.)$/;
    return { name: ["Error","TypeError","RangeError","SecurityError","AbortError","NotAllowedError","NetworkError","InvalidStateError"].includes(error?.name) ? error.name : "Error", message: known.test(message) || internal.test(message) ? message : "상세 메시지 비공개" };
  }

  // Compare semantic units in memory. Diagnostics contain counts and booleans only.
  function contentInventory(root, targets) {
    const counts = { headings:0, paragraphs:0, code:0, tables:0, companionTables:0, images:0, visuals:0, failed:0 };

    const units = [];
    const prose = [];
    function visit(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const value = node.data.replace(/\s+/g,"");
        if (value) units.push(["text",value]);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const key = node.dataset.notionHybridVisual ?? node.dataset.nhcSequence;
      if (key !== undefined && targets.has(key)) {
        if (node.hasAttribute("data-nhc-failure")) counts.failed++;
        else if (targets.get(key).matches("img") || imageFrameSource(targets.get(key))) counts.images++;
        else if (!node.hasAttribute("data-nhc-native-field")) counts.visuals++;
        units.push(["media",key]);
        return;
      }
      if (node.hasAttribute("data-nhc-companion")) {
        counts.companionTables++;
        return;
      }
      if (node.hasAttribute("data-nhc-task-label")) {
        units.push(["task", node.dataset.nhcTask, node.dataset.nhcTaskLabel]);
        return;
      }
      if (node.matches("pre")) {
        counts.code++;
        units.push(["code",node.textContent,node.dataset.nhcCodeLanguage]);
        return;
      }
      if (node.matches("table")) { counts.tables++; units.push(["table"]); }
      if (node.matches(headings)) { counts.headings++; units.push(["heading",node.localName]); }
      if (node.matches("p") && !node.querySelector("[data-notion-hybrid-visual],[data-nhc-sequence]")) {
        const value = node.textContent.replace(/\s+/g,"");
        if (value) {
          counts.paragraphs++;
          if (!node.querySelector("[data-notion-equation]") && !node.closest("table")) prose.push(value);
        }
      }
      for (const child of node.childNodes) visit(child);
    }
    visit(root);
    return {counts,units,prose};
  }

  function checkIntegrity(before, after, bundle, mediaByPosition) {
    const fail = reason => ({ok:false,reason});
    if (JSON.stringify(before.units) !== JSON.stringify(after.units)) return fail("document_order");
    const blocks = [];
    function walk(items) {
      for (const item of items) {
        blocks.push(item);
        const children = item[item.type]?.children;
        if (children) walk(children);
      }
    }
    walk(bundle.children);
    const seeds = before.units.filter(([kind]) => kind === "code");
    const codes = blocks.filter(b => b.type === "code");
    if (codes.length !== seeds.length || codes.some((b,i) => b.code.language !== seeds[i][2]
      || b.code.rich_text.map(t => t.text.content).join("") !== seeds[i][1])) return fail("code");
    const expectedTables = before.counts.tables + after.counts.companionTables;
    const actualTables = blocks.filter(b => b.type === "table").length;
    if (actualTables !== expectedTables) return { ...fail("table"), originalTables:before.counts.tables,
      companionTables:after.counts.companionTables, actualTables };
    const tasks = blocks.filter(b => b.type === "to_do");
    for (const [,state,name] of before.units.filter(([kind]) => kind === "task")) {
      const position = tasks.findIndex(b => b.to_do.checked === (state === "true")
        && b.to_do.rich_text.map(item => item.text?.content).join("") === name);
      if (position < 0) return fail("task");
      tasks.splice(0,position + 1);
    }
    if (blocks.filter(b => /^heading_/.test(b.type)).length < before.counts.headings) return fail("heading");
    const expected = before.units.filter(([kind,key]) => kind === "media" && mediaByPosition.has(key))
      .map(([,key]) => mediaByPosition.get(key));
    const media = blocks.filter(b => Object.hasOwn(b,"nhc_asset")).map(b => bundle.assets[b.nhc_asset]);
    if (media.length !== expected.length || media.some((asset,i) => !asset || (asset.visual || asset.ref) !== expected[i])) {
      return fail("media_order");
    }
    const actualText = blocks.map(b => (b[b.type]?.rich_text || []).map(t=>t.text?.content || "").join("")).join("").replace(/\s+/g,"");
    let cursor = 0;
    for (const text of before.prose) {
      const index = actualText.indexOf(text,cursor);
      if (index < 0) return fail("paragraph");
      cursor = index + text.length;
    }
    return {ok:true,orderPreserved:true,lastParagraphPreserved:before.prose.length ? true : null};
  }

  function diagnosticAssetIndex(assets, visuals, assetRef) {
    if (assetRef === undefined) return undefined;
    const index = assets.findIndex(asset => asset.ref === assetRef || asset.visual && asset.visual === visuals.get(assetRef));
    return index < 0 ? undefined : index + 1;
  }

  async function prepareCopy({ answer, range, allowScreen = false }, marked = new Set(), onProgress = () => {}, previous, excluded = new Set()) {
    if (!answer.isConnected) throw new Error("원본 답변을 다시 열고 복사하세요.");
    const id = crypto.randomUUID();
    const rendering = globalThis.notionHybridPreview;
    const imageReader = globalThis.nhcImageExtractor;
    const theme = previous?.theme || rendering.captureTheme(answer);
    const plan = previous?.plan || buildCopy(answer, range, marked, excluded);
    let clone = plan.clone.cloneNode(true);
    const { visualTargets } = plan;
    for (const editor of globalThis.nhcCodeExtractor.roots(clone)) {
      const code = globalThis.nhcCodeExtractor(editor);
      const pre = document.createElement("pre");
      pre.dataset.nhcCodeLanguage = code.language;
      pre.style.cssText = editor.style.cssText;
      pre.textContent = code.text;
      if (clone === editor) clone = pre;
      else editor.replaceWith(pre);
    }
    clone.querySelectorAll(COPY_OMIT_SELECTOR + ",[data-notion-hybrid-omit]").forEach((element) => {
      if (!element.closest(MATH_SELECTOR + ",[data-notion-hybrid-visual]") && !element.matches("[data-nhc-task-label]")
        && !element.querySelector("[data-nhc-task-label]")) element.remove();
    });
    const warnings = { snapshot: 0, limitedInteraction: 0, missingFont: 0, preparationFailed: 0 };
    const visuals = new Map();
    const images = new Map();
    const assets = new Map();
    const imageResults = new Map();
    const entries = new Map();
    const items = [...clone.querySelectorAll("[data-notion-hybrid-visual]")];
    const mediaByPosition = new Map();
    const original = clone.cloneNode(true);
    convertMathToText(original);
    const before = contentInventory(original, visualTargets);
    const diagnostics = [];
    let captureNeedsActivation = false;
    let mediaBytes = 0;
    const mediaLimit = 180 * 1024 * 1024;
    const lastCompanion = new Map();
    function appendDataTable(target, data) {
      if (!data?.rows.length) return;
      const table = document.createElement("table");
      table.dataset.nhcCompanion = "";
      table.setAttribute("aria-label",data.title);
      for (const [index,row] of [data.columns,...data.rows].entries()) {
        const line = table.insertRow();
        for (const value of row) {
          const cell = document.createElement(index === 0 ? "th" : "td");
          for (const [part,text] of String(value ?? "").split(/\r?\n/).entries()) {
            if (part) cell.append(document.createElement("br"));
            cell.append(document.createTextNode(text));
          }
          line.append(cell);
        }
      }
      // A companion is a block. Place it after an enclosing heading or table,
      // never inline in the heading or within the outer table's rows.
      const block = target.closest("table") || target.closest("p,h1,h2,h3,h4,h5,h6") || target;
      (lastCompanion.get(block) || block).after(table);
      lastCompanion.set(block, table);
    }
    const readDependencies = visual => rendering.readVisualAssets(visual, node => {
      if (!node.matches("canvas")) return getOriginalImage(node);
      const bitmap = originalCanvas(node);
      if (!bitmap) throw new Error("Canvas의 원본을 읽지 못했습니다.");
      return bitmap;
    });
    const nameFor = (node) => (node.getAttribute("alt") || node.getAttribute("aria-label")
      || node.querySelector("h2,h3,h4,h5,figcaption,strong")?.textContent || "시각화").trim().slice(0, 160);
    for (const [index, target] of items.entries()) {
      const key = String(index);
      const visual = visualTargets.get(target.getAttribute("data-notion-hybrid-visual"));
      if (!visual) throw new Error("원본 시각화의 위치를 확인하지 못했습니다. 답변을 다시 열어 주세요.");
      const sourceImage = visual.matches("img") ? visual : imageFrameSource(visual);
      const ordinaryImage = Boolean(sourceImage);
      const attachment = !ordinaryImage && globalThis.nhcMediaSource.attachment(visual);
      const widget=plan.widgets.get(visual);
      const name = widget?.title || attachment?.filename || nameFor(sourceImage || visual);
      const cached = previous?.entries.get(visual);
      const chartSource = !ordinaryImage && !attachment && (visual.matches(semanticVisual + ",svg") || visual.querySelector("svg,canvas"))
        ? globalThis.notionHybridDataSources.displayedChartValues(visual) : null;
      const fieldRoot = visual.matches("iframe") ? visual.contentDocument?.body : visual;
      const loneControl = plan.audit.get(visual)?.classificationReason === "local_control";
      const loneSlider = loneControl && (visual.matches('input[type="range"],[role="slider"]')
        || visual.querySelector('input[type="range"],[role="slider"]'));
      const fields = loneSlider ? rendering.fieldValues(visual, true)
        : fieldRoot?.querySelector(fieldsSelector) ? rendering.fieldValues(fieldRoot) : [];
      const dataTable = chartSource ? { ...chartSource, title:"차트 표시값" }
        : fields.length ? { columns:["입력 항목","복사 시 값"], rows:fields, title:"입력값" } : null;
      const detail = { ...plan.audit.get(visual), cloneException:null, fallbackReason:null, contentId: "media-" + (index + 1), sequence: index + 1, contentType: ordinaryImage ? "image" : attachment ? "file" : "visual",
        stage: "classification", status: "ready", retryCount: cached?.detail.retryCount || 0 };
      async function capturedImage() {
        async function capture() {
          let captured = originalCanvas(visual);
          if (!captured) {
            if (!allowScreen) throw Object.assign(new Error("original_visual_unavailable"),{code:"original_visual_unavailable"});
            if (captureNeedsActivation) throw new CaptureActivationError();
            captured = await quietCapture(visual).catch(error => {
              if (error instanceof CaptureActivationError) captureNeedsActivation = true;
              throw error;
            });
          }
          const blob = await (await fetch(captured.dataUrl)).blob();
          const bitmap = await createImageBitmap(blob);
          try {
            if (!bitmap.width || !bitmap.height) throw new Error("capture_empty");
            return {blob,width:captured.width,height:captured.height};
          } finally { bitmap.close(); }
        }
        try { return await capture(); }
        catch (error) {
          if (error.message !== "The page moved during capture." || !visual.isConnected) throw error;
          detail.retryCount++;
          detail.retryDecision = "layout_settled";
          await new Promise(resolve => setTimeout(resolve,250));
          return capture();
        }
      }
      const bounds = visual.getBoundingClientRect();
      Object.assign(detail, { dimensions:[Math.round(bounds.width),Math.round(bounds.height)], connected:visual.isConnected,
        classification: ordinaryImage ? "img" : visual.localName, dataAccuracy:"unavailable", clone:"not_attempted", retryDecision:"not_needed" });
      onProgress(index, items.length, attachment ? "첨부 읽기" : ordinaryImage ? "이미지 읽기" : "시각화 준비");
      try {
        if (loneSlider && dataTable?.rows.some(([,value]) => value != null && value !== "")) {
          const marker = document.createElement("span");
          marker.dataset.nhcSequence = target.dataset.notionHybridVisual;
          marker.dataset.nhcNativeField = "";
          appendDataTable(target, dataTable);
          target.replaceWith(marker);
          Object.assign(detail, { source:"input_values", stage:"serialization", assetBytes:0 });
          diagnostics.push(detail);
          continue;
        }
        let result = cached?.result;
        if (cached && !result) detail.retryCount++;
        if (!result && widget) {
          const frozen=globalThis.nhcWidgets.freeze(visual,widget,theme);
          const bytes=new TextEncoder().encode(JSON.stringify(frozen)).length;
          result={mode:"interactive_html",frozen,bytes};
          Object.assign(detail,{clone:"succeeded",runtime:widget.kind,capabilities:{rendering:"prepared",interactive:true}});
        }
        if (!result && attachment) {
          detail.stage = "attachment_read";
          const blob = await imageReader.readAttachment(attachment,visual.ownerDocument);
          if (blob) result = {mode:"attachment_file", image:{blob}};
          else if (attachment.remote) result = {mode:"external_attachment", remote:attachment.remote};
          else throw Object.assign(new Error(),{code:"attachment_source"});
        }
        if (!result && ordinaryImage) {
          detail.stage = "asset_download";
          const unresolved = !sourceImage.currentSrc && (sourceImage.srcset || sourceImage.closest("picture"));
          const address = !unresolved && imageReader.address(sourceImage)?.href;
          async function readOriginal() {
            try { return await imageReader.read(sourceImage); }
            catch (error) {
              if (!/^(image_fetch|image_http_5\d\d)$/.test(error.code)) throw error;
              detail.retryCount++;
              detail.retryDecision = "transient_image_read";
              return imageReader.read(sourceImage);
            }
          }
          if (address && !imageResults.has(address)) imageResults.set(address, readOriginal());
          let image;
          try {
            image = address ? await imageResults.get(address) : await readOriginal();
          } catch (error) {
            if (!imageReader.canReadRendered(error)) throw error;
            detail.fallbackReason = error.code;
            const rendered = await imageReader.readRendered(sourceImage);
            const remote = globalThis.nhcMediaSource.publicImage(address || imageReader.address(sourceImage)?.href);
            if (rendered) result = {mode:"decoded_image",image:rendered};
            else if (remote) result = {mode:"external_image",remote};
            else throw error;
          }
          if (image) result = { mode: image.original ? "original_image" : "decoded_image", image };
        }
        if (!result && (!visual.matches("canvas") || globalThis.notionHybridDataSources.publicCharts(visual).length)) {
          detail.stage = "style_cloning";
          let frameRoot;
          if (visual.matches("iframe")) frameRoot = visual.contentDocument?.body;
          const visualTheme = frameRoot ? rendering.captureTheme(frameRoot) : theme;
          try {
            let vector = visual.matches("svg");
            let dependencies, frozen;
            try {
              dependencies = await readDependencies(visual);
              if (!dependencies) throw new Error("clone_assets_unavailable");
              try {
                frozen = rendering.freezeVisual(visual, visualTheme, dependencies);
              } catch (error) {
                detail.interactiveException = safeFailure(error);
                frozen = rendering.freezeVisual(visual, visualTheme, dependencies, true);
                detail.clone = "static_only";
              }
            } catch (error) {
              const svg = rendering.chartVector(visual);
              if (!svg) throw error;
              detail.cloneException = safeFailure(error);
              dependencies = await readDependencies(svg);
              frozen = rendering.freezeVisual(svg, visualTheme, dependencies, true);
              detail.clone = "vector_only";
              vector = true;
            }
            if (frozen) {
              const parsed = new DOMParser().parseFromString(frozen.markup, "image/svg+xml");
              if (parsed.documentElement.localName !== "svg" || parsed.querySelector("parsererror")) throw new Error("invalid_svg_serialization");
              const bytes = new TextEncoder().encode(JSON.stringify(frozen)).byteLength;
              if (bytes >= 5_200_000) throw new Error("clone_size_limit");
              const messageId = answer.closest("[data-message-id]")?.getAttribute("data-message-id");
              if (frozen.chart && messageId) frozen.chart.messageId = messageId.slice(0, 100);
              const interactive = frozen.chart || frozen.seriesCharts?.length || frozen.card || frozen.model || frozen.controls;
              if (detail.clone === "not_attempted") detail.clone = "succeeded";
              detail.dataAccuracy = frozen.chart?.source?.accuracy || frozen.seriesCharts?.[0]?.source.accuracy || (frozen.model ? "partial" : "unavailable");
              detail.runtime = frozen.card ? "card" : frozen.seriesCharts?.length ? "svg_series" : frozen.chart ? "svg_bound" : frozen.model ? "formula" : frozen.controls ? "controls" : "static";
              detail.capabilities = { rendering:"prepared", interactive:!!interactive, tooltip:frozen.seriesCharts?.length || frozen.chart?.capabilities?.tooltip ? "prepared" : "unavailable" };
              const mode = interactive ? "interactive_html" : vector ? "original_svg" : "original_html";
              result = { mode, frozen: { ...frozen, theme: visualTheme }, bytes, missingFont: dependencies.externalFontMissing };
            }
          } catch (error) {
            detail.clone = "failed";
            detail.cloneException = safeFailure(error);
            detail.fallbackReason = detail.cloneException.message;
          }
        }
        if (!result) {
          if (visual.querySelectorAll("img").length > 1 && imageLayout(visual)) return rebuildBoundary(visual);
          if (dataTable) throw new Error("readable_data_only");
          detail.fallbackReason ||= visual.matches("canvas") ? "canvas_bitmap" : "clone_unavailable";
          detail.stage = "rasterization";
          result = { mode:"static_fallback", image:await capturedImage() };
        }
        if (!ordinaryImage && !widget && boundaryProblem(visual, answer, blockCounts(visual))) return rebuildBoundary(visual);
        if (result.remote || attachment) {
          const remote = result.remote;
          const blob = result.image?.blob;
          const ref = remote ? remote.mediaType+":"+remote.url : "file:"+Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer())),n=>n.toString(16).padStart(2,"0")).join("");
          if (!assets.has(ref)) {
            if (!remote && mediaBytes + blob.size > mediaLimit) throw Object.assign(new Error(),{code:"package_size"});
            mediaBytes += blob?.size || 0;
            assets.set(ref,{ref,blob,remote,filename:attachment?.filename});
          }
          mediaByPosition.set(target.dataset.notionHybridVisual,ref);
          images.set(key,assets.get(ref));
          const replacement = document.createElement("span");
          replacement.dataset.nhcMedia = key;
          replacement.dataset.nhcSequence = target.dataset.notionHybridVisual;
          if (target.hasAttribute("data-nhc-grid-cell")) replacement.dataset.nhcGridCell = target.dataset.nhcGridCell;
          replacement.textContent = attachment ? "첨부 · " + name : "[외부 이미지 · Notion에서 가져오기]";
          target.replaceWith(replacement);
          result = {...result,ref};
        } else if (result.frozen) {
          const companion = !chartSource && !widget ? dataTable : null;
          if (companion) result.frozen.hasNativeData = true;
          if (mediaBytes + result.bytes > mediaLimit) throw Object.assign(new Error(), { code: "package_size" });
          mediaBytes += result.bytes;
          if (result.missingFont) warnings.missingFont++;
          if (result.frozen.limitedInteraction) {
            warnings.limitedInteraction++;
            detail.status = "limited";
          }
          mediaByPosition.set(target.dataset.notionHybridVisual, result.frozen);
          visuals.set(key, result.frozen);
          const replacement = document.createElement("div");
          replacement.dataset.notionVisual = key;
          replacement.dataset.nhcSequence = target.dataset.notionHybridVisual;
          replacement.setAttribute("aria-label", name);
          replacement.textContent = "[" + name + "]";
          appendDataTable(target, companion);
          target.replaceWith(replacement);
        } else {
          const { blob, width, height } = result.image;
          const ref = result.ref || Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())),
            (byte) => byte.toString(16).padStart(2, "0")).join("");
          result = { ...result, ref };
          if (!assets.has(ref)) {
            if (blob.size > 20 * 1024 * 1024) throw Object.assign(new Error(), { code: "image_size" });
            if (mediaBytes + blob.size > mediaLimit) throw Object.assign(new Error(), { code: "package_size" });
            mediaBytes += blob.size;
            assets.set(ref, { ref, blob });
          }
          mediaByPosition.set(target.dataset.notionHybridVisual, ref);
          images.set(key, assets.get(ref));
          if (result.mode === "static_fallback") warnings.snapshot++;
          const image = document.createElement("img");
          image.dataset.nhcImage = key;
          if (target.hasAttribute("data-nhc-grid-cell")) image.dataset.nhcGridCell = target.dataset.nhcGridCell;
          image.dataset.nhcSequence = target.dataset.notionHybridVisual;
          image.alt = name;
          image.width = ordinaryImage && visual.clientWidth ? visual.clientWidth : width;
          image.height = ordinaryImage && visual.clientHeight ? visual.clientHeight : height;
          image.style.maxWidth = "100%";
          image.style.height = "auto";
          target.replaceWith(image);
        }
        Object.assign(detail, { stage: "serialization", source: result.mode, assetRef: result.ref || key,
          visualId: result.frozen?.chart?.visualId || (ordinaryImage ? undefined : "visual-" + (index + 1)),
          assetBytes: result.image?.blob?.size || result.bytes || 0 });
        entries.set(visual, { result, detail });
      } catch (error) {
        const capturePermission = error instanceof CaptureActivationError;
        detail.errorCode = capturePermission ? "capture_permission" : error.message === "readable_data_only" ? "native_data_only" : /^(?:(?:attachment|image)_[a-z0-9_]+|original_visual_unavailable|package_size)$/.test(error.code || "")
          ? error.code : detail.stage + "_failed";
        detail.status = "failed";
        detail.message = preparationReason(detail.errorCode);
        detail.exception = safeFailure(error);
        detail.retryable = capturePermission || /image_(fetch|http_5\d\d)/.test(detail.errorCode);
        detail.retryDecision = detail.retryable ? "retry_after_access_or_refresh" : "requires_changed_source";
        detail.assetBytes = 0;
        warnings.preparationFailed++;
        const note = document.createElement(target.closest("p,td,th") ? "span" : "p");
        if (!ordinaryImage && !widget && boundaryProblem(visual, answer, blockCounts(visual))) return rebuildBoundary(visual);
        note.dataset.nhcFailure = "";
        if (target.hasAttribute("data-nhc-grid-cell")) note.dataset.nhcGridCell = target.dataset.nhcGridCell;
        if (capturePermission) note.dataset.nhcCapturePending = String(index + 1);
        note.dataset.nhcSequence = target.dataset.notionHybridVisual;
        note.textContent = detail.errorCode === "native_data_only" ? "[원본 화면 대신 읽을 수 있는 데이터를 옮겼습니다.]"
          : "[" + (attachment ? "첨부 " + name : (ordinaryImage ? "이미지" : "시각화") + " " + (index + 1)) + " 준비 실패]";
        appendDataTable(target, dataTable);
        target.replaceWith(note);
        entries.set(visual, { detail });
      }
      diagnostics.push(detail);
    }
    function rebuildBoundary(visual) {
      excluded.add(visual);
      return prepareCopy({answer,range,allowScreen}, marked, onProgress, {entries,theme}, excluded);
    }
    convertMathToText(clone);
    styleTables(clone);
    clone.querySelectorAll("iframe, frame, object, embed, link, base, meta, picture > source").forEach((element) => element.remove());
    for (const element of clone.querySelectorAll("*")) {
      for (const attr of Array.from(element.attributes)) {
        if (/^on/i.test(attr.name) || ["srcset", "hidden", "inert", "aria-hidden", "contenteditable"].includes(attr.name)
          || (/^(href|src|xlink:href)$/i.test(attr.name) && /^\s*javascript:/i.test(attr.value))) {
          element.removeAttribute(attr.name);
        }
      }
    }
    const wrapper = document.createElement("div");
    wrapper.style.cssText = computedInlineStyle(answer, answer);
    wrapper.style.maxWidth = "100%";
    if (clone.matches(CONTENT_BLOCK_SELECTOR)) wrapper.append(clone);
    else wrapper.append(...clone.childNodes);
    const bundle = globalThis.notionHybridBlocks(wrapper, visuals, images);
    const usable = wrapper.cloneNode(true);
    usable.querySelectorAll("[data-nhc-failure]").forEach(node => node.remove());
    const meaningful = Boolean(usable.textContent.trim() || usable.querySelector("img,[data-nhc-media],[data-notion-visual],[data-notion-equation],[data-nhc-task-label],hr"));
    const after = contentInventory(wrapper,visualTargets);
    const successful = warnings.preparationFailed ? globalThis.notionHybridBlocks(usable,visuals,images) : bundle;
    const integrity = checkIntegrity(before, after, bundle, mediaByPosition);
    integrity.contentPreserved = integrity.ok && !warnings.preparationFailed;
    const nativeGrids = wrapper.querySelectorAll("[data-nhc-grid]").length;
    const rows = [...wrapper.querySelectorAll("[data-nhc-grid]")].flatMap(node=>JSON.parse(node.dataset.nhcGrid)).filter(row=>row.length>1);
    const outputRows=[];
    const collectColumnLists=blocks=>{
      for (const node of blocks) {
        if (node.type==="column_list") outputRows.push(node);
        if (node[node.type]?.children) collectColumnLists(node[node.type].children);
      }
    };
    if (nativeGrids) collectColumnLists(bundle.children);
    if (nativeGrids && (rows.length!==outputRows.length || rows.some((row,i)=>row.length!==outputRows[i].column_list.children.length
      || row.some((ratio,j)=>ratio!==outputRows[i].column_list.children[j].column.width_ratio)))) {
      integrity.ok = false;
      integrity.reason="image_layout";
      integrity.contentPreserved=false;
    }
    const report = { imageLayouts:plan.imageLayouts, sourceInventory:plan.sourceInventory, originalInventory:before.counts, preparedInventory:after.counts, integrity, rejectedBoundaries:plan.rejected, packageId: id, packageVersion: "0.5.8", mediaBytes, nativeBlocks: successful.children.filter((node) => !Object.hasOwn(node, "nhc_asset")).length,
      codeBlocks: wrapper.querySelectorAll("pre").length, diagnostics };
    Object.assign(bundle, { packageVersion:"0.5.8", autoPartial:false, warnings, diagnostics: diagnostics.map(({contentId, status, stage, errorCode, source, runtime, assetRef}) => ({contentId, status, stage, errorCode, source, runtime, assetIndex:diagnosticAssetIndex(bundle.assets, visuals, assetRef)})) });
    return { id, meaningful, wrapper, visuals, images, assets, theme, warnings, entries, bundle, report, plan };
  }

  function preparationReason(code) {
    const reasons = {
      capture_permission: "캡처 권한 필요",
      image_source: "원본 주소 없음",
      image_fetch: "브라우저에서 원본을 읽을 수 없음",
      image_size: "이미지 크기 제한 초과",
      image_format: "지원하지 않는 이미지 형식",
      image_decode: "손상되었거나 읽을 수 없는 이미지",
      package_size: "패키지 크기 제한 초과",
      style_cloning_failed: "원본 UI 복제 실패",
      rasterization_failed: "대체 이미지 생성 실패",
      native_data_only: "편집 가능한 표로 보존",
      original_visual_unavailable: "원본 화면 데이터를 읽을 수 없음",
      attachment_source: "다른 서비스에서 읽을 수 있는 첨부 주소가 없음",
      attachment_fetch: "첨부 파일 다운로드 실패",
      attachment_format: "첨부 파일 형식을 확인하지 못함"
    };
    if (Object.hasOwn(reasons, code)) return reasons[code];
    if (/^image_http_\d{3}$/.test(code)) return "이미지 요청 실패 (HTTP " + code.slice(-3) + ")";
    return "준비 실패";
  }

  async function showPreparedPreview(payload) {
    const preview = payload.wrapper.cloneNode(true);
    for (const node of preview.querySelectorAll("[data-nhc-capture-pending]")) {
      node.textContent = "[항목 " + node.dataset.nhcCapturePending + " 캡처 대기]";
    }
    for (let item of preview.querySelectorAll("[data-nhc-task]")) {
      if (item.hasAttribute("data-nhc-task-label")) {
        const row = document.createElement("p");
        row.textContent = item.dataset.nhcTaskLabel;
        row.dataset.nhcTask = item.dataset.nhcTask;
        item.replaceWith(row);
        item = row;
      }
      const control = document.createElement("input");
      control.type = "checkbox";
      control.checked = item.dataset.nhcTask === "true";
      if (control.checked) control.setAttribute("checked", "");
      control.disabled = true;
      control.setAttribute("aria-label", item.textContent.trim().slice(0, 120));
      item.style.listStyleType = "none";
      item.prepend(control);
    }
    // Some pages restrict scripts in child previews. Keep a bounded passive
    // preview as well, without duplicating a large copy package as base64.
    const fallbacks = new Map();
    let remaining = 8 * 1024 * 1024;
    for (const image of preview.querySelectorAll("[data-nhc-image]")) {
      image.loading = "lazy";
      const { blob } = payload.images.get(image.dataset.nhcImage);
      if (blob.size <= remaining && blob.size <= 1024 * 1024) {
        if (!fallbacks.has(blob)) fallbacks.set(blob, await globalThis.nhcImageExtractor.asDataUrl(blob));
        image.src = fallbacks.get(blob);
        remaining -= blob.size;
      }
    }
    const runtime = await globalThis.nhcControlScript(true);
    return globalThis.notionHybridPreview.previewDocument(preview.outerHTML, payload.theme, payload.visuals, runtime).html;
  }

  async function openConnection() {
    try {
      await globalThis.notionHybridRequest("NHC_OPTIONS");
    } catch (error) {
      showToast(error.message, true);
    }
  }

  function requireIntegrity(payload) {
    if (!payload.report.integrity.ok) {
      throw new Error("원본과 준비된 본문의 구성이나 순서가 달라 복사를 중단했습니다. Shift+N 미리보기에서 진단을 확인하세요. (" + payload.report.integrity.reason + ")");
    }
  }

  async function persistPreview(payload) {
    requireIntegrity(payload);
    const key = payload.id;
    const request = globalThis.notionHybridRequest;
    const bundle = { ...payload.bundle, assets: payload.bundle.assets.map((asset) => asset.visual
      ? { type: "stored-visual", title: asset.title } : asset) };
    await request("NHC_STAGE_BEGIN", { key });
    try {
      for (const [index, asset] of payload.bundle.assets.entries()) {
        if (asset.visual) {
          await request("NHC_STAGE_ASSET", { key, index, visual: asset.visual });
        } else if (asset.type === "stored-image" || asset.type === "stored-file") {
          const { blob } = payload.assets.get(asset.ref);
          for (let offset = 0; offset < blob.size; offset += 256 * 1024) {
            const bytes = await blob.slice(offset, offset + 256 * 1024).arrayBuffer();
            await request("NHC_STAGE_ASSET", { key, index, offset, mime: blob.type, data: btoa(Array.from(new Uint8Array(bytes), (value) => String.fromCharCode(value)).join("")) });
          }
        }
      }
      await request("NHC_DRAFT", { key, bundle });
      payload.persisted = true;
    } catch (error) {
      await request("NHC_STAGE_CANCEL", { key }).catch(() => {});
      throw error;
    }
  }

  async function allowPartial(summary) {
    const dialog = document.createElement("dialog");
    dialog.dataset.nhcApprove = "";
    dialog.style.cssText = "position:fixed;max-width:min(540px,85vw);padding:18px;border:1px solid #7c8493;border-radius:12px;background:#20242c;color:white;font:14px system-ui";
    const title = document.createElement("h3");
    title.textContent = "일부 항목을 준비하지 못했습니다";
    const details = document.createElement("p");
    details.style.cssText = "white-space:pre-wrap;max-height:40vh;overflow:auto";
    details.textContent = summary;
    let accepted = false;
    dialog.append(title,details,uiButton("취소",()=>dialog.close()),uiButton("준비된 항목 복사",()=>{accepted=true;dialog.close();}));
    document.documentElement.append(dialog);
    const closed = new Promise(resolve=>dialog.addEventListener("close",resolve,{once:true}));
    dialog.showModal();
    await closed;
    dialog.remove();
    return accepted;
  }

  async function copyPayload(payload) {
    requireIntegrity(payload);
    const request = globalThis.notionHybridRequest;
    const key = payload.id;
    if (!payload.meaningful) throw new Error("삽입할 수 있는 본문이나 자료가 없습니다. 미리보기에서 실패 항목을 확인하세요.");
    if (payload.warnings.preparationFailed && !payload.partialApproved) {
      const failures = payload.report.diagnostics.filter(item=>item.status === "failed");
      const summary = failures.map(item => item.sequence+"번 "+item.message).join("\n");
      if (!await allowPartial(summary)) throw new Error("복사를 취소했습니다.");
      payload.partialApproved = true;
    }
    if (!payload.persisted) await persistPreview(payload);
    if (!payload.activated) {
      await request("NHC_STAGE", { key });
      payload.activated = true;
    }
    const marker = globalThis.notionHybridMarker;
    await writeClipboard('<span id="' + marker.HTML_PREFIX + key + '">&#8290;</span>', marker.plainSuffix(key));
    const warning = payload.warnings.preparationFailed ? " 준비 실패 " + payload.warnings.preparationFailed + "개는 원래 위치에 표시합니다." : "";
    showToast("복사 완료. Chrome의 Notion 탭 본문에서 Ctrl+V를 한 번 누르세요." + warning, Boolean(warning), 8000);
  }

  async function checkConnection() {
    const status = await globalThis.notionHybridRequest("NHC_CONNECTION");
    if (status.connected) return true;
    showToast("Notion API 토큰을 한 번 연결한 뒤 N을 누르세요.", true, 12000);
    document.getElementById("__notion_hybrid_copy_toast")?.append(uiButton("연결 설정", openConnection));
    return false;
  }

  function copyDirect(target, marked = new Set(), setState = () => {}) {
    if (copying) return;
    if (previewCopy?.target.answer === target.answer) { previewCopy.copy(); return; }
    closePreview?.();
    document.getElementById("__notion_hybrid_copy_toast")?.remove();
    copying = true;
    pendingCapture = null;
    setState("busy");
    void (async () => {
      if (!await checkConnection()) {
        setState("ready");
        return;
      }
      const payload = await prepareCopy(target, marked, (done,total,stage) => {
        if (total >= 5) showToast(stage + " · " + (done + 1) + "/" + total);
      });
      await copyPayload(payload);
      setState("done");
    })().catch((error) => {
      if (error instanceof CaptureActivationError) pendingCapture = { target, marked };
      setState("error");
      showToast(error.message || String(error), true, 10000);
    }).finally(() => { copying = false; });
  }

  function uiButton(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("data-notion-hybrid-control", "");
    button.style.cssText = "display:inline-flex;align-items:center;box-sizing:border-box;width:auto;min-width:max-content;height:auto;white-space:nowrap;margin:3px;padding:5px 10px;border:1px solid var(--nhc-border,#687182);border-radius:6px;background:var(--nhc-button,#202a3b);color:inherit;cursor:pointer;font:13px system-ui";
    button.addEventListener("click", action);
    return button;
  }

  function pickBlock(target, onPick, onClose) {
    const { answer, range } = target;
    const hint = document.createElement("div");
    hint.textContent = "시각화 위로 마우스를 옮기세요. ↑/↓로 영역 크기 조절 · 클릭 또는 Enter로 추가 · Esc로 취소";
    hint.style.cssText = "position:fixed;left:12px;top:12px;z-index:2147483647;padding:10px 14px;background:#202a3b;color:#fff;border-radius:8px;font:14px system-ui;pointer-events:none";
    const outline = document.createElement("div");
    outline.style.cssText = "position:fixed;display:none;z-index:2147483647;border:2px solid #60a5fa;background:#60a5fa22;box-sizing:border-box;pointer-events:none";
    document.documentElement.append(hint, outline);
    let choices = [];
    let currentHit = null;
    let index = 0;
    const allowed = "div, section, figure, svg, canvas, img, iframe, aside, p, pre, table";
    const selected = () => choices[index];

    function draw() {
      const block = selected();
      outline.style.display = block ? "block" : "none";
      if (!block) return;
      const r = block.getBoundingClientRect();
      Object.assign(outline.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    }
    function move(event) {
      let hit = event.target;
      if (!(hit instanceof Element)) return;
      hit = hit.closest(allowed);
      if (hit === currentHit) return;
      currentHit = hit;
      choices = [];
      index = 0;
      for (let block = hit; block && block !== answer && answer.contains(block); block = block.parentElement) {
        if (!block.matches(allowed) || block.closest(COPY_OMIT_SELECTOR) || (range && !range.intersectsNode(block))) continue;
        const rect = block.getBoundingClientRect();
        if (rect.width >= 32 && rect.height >= 24) choices.push(block);
      }
      draw();
    }
    function close() {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("click", choose, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", draw, true);
      outline.remove();
      hint.remove();
      cancelPick = null;
      onClose();
    }
    function choose(event) {
      const block = selected();
      if (!block) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
      onPick(block);
    }
    function key(event) {
      if (!["ArrowUp", "ArrowDown", "Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") close();
      else if (event.key === "Enter") choose(event);
      else {
        index = Math.max(0, Math.min(choices.length - 1, index + (event.key === "ArrowUp" ? 1 : -1)));
        draw();
      }
    }
    cancelPick = close;
    window.addEventListener("pointermove", move, true);
    window.addEventListener("click", choose, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", draw, true);
  }

  function openPreview(target, pickImmediately = false) {
    if (copying) return;
    closePreview?.();
    const marked = new Set();
    let payload = null;
    const theme = globalThis.notionHybridPreview.captureTheme(target.answer);
    const panel = document.createElement("section");
    panel.setAttribute("aria-label", "Notion 복사 미리보기");
    panel.setAttribute("data-notion-hybrid-control", "");
    panel.style.cssText = "position:fixed;right:16px;bottom:16px;width:min(650px,calc(100vw - 32px));box-sizing:border-box;z-index:2147483646;border:1px solid GrayText;border-radius:12px;padding:12px;box-shadow:0 8px 32px #0005;font:14px/1.45 system-ui";
    panel.style.backgroundColor = theme.dark ? "#222" : "#fafafa";
    panel.style.color = theme.foreground;
    panel.style.colorScheme = theme.dark ? "dark" : "light";
    panel.style.setProperty("--nhc-button", theme.dark ? "#303030" : "#fff");
    const title = document.createElement("strong");
    title.textContent = "Notion 복사 미리보기";
    const status = document.createElement("div");
    status.style.margin = "6px 3px";
    status.setAttribute("role", "status");
    const frame = document.createElement("iframe");
    frame.title = "복사할 답변";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.style.cssText = "display:none;width:100%;height:min(50vh,460px);border:0;border-radius:6px";
    frame.style.backgroundColor = theme.background;

    const beginPick = () => {
      if (copying) return;
      panel.style.display = "none";
      pickBlock(target, (block) => {
        for (const other of marked) {
          if (other.contains(block) || block.contains(other)) marked.delete(other);
        }
        marked.add(block);
        payload = null;
        void update();
      }, () => { panel.style.display = ""; });
    };

    async function update(retry = false, copyAfterCapture = false) {
      if (copying) return;
      copying = true;
      pendingCapture = null;
      status.textContent = "본문과 시각화를 확인하고 있습니다.";
      frame.style.display = "none";
      copyButton.disabled = true;
      retryButton.disabled = true;
      const cached = retry ? payload : null;
      retireDraft(payload);
      payload = null;
      try {
        payload = await prepareCopy({ ...target, allowScreen:copyAfterCapture }, marked, (done, total, stage) => {
          status.textContent = stage + " · " + done + "/" + total;
        }, cached);
        const ready = payload;
        requireIntegrity(ready);
        if ((await globalThis.notionHybridRequest('NHC_CONNECTION')).connected) await persistPreview(ready);
        const previewHtml = await showPreparedPreview(ready);
        frame.addEventListener("load", () => {
          if (payload !== ready) return;
          frame.contentWindow.postMessage({ type: "nhc-preview-images", assets: [...ready.images].map(([key, asset]) => [key, asset.blob]) }, "*");
        }, { once: true });
        frame.srcdoc = previewHtml;
        copyButton.disabled = false;
        frame.style.display = "block";
        const details = [];
        const sources = payload.report.diagnostics.map(({ source }) => source);
        for (const [code, label] of [["decoded_image", "PNG 변환 이미지"], ["external_image", "공개 외부 이미지"],
          ["attachment_file", "첨부 파일"], ["external_attachment", "공개 외부 첨부"], ["original_html", "원본 HTML"], ["original_svg", "원본 SVG"], ["interactive_html", "조작 가능한 HTML"]]) {
          const count = sources.filter((source) => source === code).length;
          if (count) details.push(label + " " + count + "개");
        }
        const linkedCharts = [...payload.visuals.values()].filter((visual) => visual.chart?.capabilities.dataEditing).length;
        if (linkedCharts) details.push("수정할 수 있는 차트 " + linkedCharts + "개");
        if (payload.warnings.snapshot) details.push("이미지로 보존 " + payload.warnings.snapshot + "개");
        if (payload.warnings.limitedInteraction) details.push("일부 조작 미지원 " + payload.warnings.limitedInteraction + "개");
        if (payload.warnings.missingFont) details.push("원본 글꼴 파일을 읽지 못함 " + payload.warnings.missingFont + "개");
        const ordinary = payload.report.diagnostics.filter(({ source }) => source === "original_image").length;
        details.unshift("문서 블록 " + payload.report.nativeBlocks + "개", "코드 " + payload.report.codeBlocks + "개", "원본 이미지 " + ordinary + "개");
        const failed = payload.report.diagnostics.filter(({ status }) => status === "failed");
        const needsCapture = failed.filter(({ errorCode }) => ["capture_permission","original_visual_unavailable"].includes(errorCode));
        const otherFailures = failed.filter(item => !needsCapture.includes(item));
        if (otherFailures.length) {
          details.push("준비 실패 " + otherFailures.length + "개 (" + otherFailures.map(({ sequence, errorCode, message }) => sequence + "번 " + errorCode + " · " + message).join(", ") + ")");
        }
        retryButton.disabled = !otherFailures.length;
        if (needsCapture.length) {
          pendingCapture = { target, resume: () => update(true, true) };
          details.push("원본 화면 데이터 없음 " + needsCapture.length + "개");
        }
        status.textContent = details.join(" · ") || "본문을 확인했습니다.";
        if (copyAfterCapture && !failed.length) {
          await copyPayload(ready);
          closePreview?.();
        }
      } catch (error) {
        if (error instanceof CaptureActivationError) pendingCapture = { target, resume: () => update() };
        status.textContent = error.message || String(error);
      } finally {
        copying = false;
      }
    }

    function retireDraft(previous) {
      if (previous?.persisted && !previous.activated) void globalThis.notionHybridRequest('NHC_STAGE_CANCEL', {key:previous.id}).catch(() => {});
    }
    closePreview = () => {
      retireDraft(payload);
      cancelPick?.();
      if (pendingCapture?.resume) pendingCapture = null;
      panel.remove();
      closePreview = null;
      previewCopy = null;
    };
    const importFile = document.createElement("input");
    importFile.type = "file";
    importFile.accept = ".csv,.xlsx,.json";
    importFile.hidden = true;
    importFile.addEventListener("change", async () => {
      const file = importFile.files?.[0];
      if (!file) return;
      const candidates = marked.size ? [...marked] : collectVisuals(target.answer, marked).filter((node) => !node.matches("img"));
      if (candidates.length !== 1) {
        status.textContent = "시각화 지정을 눌러 이 파일에 연결할 도식을 하나 선택하세요.";
        importFile.value = "";
        return;
      }
      try {
        const table = await globalThis.notionHybridDataSources.fromFile(file);
        if (!table) throw new Error("데이터의 열과 행을 확인하세요.");
        globalThis.notionHybridChartFiles.set(candidates[0], table);
        await update();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        importFile.value = "";
      }
    });
    const reportButton = (download) => {
      if (!payload) return;
      const json = JSON.stringify(payload.report, null, 2);
      if (!download) {
        void navigator.clipboard.writeText(json).then(() => { status.textContent = "진단 결과를 복사했습니다."; },
          () => { status.textContent = "진단 결과 JSON 저장을 사용하세요."; });
        return;
      }
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "notion-copy-diagnostics.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const copyButton = uiButton("Notion에 복사", async () => {
      if (!payload || copying) return;
      copying = true;
      copyButton.disabled = true;
      try {
        if (await checkConnection()) {
          await copyPayload(payload);
          closePreview?.();
        }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        copying = false;
        copyButton.disabled = false;
      }
    });
    copyButton.disabled = true;
    previewCopy = { target, copy: () => copyButton.click() };
    const retryButton = uiButton("실패 항목 재시도", () => void update(true));
    retryButton.disabled = true;
    panel.append(title, status,
      copyButton, retryButton, uiButton("미리보기 갱신", () => void update()),
      uiButton("진단 복사", () => reportButton(false)), uiButton("진단 JSON 저장", () => reportButton(true)),
      uiButton("시각화 지정", beginPick),
      uiButton("데이터 파일 선택", () => importFile.click()), importFile,
      uiButton("닫기", () => closePreview?.()), frame
    );
    document.documentElement.append(panel);
    if (pickImmediately) beginPick();
    else void update();
  }

  const answerButtons = new Map();

  function createAnswerIcon(answer) {
    const host = document.createElement("span");
    host.setAttribute("data-notion-hybrid-control", "");
    host.style.cssText = "display:inline-flex;flex:0 0 32px;width:32px;min-width:32px;height:32px;vertical-align:middle";
    const shadow = host.attachShadow({ mode: "open" });
    const css = document.createElement("style");
    css.textContent = `
      button { box-sizing:border-box; display:grid; place-items:center; width:32px; height:32px;
        flex:none; border:0; border-radius:8px; background:transparent; color:inherit;
        padding:0; cursor:pointer; }
      button:hover { background:color-mix(in srgb,currentColor 11%,transparent); }
      button:focus-visible { outline:2px solid currentColor; outline-offset:1px; }
      button[data-state="busy"] { cursor:progress; opacity:.6; }
      button[data-state="error"] { color:#d86161; }
      svg { width:17px; height:17px; display:block; pointer-events:none; }
    `;
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Notion 복사 · Shift+클릭: 미리보기";
    button.setAttribute("aria-label", "Notion 복사. Shift+클릭으로 미리보기");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.55");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    button.append(svg);
    shadow.append(css, button);
    const icons = {
      ready: "M5 3h8l3 3v11H5z M8 13v-5l4 5V8",
      busy: "M10 3a7 7 0 1 1-7 7",
      done: "m4 10 4 4 8-8",
      error: "M10 4v8m0 3h.01"
    };
    let resetTimer;
    const state = (value) => {
      clearTimeout(resetTimer);
      button.dataset.state = value;
      button.setAttribute("aria-busy", String(value === "busy"));
      path.setAttribute("d", icons[value]);
      if (value === "done" || value === "error") resetTimer = setTimeout(() => state("ready"), 2500);
    };
    state("ready");
    const preview = (event) => {
      event.preventDefault();
      event.stopPropagation();
      openPreview({ answer });
    };
    button.addEventListener("click", (event) => {
      if (event.shiftKey) preview(event);
      else {
        event.stopPropagation();
        copyDirect({ answer }, new Set(), state);
      }
    });
    button.addEventListener("contextmenu", preview);
    return host;
  }

  function actionSlot(anchor, answer) {
    // When the native button sits in its own tooltip wrapper, insert after
    // that wrapper so the native tooltip remains scoped to its own button.
    let slot = anchor;
    while (slot.parentElement && slot.parentElement !== answer && answer.contains(slot.parentElement)
      && slot.parentElement.childElementCount === 1 && slot.parentElement.matches("span, [data-tooltip-trigger]")) {
      slot = slot.parentElement;
    }
    return slot;
  }

  function addAnswerButtons() {
    const answers = new Map(findAnswers().map(({ answer, anchor }) => [answer, anchor]));
    for (const [answer, controls] of answerButtons) {
      if (!answers.has(answer)) {
        controls.remove();
        answerButtons.delete(answer);
      }
    }
    for (const [answer, anchor] of answers) {
      let controls = answerButtons.get(answer);
      if (!controls) {
        controls = createAnswerIcon(answer);
        answerButtons.set(answer, controls);
      }
      const slot = anchor ? actionSlot(anchor, answer) : answer;
      if (slot.nextElementSibling !== controls) slot.after(controls);
    }
  }

  if (CHAT_HOSTS.has(location.hostname)) {
    let scanTimer;
    const scheduleScan = () => {
      if (scanTimer) return;
      scanTimer = setTimeout(() => {
        scanTimer = null;
        addAnswerButtons();
      }, 400);
    };
    addAnswerButtons();
    new MutationObserver(scheduleScan).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-message-author-role", "data-turn", "data-testid", "aria-label", "title", "hidden", "aria-hidden"]
    });
    window.addEventListener("scroll", scheduleScan, { capture: true, passive: true });
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "COPY_HYBRID" && message?.type !== "START_MANUAL_CAPTURE") return;
    if (!CHAT_HOSTS.has(location.hostname)) {
      showToast("Chrome에서 chatgpt.com 대화를 열고 답변이 있는 탭에서 확장 아이콘을 누르세요.", true, 10000);
      return;
    }
    if (copying) return;
    if (message.type === "COPY_HYBRID" && pendingCapture?.target.answer.isConnected) {
      if (pendingCapture.resume) void pendingCapture.resume();
      else copyDirect({ ...pendingCapture.target, allowScreen:true }, pendingCapture.marked);
      return;
    }
    const target = getCopyTarget();
    if (!target) return;
    if (message.type === "START_MANUAL_CAPTURE") {
      openPreview(target, true);
      return;
    }
    copyDirect({ ...target, allowScreen:true });
  });
})();
