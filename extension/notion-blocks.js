(() => {
  const headings = /^(h[1-6])$/;
  const containers = "article, section, div, p, main, aside, figure, figcaption, picture, header, footer";
  const blockDescendants = 'table,pre,hr,ul,ol,blockquote,details,h1,h2,h3,h4,h5,h6,img,[data-notion-visual],[data-nhc-media],[data-nhc-task-label],[data-notion-equation-mode="display"]';
  const block = (type, value) => ({ object: "block", type, [type]: value });

  function textObjects(text, annotations, link) {
    const output = [];
    for (let start = 0; start < text.length;) {
      let end = Math.min(start + 1900, text.length);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
      const fragment = { type: "text", text: { content: text.slice(start, end) } };
      if (Object.keys(annotations).length) fragment.annotations = annotations;
      if (link) fragment.text.link = { url: link };
      output.push(fragment);
      start = end;
    }
    return output;
  }

  function expression(node) {
    const value = (node.dataset.notionEquation || "").trim();
    if (!value || value.length > 1000) throw new Error("길이가 1,000자를 넘는 수식은 별도로 옮겨야 합니다.");
    return value;
  }

  function inline(node, annotations = {}, link = null, onMedia) {
    if (node.nodeType === Node.TEXT_NODE) return textObjects(node.data.replace(/\s+/g, " "), annotations, link);
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    if (node.hasAttribute("data-notion-equation")) return [{ type: "equation", equation: { expression: expression(node) } }];
    if (node.localName === "br") return textObjects("\n", annotations, link);
    if (node.localName === "img" || node.hasAttribute("data-notion-visual") || node.hasAttribute("data-nhc-media")) {
      if (onMedia) return onMedia(node);
      throw new Error("인라인 시각화의 위치를 안전하게 확인할 수 없습니다.");
    }
    const tags = { strong: "bold", b: "bold", em: "italic", i: "italic", s: "strikethrough", del: "strikethrough", u: "underline", code: "code" };
    const mark = tags[node.localName];
    const color=["gray","green"].includes(node.dataset?.nhcTextColor) ? node.dataset.nhcTextColor : null;
    const next = {...annotations,...(mark?{[mark]:true}:{}),...(color?{color}:{})};
    const url = node.getAttribute("href") || "";
    const nextLink = node.localName === "a" && /^https?:\/\/[^\s<>]+$/i.test(url) && url.length < 2000 ? url : link;
    return Array.from(node.childNodes).flatMap((child) => inline(child, next, nextLink, onMedia));
  }

  function meaningful(rich) {
    return rich.some((item) => item.type === "equation" || item.text?.content.trim());
  }

  function buildBlocks(root, visuals = new Map(), images = new Map()) {
    const assets = [];
    const references = new Map();
    const makeAsset = (node) => {
      const visual = visuals.get(node.dataset.notionVisual);
      const image = images.get(node.dataset.nhcImage ?? node.dataset.nhcMedia);
      if (image) {
        if (!references.has(image)) {
          references.set(image, assets.length);
          const { ref, blob, remote, filename } = image;
          assets.push(remote ? {type:"remote-media",ref,...remote} : { type: filename ? "stored-file" : "stored-image", ref, mime: blob.type, size: blob.size, filename });
        }
        return { nhc_asset: references.get(image) };
      }
      const source = node.getAttribute("src") || "";
      const caption = (node.alt || node.getAttribute("aria-label") || "시각화").slice(0, 160);
      if (visual) {
        assets.push({ type: "visual", title: caption, visual });
      } else if (/^data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp);base64,/i.test(source)) {
        assets.push({ type: "image", source, title: caption });
      } else if (/^https:\/\/[^\s<>]+$/i.test(source) && source.length <= 2000) {
        return block("image", { type: "external", external: { url: source } });
      } else {
        return block("paragraph", { rich_text: textObjects("[이미지 원본을 준비하지 못했습니다.]", {}, null) });
      }
      return { nhc_asset: assets.length - 1 };
    };

    const visitChildren = (container) => {
      const output = [];
      let rich = [];
      const flush = () => {
        if (meaningful(rich)) output.push(block("paragraph", { rich_text: rich }));
        rich = [];
      };
      for (const node of container.childNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) {
          rich.push(...inline(node));
          continue;
        }
        const tag = node.localName;
        const styleBlocks = node.querySelector(blockDescendants);
        if (node.hasAttribute("data-nhc-grid") && node.children.length >= 2
          && [...node.children].every(cell => cell.hasAttribute("data-nhc-grid-cell"))) {
          flush();
          let offset = 0;
          for (const row of JSON.parse(node.dataset.nhcGrid)) {
            const columns = row.map(width_ratio => {
              const cell = node.children[offset++];
              const children = cell.matches("img,[data-nhc-media]") ? [makeAsset(cell)] : visitChildren(cell);
              return block("column", { width_ratio, children: children.length ? children :
                [block("paragraph", { rich_text:textObjects(cell.textContent.trim() || "[이미지 준비 실패]", {}, null) })] });
            });
            if(columns.length===1)output.push(...columns[0].column.children);
            else output.push(block("column_list", { children:columns }));
          }
        } else if (node.hasAttribute("data-nhc-task-label") && tag !== "li") {
          flush();
          output.push(block("to_do", {
            checked: node.dataset.nhcTask === "true",
            rich_text: textObjects(node.dataset.nhcTaskLabel, {}, null)
          }));
        } else if (node.hasAttribute("data-notion-visual") || tag === "img" || node.hasAttribute("data-nhc-media")) {
          flush();
          output.push(makeAsset(node));
        } else if (node.dataset.notionEquationMode === "display") {
          flush();
          output.push(block("equation", { expression: expression(node) }));
        } else if (node.hasAttribute("data-nhc-mixed-header")) {
          flush();
          const title=node.querySelector("h3");
          const badge=node.querySelector('[data-d-component="badge"]');
          output.push(block("heading_3",{rich_text:[...inline(title),...textObjects("  "+badge.textContent.trim(),{color:"green",bold:true},null)]}));
        } else if (headings.test(tag)) {
          flush();
          const media = [];
          const ink=node.dataset.nhcTextColor;
          const annotations=ink ? {color:ink} : {};
          const text = Array.from(node.childNodes).flatMap((child) => inline(child, annotations, null, (element) => {
            media.push(makeAsset(element));
            return [];
          }));
          if (meaningful(text)) output.push(block("heading_" + (node.hasAttribute("data-nhc-metric-value") ? 3 : Math.min(Number(tag[1]), 3)), { rich_text: text }));
          output.push(...media);
        } else if (tag === "ul" || tag === "ol") {
          flush();
          const type = tag === "ul" ? "bulleted_list_item" : "numbered_list_item";
          for (const item of Array.from(node.children).filter((child) => child.localName === "li")) {
            const items = visitChildren(item);
            const initial = items[0]?.type === "paragraph" ? items.shift().paragraph.rich_text : [];
            const checked = item.getAttribute("data-nhc-task");
            const task = checked === null ? {} : { checked: checked === "true" };
            output.push(block(checked === null ? type : "to_do", { rich_text: initial, ...task, ...(items.length ? { children: items } : {}) }));
          }
        } else if (tag === "table") {
          flush();
          const media = [];
          output.push(table(node, (element) => {
            media.push(makeAsset(element));
            return textObjects("[그림 " + media.length + "]", {}, null);
          }), ...media);
          const nested = [...node.querySelectorAll("table")].filter(child=>child.parentElement.closest("table")===node);
          for (const child of nested) output.push(...visitChildren({childNodes:[child]}));
        } else if (tag === "pre") {
          flush();
          output.push(block("code", { language: node.dataset.nhcCodeLanguage || "plain text", rich_text: textObjects(node.textContent, {}, null) }));
        } else if (tag === "hr") {
          flush();
          output.push(block("divider", {}));
        } else if (tag === "details" && node.querySelector(":scope > summary")) {
          flush();
          const summary = node.querySelector(":scope > summary");
          const inner = node.cloneNode(true);
          inner.querySelector(":scope > summary").remove();
          const children = visitChildren(inner);
          output.push(block("toggle",{ rich_text:inline(summary), ...(children.length ? {children} : {}) }));
        } else if (node.hasAttribute("data-nhc-mixed-card")) {
          flush();
          const items=visitChildren(node);
          if(items.length)output.push(block("callout",{rich_text:[],icon:{type:"emoji",emoji:"📋"},color:"gray_background",children:items}));
        } else if (tag === "aside" && node.getAttribute("role") === "note") {
          flush();
          const items = visitChildren(node);
          const title = items[0]?.type === "paragraph" ? items.shift().paragraph.rich_text : [];
          output.push(block("callout",{rich_text:title,...(items.length ? {children:items} : {})}));
        } else if (tag === "blockquote") {
          flush();
          const items = visitChildren(node);
          const initial = items[0]?.type === "paragraph" ? items.shift().paragraph.rich_text : [];
          output.push(block("quote", { rich_text: initial, ...(items.length ? { children: items } : {}) }));
        } else if (node.matches(containers) || styleBlocks) {
          flush();
          output.push(...visitChildren(node));
        } else {
          rich.push(...inline(node));
        }
      }
      flush();
      return output;
    };
    return { format: "nhc-native-v1", children: visitChildren(root), assets };
  }

  function table(node, onMedia) {
    const htmlRows = Array.from(node.rows);
    const rows = htmlRows.map(() => []);
    for (let y = 0; y < htmlRows.length; y++) {
      let x = 0;
      for (const cell of htmlRows[y].cells) {
        while (rows[y][x] !== undefined) x++;
        const copy=cell.cloneNode(true);
        copy.querySelectorAll("table").forEach(nested => nested.replaceWith(document.createTextNode("[하위 표]")));
        rows[y][x] = Array.from(copy.childNodes).flatMap((child) => inline(child, {}, null, onMedia));
        for (let down = 0; down < Math.min(cell.rowSpan || 1, rows.length - y); down++) {
          for (let across = 0; across < Math.min(cell.colSpan || 1, 100); across++) {
            if (down || across) rows[y + down][x + across] ??= [];
          }
        }
        x += cell.colSpan || 1;
      }
    }
    const width = Math.max(0, ...rows.map((row) => row.length));
    if (!rows.length || !width || width > 100) throw new Error("비어 있거나 폭이 너무 넓은 표입니다.");
    const headers=Array.from(htmlRows[0].cells);
    const reportHeader=node.closest("[data-nhc-mixed-card]") && headers.length===2
      && headers[0].textContent.trim()==="Parameter" && headers[1].textContent.trim()==="Value";
    return block("table", {
      table_width: width,
      has_column_header: headers.every((cell) => cell.localName === "th") || Boolean(reportHeader),
      has_row_header: false,
      children: rows.map((row) => block("table_row", { cells: Array.from({ length: width }, (_, i) => row[i] || []) }))
    });
  }

  globalThis.notionHybridBlocks = buildBlocks;
})();
