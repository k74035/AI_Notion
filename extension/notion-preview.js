(() => {
  if (globalThis.notionHybridPreview) return;

  const CSP = "default-src 'none'; img-src data: blob:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const SVG = "http://www.w3.org/2000/svg";



  const colorSamples = new Map();
  const themeResults = new Map();
  let colorContext;

  function remember(cache, key, value) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(key, value);
    return value;
  }

  function sampleColor(color) {
    if (colorSamples.has(color)) return colorSamples.get(color);
    const rgba = /^rgba?\(\s*([\d.]+)\s*(?:,\s*|\s+)([\d.]+)\s*(?:,\s*|\s+)([\d.]+)(?:\s*(?:,|\/)\s*([\d.]+))?\s*\)$/i.exec(color);
    let sample = null;
    if (rgba) {
      sample = rgba.slice(1, 4).map(value => Math.round(Math.min(255, Number(value))));
      sample.push(Math.round(255 * Math.min(1, Number(rgba[4] ?? 1))));
    } else if (color && color !== "transparent") {
      if (!colorContext) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        colorContext = canvas.getContext("2d", { willReadFrequently:true });
      }
      if (colorContext) {
        colorContext.clearRect(0, 0, 1, 1);
        colorContext.fillStyle = "transparent";
        colorContext.fillStyle = color;
        colorContext.fillRect(0, 0, 1, 1);
        sample = Array.from(colorContext.getImageData(0, 0, 1, 1).data);
      }
    }
    return remember(colorSamples, color, sample);
  }

  function captureTheme(element) {
    const owner = element.ownerDocument;
    const view = owner.defaultView;
    for (let node = element; node; node = node.parentElement) {
      const color = view.getComputedStyle(node).backgroundColor;
      const sample = sampleColor(color);
      if (!sample || sample[3] < 244) continue;
      if (themeResults.has(color)) return themeResults.get(color);
      const [r,g,b] = sample;
      const dark = (299 * r + 587 * g + 114 * b) / 1000 < 135;
      return remember(themeResults, color, { background: "rgb(" + r + ", " + g + ", " + b + ")", dark, foreground: dark ? "#f1f1f1" : "#171717" });
    }
    const root = owner.documentElement;
    const scheme = root.dataset.theme || view.getComputedStyle(root).colorScheme;
    const classes = root.classList;
    const dark = classes.contains("dark") || scheme === "dark"
      || (!classes.contains("light") && scheme !== "light" && view.matchMedia("(prefers-color-scheme: dark)").matches);
    const key = dark ? "fallback-dark" : "fallback-light";
    return themeResults.get(key) || remember(themeResults, key, { background: dark ? "#171717" : "#fff", dark, foreground: dark ? "#f1f1f1" : "#171717" });
  }

  const LAYOUT = [
    "display", "position", "box-sizing", "width", "height", "min-width", "min-height", "max-width", "max-height",
    "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "gap", "column-gap", "row-gap", "grid-template-columns", "grid-template-rows", "grid-template-areas",
    "grid-column", "grid-row", "grid-auto-columns", "grid-auto-rows", "grid-auto-flow",
    "flex", "flex-grow", "flex-shrink", "flex-basis", "flex-direction", "flex-wrap", "order", "align-items", "align-self", "align-content", "justify-items", "justify-self", "justify-content",
    "top", "right", "bottom", "left", "z-index", "overflow-x", "overflow-y",
    "color", "background-color", "background-image", "background-size", "background-position", "background-repeat",
    "border-top", "border-right", "border-bottom", "border-left", "border-radius", "box-shadow", "outline",
    "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing",
    "text-align", "text-decoration", "text-overflow", "text-transform", "white-space", "word-break", "overflow-wrap",
    "visibility", "opacity", "transform", "transform-origin", "vertical-align", "object-fit", "object-position",
    "border-collapse", "border-spacing", "list-style-type", "direction", "appearance", "accent-color", "color-scheme", "aspect-ratio", "grid-area", "writing-mode",
    "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray",
    "stroke-linecap", "stroke-linejoin", "text-anchor", "font-variant-numeric", "dominant-baseline", "clip-path",
    "marker-start", "marker-mid", "marker-end", "stop-color", "stop-opacity", "paint-order",
    "filter", "backdrop-filter", "mask-image", "mask-size", "mask-position", "mask-repeat"
  ];
  const INACTIVE_TAGS = new Set(["time", "mark", "address", "kbd", "samp", "var", "abbr", "caption", "colgroup", "col", "del", "s", "wbr", "div", "section", "aside", "span", "p", "figure", "figcaption", "h1", "h2", "h3", "h4",
    "h5", "h6", "b", "strong", "em", "i", "u", "small", "sup", "sub", "code", "pre", "br", "hr", "ul", "ol", "li", "img",
    "button", "label", "input", "textarea", "select", "option", "output", "details", "summary", "fieldset", "legend", "form",
    "dl", "dt", "dd", "picture", "progress", "meter", "body", "blockquote", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "main", "article", "header", "footer", "canvas"]);
  const SVG_TAGS = new Set(["svg", "g", "a", "text", "tspan", "title", "desc", "path", "circle", "ellipse", "rect",
    "line", "polyline", "polygon", "defs", "clipPath", "marker", "linearGradient", "radialGradient", "stop", "mask", "symbol", "use", "foreignObject", "pattern", "textPath", "switch", "filter", "feGaussianBlur", "feOffset", "feFlood", "feBlend", "feComposite", "feMerge", "feMergeNode", "feColorMatrix", "feDropShadow"]);
  const SVG_ATTRS = new Set(["id", "viewBox", "width", "height", "preserveAspectRatio", "d", "x", "y", "x1", "x2", "y1", "y2", "dx", "dy",
    "cx", "cy", "r", "rx", "ry", "points", "pathLength", "transform", "orient", "refX", "refY", "markerWidth", "markerHeight", "markerUnits",
    "gradientUnits", "gradientTransform", "spreadMethod", "fx", "fy", "offset", "clipPathUnits", "maskUnits", "maskContentUnits",
    "patternUnits", "patternContentUnits", "patternTransform", "startOffset", "method", "spacing",
    "fill", "fill-rule", "stroke", "stroke-width", "stroke-dasharray", "text-anchor", "clip-path", "marker-start", "marker-mid", "marker-end",
    "textLength", "lengthAdjust", "href", "xlink:href", "stop-color", "stop-opacity", "flood-color", "flood-opacity", "stdDeviation", "in", "in2", "mode", "operator", "result", "type", "values", "filterUnits", "primitiveUnits", "k1", "k2", "k3", "k4"]);
  const OMIT = 'source, metadata, [hidden], [role="toolbar"], .modebar-container, .hoverlayer, .js-plotly-plot .draglayer, script, style, template, [data-notion-hybrid-control], .sr-only, .visually-hidden, .katex-mathml, mjx-assistive-mml';
  function chartAction(node) {
    return node.matches('button,[role="button"]')
      && /^(?:공유|차트 옵션|다이어그램 옵션|다이어그램 펼치기|share|chart options|diagram options|expand diagram)$/i.test(node.getAttribute("aria-label")?.trim() || "");
  }

  function chartVector(source) {
    if (source.matches("svg,iframe,canvas") || source.querySelector('input,select,textarea,[role="slider"],[role="checkbox"],[role="radio"],iframe,canvas')) return null;
    const bounds = source.getBoundingClientRect();
    const candidates = [...source.querySelectorAll("svg")].filter(svg => {
      const rect = svg.getBoundingClientRect();
      return rect.width >= Math.max(100, bounds.width * 0.75) && rect.height >= Math.max(45, bounds.height * 0.65);
    }).filter((svg, _, all) => !all.some(parent => parent !== svg && parent.contains(svg)));
    if (candidates.length !== 1) return null;
    const [svg] = candidates;
    const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const parent = text.parentElement;
      if (!text.data.trim() || svg.contains(parent) || parent.closest(OMIT) || getComputedStyle(parent).display === "none") continue;
      const action = parent.closest('button,[role="button"]');
      if (!action || !chartAction(action)) return null;
    }
    return svg;
  }
  const UNSUPPORTED = "video, audio, object, embed";
  const localUrlsOnly = (value) => !/url\s*\(/i.test(value.replace(/url\(\s*["']?#[a-zA-Z0-9_.:-]+["']?\s*\)/gi, ""));

  function bindLabeledSvg(root) {
    const reader = globalThis.notionHybridDataSources;
    const linked = reader.chartTable(root);
    const chosen = globalThis.notionHybridChartFiles?.get(root);
    const visible = [...root.querySelectorAll("table")].filter((node) => node.getClientRects().length > 0)
      .map((node) => reader.table(node, "visible_table"));
    const data = linked || chosen || (visible.length === 1 ? visible[0] : null);
    if (!data || data.columns.length !== 2 || data.rows.length < 2 || data.rows.length > 200
      || data.rows.some(([name, value]) => name == null || !Number.isFinite(value))) return null;
    const graphs = [...(root.matches("svg") ? [root] : []), ...root.querySelectorAll("svg")];
    if (graphs.length !== 1) return null;
    const graph = graphs[0];
    const bounds = graph.viewBox.baseVal;
    if (!(bounds.height > 0) || bounds.y !== 0) return null;
    const labeledRects = [...graph.querySelectorAll("rect")].map((element) => {
      const child = [...element.children].find((node) => node.localName === "title");
      const text = element.getAttribute("aria-label") || child?.textContent || "";
      const labeled = /^\s*(\S.*?)\s*[:：]\s*([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/i.exec(text);
      const name = element.getAttribute("data-label") || labeled?.[1];
      const value = element.getAttribute("data-value") ?? labeled?.[2];
      return { element, name, value: value == null || !value.trim() ? NaN : Number(value) };
    }).filter(({ name, value }) => name && Number.isFinite(value));
    if (labeledRects.length !== data.rows.length) return null;
    const marks = data.rows.map(([name, value]) => {
      const matches = labeledRects.filter((entry) => entry.name === String(name) && entry.value === value);
      return matches.length === 1 ? matches[0].element : null;
    });
    if (marks.includes(null) || new Set(marks).size !== marks.length) return null;
    const bars = marks.map((element) => ["y", "height"].map((name) => element.getAttribute(name)).map((value) => value === null ? NaN : Number(value)));
    if (!bars.every(([y, height]) => Number.isFinite(y) && Number.isFinite(height) && height >= 0)) return null;
    const bases = bars.map(([y, height], i) => data.rows[i][1] >= 0 ? y + height : y);
    if (bases.some((value) => Math.abs(value - bases[0]) > .2)) return null;
    const pixels = bars.map(([y, height], i) => data.rows[i][1] >= 0 ? y : y + height);
    const y = globalThis.notionHybridPlotly.scale([0, ...data.rows.map((row) => row[1])], [bases[0], ...pixels], "", bounds.height);
    if (!y) return null;
    const keyNodes = new Map(marks.map((node, i) => [node, "point-" + i]));
    const chart = {
      schemaVersion: "0.4.1", visualId: crypto.randomUUID(), type: "bar", name: "", xSuffix: "", ySuffix: "",
      source: { type: data.source.type, accuracy: "exact", verified: true },
      rows: data.rows, columns: data.columns, marks: [...keyNodes.values()], order: marks.map((_, i) => i),
      geometry: { rectBase: bases[0], y }, edits: [false, true],
      capabilities: { tooltip: true, dataEditing: true }
    };
    return { chart, keyNodes };
  }

  const editableInput = 'input[type="text"],input[type="number"],input:not([type]),input[type="radio"],textarea,select';
  function fieldValues(root, includeSliders = false) {
    const selector = editableInput + (includeSliders ? ', input[type="range"],[role="slider"]' : "");
    const fields = [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)];
    const rows = [];
    for (const field of fields) {
      if (!field.getClientRects().length || field.type === "radio" && !field.checked) continue;
      const name = [...(field.labels || [])].map(label => {
        const copy = label.cloneNode(true);
        copy.querySelectorAll("input,select,textarea").forEach(control => control.remove());
        return copy.textContent.trim();
      }).filter(Boolean).join(" ")
        || field.getAttribute("aria-label") || field.closest("fieldset")?.querySelector("legend")?.textContent.trim()
        || field.previousElementSibling?.matches("label") && field.previousElementSibling.textContent.trim()
        || field.name || "입력 " + (rows.length + 1);
      const value = field.matches("select")
        ? [...field.selectedOptions].map(option => option.textContent.trim()).join(", ")
        : field.type === "radio" ? name : field.matches('[role="slider"]') ? field.getAttribute("aria-valuenow") : field.value;
      rows.push([field.type === "radio" ? field.name || "선택 항목" : name, value]);
    }
    return rows.slice(0,100);
  }

  function formulaPlot(plot, color) {
    const { x,y,from,to,minY,maxY,number } = plot;
    const make=(tag, attrs, text)=>{
      const el=document.createElementNS(SVG,tag);
      for(const [key,val] of Object.entries(attrs))el.setAttribute(key,String(val));
      if(text!==undefined)el.textContent=text;
      return el;
    };
    const chart=make("svg",{viewBox:"0 0 500 260",width:"100%",role:"img","aria-label":"이차함수 그래프"});
    chart.style.display="block";
    const px=n=>x.origin+x.scale*n,py=n=>y.origin+y.scale*n;
    for(let i=0;i<=4;i++){
      const value=minY+(maxY-minY)*i/4;
      chart.append(make("line",{x1:43,x2:475,y1:py(value),y2:py(value),stroke:color,"stroke-opacity":.24}),
        make("text",{x:36,y:py(value)+4,fill:color,"text-anchor":"end","font-size":13},Number(value.toPrecision(5))));
      const sample=from+(to-from)*i/4;
      chart.append(make("text",{x:px(sample),y:239,fill:color,"text-anchor":"middle","font-size":13},Number(sample.toPrecision(5))));
    }
    chart.append(make("line",{x1:43,x2:475,y1:py(0),y2:py(0),stroke:color}),
      make("line",{x1:43,x2:43,y1:20,y2:218,stroke:color}));
    const line=Array.from({length:128},(_,i)=>{
      const sample=from+(to-from)*i/127;
      return (i?"L":"M")+px(sample)+" "+py(number*sample*sample);
    }).join(" ");
    chart.append(make("path",{d:line,stroke:"#6489e8",fill:"none","stroke-width":3,"data-nhc-key":"quadratic-curve"}));
    return chart;
  }

  function analyzeModel(roots) {
    const modelReader = globalThis.notionHybridVisualModel;
    const declared = roots.map(root=>modelReader.readModel(root)).find(result=>result.declared);
    return (declared?.model && declared) || roots.map(root=>modelReader.readQuadratic(root)).find(result=>result.model)
      || declared || roots.map(root=>modelReader.readVisibleModel(root)).find(result=>result.model) || {};
  }

  function reconstructedPlot({model,plot}, theme) {
    const card=document.createElement("section");
    card.style.cssText="display:grid;gap:10px;padding:14px;border-radius:12px;border:1px solid currentColor;font:14px system-ui;overflow:auto";
    const label=document.createElement("label");
    label.append(document.createTextNode(plot.label));
    const counter=document.createElement("output");
    counter.style.cssText="float:right;font-variant-numeric:tabular-nums";
    counter.dataset.nhcKey="quadratic-coefficient";
    const range=document.createElement("input");
    range.type="range";
    for(const [key,value] of Object.entries(model.limits.a)) range.setAttribute(key,String(value));
    range.setAttribute("value",String(plot.number));
    range.setAttribute("aria-label",plot.label);
    range.dataset.nhcVar="a";
    range.style.cssText="display:block;width:100%;margin:10px 0 0;accent-color:#6489e8";
    label.append(counter,range);
    const formula=document.createElement("div");
    formula.style.cssText="text-align:center;font:italic 1.25em serif";
    formula.dataset.nhcKey="quadratic-formula";
    const output=document.createElement("output");
    output.dataset.nhcKey="quadratic-value";
    for(const item of [counter,formula,output]){
      const binding=model.bindings.find(entry=>entry.key===item.dataset.nhcKey);
      const initial=item===output ? plot.result : plot.number;
      item.textContent=binding.prefix+initial.toFixed(binding.decimals)+binding.suffix;
    }
    const reset=document.createElement("button");
    reset.type="button";
    reset.textContent="초기화";
    reset.setAttribute("data-nhc-reset","");
    reset.style.cssText="justify-self:start;padding:4px 14px";
    card.append(label,formula,formulaPlot(plot,theme.foreground),output,reset);
    return card;
  }

  function freezeVisual(source, theme, assets = { images: new Map(), fontCss: "" }, staticOnly = false) {
    if (source.matches(UNSUPPORTED) || source.querySelector(UNSUPPORTED)) throw new Error("unsupported_media");
    if (source.getRootNode() !== source.ownerDocument || source.querySelectorAll("*").length > 750) throw new Error("clone_tree_limit");
    const bounds = source.getBoundingClientRect();
    const control = source.matches('input,label,[role="checkbox"],[role="slider"],[role="radio"]');
    if (bounds.width < (control ? 1 : 32) || bounds.height < (control ? 1 : 16) || bounds.width > 4000 || bounds.height > 5000) throw new Error("clone_geometry_limit");
    const view = source.ownerDocument.defaultView;
    const transform = view.getComputedStyle(source).transform;
    if (transform !== "none") {
      const matrix = new DOMMatrixReadOnly(transform);
      if (!matrix.is2D || matrix.a !== 1 || matrix.d !== 1 || matrix.b || matrix.c) throw new Error("root_transform");
    }
    const modelReader = globalThis.notionHybridVisualModel;
    const roots = [source, ...(assets.frames?.values() || [])];
    const analysis = staticOnly ? {} : assets.analysis || analyzeModel(roots);
    let model = analysis.model;
    const controls = staticOnly ? { states:new Map() } : globalThis.nhcControlExtractor.inspect(roots);
    const elementIds = new Map();
    const radioNames = new Map();
    const idPrefix = "nhc-control-" + crypto.randomUUID() + "-";
    for (const root of roots) {
      for (const element of root.querySelectorAll("input[id],progress[id],textarea[id],select[id]")) {
        if (!elementIds.has(element.id)) elementIds.set(element.id, idPrefix + (elementIds.size + 1));
      }
    }
    let hasControls = false;
    let limitedInteraction = staticOnly || Boolean(analysis.declared && !model || controls.unverified);
    const copiedKeys = new Set();
    const plotly = globalThis.notionHybridPlotly;
    const inspected = staticOnly ? [] : roots.map(plotly.existingPlotly);
    const plotLabels = new Map(inspected.flatMap(({ labels }) => [...labels]));
    const candidates = inspected.flatMap(({ candidates }) => candidates);
    const binding = staticOnly ? null : candidates.length === 1 ? plotly.bind(candidates[0], source) : candidates.length ? null : bindLabeledSvg(source);
    let linkedChart = binding?.chart || null;
    const cards = staticOnly ? null : globalThis.nhcCards?.inspect(source);
    const chartSlots = new Map();
    const chartLegends = new Map();
    const chartSpecs = [];
    const register = (root, packet) => {
      const model = globalThis.notionHybridDataSources.buildChartSpec(root, packet);
      if (!model) return;
      const {graphic,tags,...spec} = model;
      for(const [node,label] of tags||[])plotLabels.set(node,label);
      const slot = packet ? root : graphic;
      if (chartSlots.has(slot)) return;
      chartSlots.set(slot,spec.visualId);
      const wrapper=graphic.closest(".recharts-wrapper");
      const legend=wrapper?.querySelector(":scope > .recharts-legend-wrapper");
      if (legend && (source===wrapper || source.contains(wrapper))) chartLegends.set(legend,spec.visualId);
      chartSpecs.push(spec);
    };
    if (!staticOnly && !linkedChart) {
      for (const {plot,packet} of inspected.flatMap(item=>item.reconstructed)) register(plot,packet);
      for (const root of roots) {
        for (const {node,packet} of globalThis.notionHybridDataSources.publicCharts(root)) register(node,packet);
        const nested = [...root.querySelectorAll('[data-testid*="chart"],[data-d-component*="chart"],[data-chart],figure,[role=img]')]
          .filter(node=>!node.matches("svg,canvas")&&!node.closest(".js-plotly-plot")&&node.querySelector("svg,canvas"));
        if (!chartSpecs.length && !nested.length) register(root);
        for (const target of nested) register(target);
      }
    }
    const copiedSlots = new Set();
    const copiedChartKeys = new Set();
    let unsupported = false;
    const pseudoStyles = [];
    let pseudoId = 0;
    const declare = (sourceStyle, resultStyle) => {
      for (const prop of LAYOUT) {
        const value = sourceStyle.getPropertyValue(prop).replace(/url\(\s*["']?([^"' )]+)#([\w.:-]+)["']?\s*\)/g,
          (match, base, id) => base === source.ownerDocument.URL.split("#")[0] && source.ownerDocument.getElementById(id) && source.contains(source.ownerDocument.getElementById(id)) ? "url(#" + id + ")" : match);
        if (value && localUrlsOnly(value)) resultStyle.setProperty(prop, value);
      }
    };
    const copy = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches(OMIT) || chartAction(node)) return null;
      const nodeView = node.ownerDocument.defaultView;
      const sourceStyle = nodeView.getComputedStyle(node);
      if (model && analysis.range?.node===node) {
        const input=document.createElement("input");
        const {min,max,step,value}=analysis.range;
        input.type="range";
        input.setAttribute("min",min);input.setAttribute("max",max);input.setAttribute("step",step);
        input.setAttribute("value",String(value));input.setAttribute("data-nhc-var","a");
        input.setAttribute("aria-label",node.getAttribute("aria-label")||"함수 계수 a");
        input.style.width="100%";
        return input;
      }
      if ((sourceStyle.display === "none" || sourceStyle.visibility === "hidden") && !node.closest("defs,symbol,clipPath,mask,marker") && !["title", "desc"].includes(node.localName)) return null;
      if (sourceStyle.position==="fixed" && !node.textContent.trim() && !node.children.length && node.getBoundingClientRect().width<=2 && node.getBoundingClientRect().height<=2) return null;
      const svg = node.namespaceURI === SVG;
      const name = node.localName;
      if (name === "iframe") {
        const embedded = assets.frames?.get(node);
        const content = embedded && copy(embedded);
        if (!content) {
          unsupported = true;
          return null;
        }
        const frame = document.createElement("div");
        declare(sourceStyle, frame.style);
        frame.style.overflow = "hidden";
        frame.append(content);
        return frame;
      }
      if (node.shadowRoot || (svg ? !SVG_TAGS.has(name) : !INACTIVE_TAGS.has(name) && name !== "a")
        || /^(fixed|sticky)$/.test(sourceStyle.position)) {
        unsupported = true;
        return null;
      }
      const computedBackground = sourceStyle.backgroundImage;
      if (!localUrlsOnly(computedBackground)) {
        unsupported = true;
        return null;
      }
      const tag = name === "a" ? (svg ? "g" : "span") : name === "canvas" ? "img" : ["form", "body"].includes(name) ? "div" : name;
      const result = svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
      if (!svg) {
        let pseudoSelector;
        for (const pseudo of ["::before", "::after"]) {
          const ps = nodeView.getComputedStyle(node, pseudo);
          if (ps.content === "none" || ps.content === "normal" || ps.display === "none") continue;
          // Preserve plain CSS-generated labels and shapes, including flowchart arrows.
          // Generated images and counters require assets or context that this clone does not have.
          if (!/^"(?:[^"\\]|\\.)*"$/s.test(ps.content) || !localUrlsOnly(ps.backgroundImage)) { unsupported = true; continue; }
          if (!pseudoSelector) {
            pseudoSelector = "nhc-pseudo-" + (++pseudoId);
            result.setAttribute("data-nhc-pseudo", pseudoSelector);
          }
          const proxy = document.createElement("span");
          declare(ps, proxy.style);
          proxy.style.setProperty("content", ps.content);
          pseudoStyles.push('[data-nhc-pseudo="' + pseudoSelector + '"]' + pseudo + "{" + proxy.style.cssText + "}");
        }
      }
      if (tag === "img") {
        const data = assets.images.get(node);
        if (!data || !/^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,/i.test(data)) {
          unsupported = true;
          return null;
        }
        result.setAttribute("src", data);
        result.setAttribute("alt", node.getAttribute("alt") || "");
      }
      if (svg) {
        for (const attr of node.attributes) {
          if (!SVG_ATTRS.has(attr.name) || !localUrlsOnly(attr.value)) continue;
          if (attr.localName === "href") {
            if (name === "a") continue;
            if (!/^#[\w.:-]+$/.test(attr.value) || !Array.from(source.querySelectorAll("[id]")).some((el) => el.id === attr.value.slice(1))) {
              unsupported = true;
              continue;
            }
          }
          result.setAttribute(attr.name === "xlink:href" ? "href" : attr.name, attr.value);
        }
      }
      const title = staticOnly ? node.getAttribute("title") : modelReader.tooltipFor(node) || plotLabels.get(node);
      if (title && !svg) result.setAttribute("title", title);
      if (linkedChart && linkedChart.type !== "pie" && source.querySelectorAll(".legend .traces").length === 1 && node.matches(".legend .traces")) result.setAttribute("data-nhc-legend","");
      if (chartSlots.has(node)) {
        const id=chartSlots.get(node);
        result.setAttribute("data-nhc-chart-slot",id);
        copiedSlots.add(id);
      }
      if (chartLegends.has(node)) result.setAttribute("data-nhc-source-legend",chartLegends.get(node));
      const card = cards?.nodeKeys.get(node);
      if (card) for (const [key,value] of Object.entries(card)) result.setAttribute("data-nhc-card-"+key,value);
      const chartKey = binding?.keyNodes.get(node);
      if (chartKey) {
        copiedChartKeys.add(chartKey);
        result.setAttribute("data-nhc-chart-node", chartKey);
      }
      const key = node.getAttribute("data-visual-key") || analysis.targets?.get(node);
      if (model && key) {
        copiedKeys.add(key);
        result.setAttribute("data-nhc-key", key);
      }
      const variable = node.getAttribute("data-visual-var") || analysis.controls?.get(node);
      const editableCell = variable && ["td", "th", "span"].includes(name);
      const bound = variable != null && model && Object.hasOwn(model.values, variable);
      const reset = model && name === "button" && (node.getAttribute("data-visual-action") === "reset" || node === analysis.reset);
      if (name === "input") {
        const type = ["range", "number", "checkbox", "radio", "text", "color"].includes(node.type) ? node.type : "text";
        result.setAttribute("type", type);
        if (!["password", "file", "hidden"].includes(node.type)) result.setAttribute("value", node.value);
        for (const attr of ["min", "max", "step", "placeholder"]) {
          if (node.hasAttribute(attr)) result.setAttribute(attr, node.getAttribute(attr));
        }
        if (node.checked) result.setAttribute("checked", "");
        if (type === "radio" && node.name) {
          const group = node.form || node.ownerDocument;
          if (!radioNames.has(group)) radioNames.set(group, new Map());
          const names = radioNames.get(group);
          if (!names.has(node.name)) names.set(node.name, idPrefix + "radio-" + radioNames.size + "-" + names.size);
          result.name = names.get(node.name);
        }
        if (node.readOnly) result.setAttribute("readonly", "");
        if (!node.matches(editableInput) || staticOnly || node.disabled) result.setAttribute("disabled", "");
        if (bound && ["range", "number"].includes(type) && !node.disabled) result.setAttribute("data-nhc-var", variable);
        else if (!node.matches(editableInput)) limitedInteraction = true;
      } else if (name === "button") {
        result.setAttribute("type", "button");
        result.setAttribute("disabled", "");
        if (reset && !node.disabled) result.setAttribute("data-nhc-reset", "");
        else limitedInteraction = true;
      } else if (name === "textarea" || name === "select") {
        if (staticOnly || node.disabled) result.setAttribute("disabled", "");
        if (name === "textarea" && node.readOnly) result.setAttribute("readonly", "");
        if (name === "select" && node.multiple) result.setAttribute("multiple", "");
      } else if (name === "option" && node.disabled) {
        result.setAttribute("disabled", "");
        if (node.selected) result.setAttribute("selected", "");
      } else if (name === "option" && node.selected) {
        result.setAttribute("selected", "");
      } else if (name === "details" && node.open) {
        result.setAttribute("open", "");
      } else if (editableCell || node.isContentEditable) {
        if (editableCell && bound) result.setAttribute("data-nhc-var", variable);
        else limitedInteraction = true;
      }
      for (const attr of ["aria-label", "aria-description"]) {
        if (node.hasAttribute(attr)) result.setAttribute(attr, node.getAttribute(attr));
      }
      declare(sourceStyle, result.style);
      if (node === source) result.style.removeProperty("transform");
      if (node.getAttribute("role") === "radio") {
        result.setAttribute("role", "radio");
        result.setAttribute("aria-checked", node.getAttribute("aria-checked") === "true" ? "true" : "false");
        limitedInteraction = true;
      }
      if (name === "label" && elementIds.has(node.htmlFor)) result.setAttribute("for", elementIds.get(node.htmlFor));
      if (elementIds.has(node.id) && ["input", "progress", "textarea", "select"].includes(name)) result.id = elementIds.get(node.id);
      if (node.getAttribute("role") === "slider") {
        for (const attr of ["role", "aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext", "aria-orientation"]) {
          if (node.hasAttribute(attr)) result.setAttribute(attr, node.getAttribute(attr));
        }
        limitedInteraction = true;
      }
      if (!staticOnly && name === "input" && node.type === "range") {
        const profile = "slider-" + (++pseudoId);
        const rules = globalThis.nhcControlExtractor.styleRules(node, (selector, style) => {
          const match = /^(.*?)\s*(::-(?:webkit-slider-(?:runnable-track|thumb)))(?![\w-])$/.exec(selector);
          if (!match || !node.matches(match[1] || "*")) return null;
          const computed = document.createElement("span").style;
          declare(style, computed);
          for (const prop of ["-webkit-appearance", "background", "border", "border-radius", "cursor", "margin", "padding", "box-shadow"]) {
            const value = style.getPropertyValue(prop);
            if (value && !/var\(|url\(/.test(value)) computed.setProperty(prop, value);
          }
          return '[data-nhc-slider="' + profile + '"]' + match[2] + "{" + computed.cssText + "}";
        });
        if (rules.length) {
          result.setAttribute("data-nhc-slider", profile);
          pseudoStyles.push(...rules);
        } else if (sourceStyle.appearance === "none") result.style.appearance = "auto";
        if (!node.disabled && !bound) result.removeAttribute("disabled");
        hasControls = true;
      }
      if (controls.states.has(node)) {
        const state = controls.states.get(node);
        if (name !== "input") {
          result.setAttribute("role", "checkbox");
          result.setAttribute("aria-checked", state);
          const profile = "check-" + (++pseudoId);
          const rules = globalThis.nhcControlExtractor.styleRules(node, (selector, style) => {
            const match = /^(.*?)(\[aria-checked=(?:"(?:true|false|mixed)"|'(?:true|false|mixed)'|true|false|mixed)\])(::(?:before|after))?$/.exec(selector);
            if (!match || !node.matches(match[1] || "*")) return null;
            const properties = document.createElement("span").style;
            declare(style, properties);
            const content = style.getPropertyValue("content");
            if (/^"[^"]*"$/.test(content)) properties.setProperty("content", content);
            return '[data-nhc-custom="' + profile + '"]' + match[2] + (match[3] || "") + "{" + properties.cssText + "}";
          });
          if (rules.length && node.getAttribute("aria-disabled") !== "true" && !node.disabled) {
            result.setAttribute("data-nhc-custom", profile);
            result.setAttribute("data-nhc-check", state);
            if (result.localName !== "button") result.tabIndex = 0;
            result.removeAttribute("disabled");
            pseudoStyles.push(...rules);
            hasControls = true;
          } else limitedInteraction = true;
        } else {
          result.setAttribute("data-nhc-check", state);
          if (state === "mixed") result.setAttribute("aria-checked", "mixed");
          if (!node.disabled) result.removeAttribute("disabled");
          hasControls = true;
        }
      }
      if (name === "progress" && node.hasAttribute("value")) {
        result.setAttribute("value", String(node.value));
        result.setAttribute("max", String(node.max));
      }
      if (node === controls.progress) result.setAttribute("data-nhc-check-progress", "");
      if (node === controls.countLabel) result.setAttribute("data-nhc-check-count", "");
      if (node === controls.percentLabel) result.setAttribute("data-nhc-check-percent", String(controls.decimals));
      if (node === controls.reset) {
        result.setAttribute("type", "button");
        result.setAttribute("data-nhc-check-reset", "");
        result.removeAttribute("disabled");
      }
      if (name === "textarea") result.textContent = node.value;
      else for (const child of node.childNodes) {
        const item = copy(child);
        if (item) result.append(item);
      }
      if (svg && title && !Array.from(result.children).some((element) => element.localName === "title")) {
        const label = document.createElementNS(SVG, "title");
        label.textContent = title;
        result.prepend(label);
        result.style.pointerEvents = "visiblePainted";
      }
      return result;
    };
    const node = model && analysis.plot ? reconstructedPlot(analysis,theme) : copy(source);
    if (model && analysis.plot) {
      for(const element of node.querySelectorAll("[data-nhc-key]"))copiedKeys.add(element.dataset.nhcKey);
      limitedInteraction=false;
    }
    if (!node || unsupported) throw new Error("unsupported_style_or_element");
    if (controls.progress && node.querySelectorAll("[data-nhc-check]").length !== controls.states.size) {
      node.querySelectorAll("[data-nhc-check-progress],[data-nhc-check-reset]").forEach((element) => {
        element.removeAttribute("data-nhc-check-progress");
        if (element.hasAttribute("data-nhc-check-reset")) {
          element.removeAttribute("data-nhc-check-reset");
          element.setAttribute("disabled", "");
        }
      });
      limitedInteraction = true;
    }
    if (model && (!node.matches("[data-nhc-var]") && !node.querySelector("[data-nhc-var]")
      || model.bindings.some(({ key }) => !copiedKeys.has(key)))) {
      for (const element of [node, ...node.querySelectorAll("[data-nhc-var],[data-nhc-reset]")]) {
        element.removeAttribute("data-nhc-var");
        element.removeAttribute("data-nhc-reset");
      }
      model = null;
      limitedInteraction = true;
    }
    if (binding && copiedChartKeys.size !== binding.keyNodes.size) linkedChart = null;
    const possibleRuntime = "canvas,[data-interactive],.recharts-wrapper,.plotly,.vega-embed";
    if (!model && (source.matches(possibleRuntime) || source.querySelector(possibleRuntime))) limitedInteraction = true;
    // The embed owns its own coordinate space; freeze the measured outer size.
    node.style.setProperty("margin", "0");
    node.style.setProperty("position", "relative");
    node.style.setProperty("inset", "auto");
    node.style.setProperty("width", bounds.width + "px");
    node.style.setProperty("height", bounds.height + "px");
    node.style.setProperty("box-sizing", "border-box");
    if (svgRoot(node)) {
      node.setAttribute("width", String(bounds.width));
      node.setAttribute("height", String(bounds.height));
    }
    const outer = document.createElementNS(SVG, "svg");
    outer.setAttribute("class", "nhc-frozen-visual");
    outer.setAttribute("viewBox", "0 0 " + bounds.width + " " + bounds.height);
    outer.setAttribute("width", String(bounds.width));
    outer.setAttribute("height", String(bounds.height));
    if (assets.fontCss || pseudoStyles.length) {
      const css = document.createElementNS(SVG, "style");
      css.textContent = assets.fontCss + pseudoStyles.join("\n");
      outer.append(css);
    }
    const area = document.createElementNS(SVG, "foreignObject");
    area.setAttribute("width", "100%");
    area.setAttribute("height", "100%");
    const surface = document.createElement("div");
    surface.style.cssText = "width:100%;height:100%;overflow:hidden";
    surface.style.backgroundColor = "var(--nhc-ambient, " + theme.background + ")";
    surface.append(node);
    area.append(surface);
    outer.append(area);
    const hasInk = Boolean(source.textContent.trim() || source.querySelector("img,svg path,svg rect,svg circle,svg line")
      || pseudoStyles.length);
    const seriesCharts = chartSpecs.filter(spec=>copiedSlots.has(spec.visualId));
    const card = cards?.spec;
    let htmlMarkup, modelMarkup;
    if (card || seriesCharts.length || model?.limits) {
      const live = node.cloneNode(true);
      live.style.width = "100%";
      live.style.maxWidth = bounds.width+"px";
      live.style.height = "auto";
      live.style.maxHeight = "none";
      if (card) {
        live.classList.add("nhc-card-group");
        if(card.type==="card" && card.columns>1){
          const structure=getComputedStyle(source);
          const columns=card.columns;
          const tracks=card.layout==="grid" ? structure.gridTemplateColumns.split(/\s+/).map(track=>
            /^\d+(?:\.\d+)?px$/.test(track) ? parseFloat(track) : NaN) : [];
          live.style.display="grid";
          live.style.rowGap=structure.rowGap;
          live.style.columnGap=structure.columnGap;
          if(tracks.length===columns && tracks.every(width=>width>0) && Math.max(...tracks)-Math.min(...tracks)>2){
            const total=tracks.reduce((sum,width)=>sum+width,0);
            live.style.gridTemplateColumns=tracks.map(width=>"minmax(0,"+(width/total).toFixed(4)+"fr)").join(" ");
          }else{
            const gap=(columns-1)*(parseFloat(structure.columnGap)||0);
            live.style.gridTemplateColumns="repeat(auto-fit,minmax(min(100%,max(144px,calc((100% - "
              +gap+"px) / "+columns+"))),1fr))";
          }
          for(const row of live.querySelectorAll("[data-nhc-card-row]")){
            row.style.minWidth="0";
            row.style.width="auto";
            row.style.maxWidth="100%";
            row.style.height="auto";
            row.style.overflowWrap="anywhere";
          }
        }
      }
      const styles = (assets.fontCss + pseudoStyles.join("\n")).replaceAll("<","\\3c ");
      htmlMarkup = (styles ? "<style>"+styles+"</style>" : "") + live.outerHTML;
      if (model?.limits) {
        const token = "nhc-value-"+crypto.randomUUID();
        const replacements = [];
        for (const element of live.querySelectorAll("[data-nhc-key],[data-nhc-var]")) {
          const binding = model.bindings.find(entry=>entry.key===element.dataset.nhcKey);
          if (!binding && !element.dataset.nhcVar) continue;
          const original=element.outerHTML;
          const template=element.cloneNode(true);
          const name=element.dataset.nhcVar;
          if (name && element.localName==="input") template.setAttribute("value",token);
          else if (binding?.kind==="text") template.textContent=token;
          else if (binding?.kind==="path" || binding?.kind==="polyline") template.setAttribute(binding.kind==="path"?"d":"points",token);
          else continue;
          replacements.push({ original, template:template.outerHTML, name, key:binding?.key });
        }
        modelMarkup={token,replacements};
      }
    }
    return { markup: new XMLSerializer().serializeToString(outer), htmlMarkup, modelMarkup, width: bounds.width, height: bounds.height, hasInk,
      model, chart: linkedChart, card, seriesCharts, controls: hasControls, limitedInteraction };
  }

  function normalizedFamily(value) {
    return value.trim().replace(/^["']|["']$/g, "").toLowerCase();
  }

  function relevantGlyphs(range, glyphs) {
    if (!range) return true;
    for (const token of range.split(",")) {
      const match = /^U\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i.exec(token.trim());
      if (!match) continue;
      const start = parseInt(match[1].replace(/\?/g, "0"), 16);
      const end = parseInt(match[2] || match[1].replace(/\?/g, "f"), 16);
      if (glyphs.some((code) => code >= start && code <= end)) return true;
    }
    return false;
  }

  const fontsByUrl = new Map();
  function loadFont(url, format) {
    if (!fontsByUrl.has(url)) {
      const download = (async () => {
        const response = await fetch(url, { credentials: "same-origin", signal: AbortSignal.timeout(2500) });
        if (!response.ok) throw new Error("Cannot access widget font.");
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length > 256000 || String.fromCharCode(...bytes.slice(0, 4)) !== (format === "woff2" ? "wOF2" : "wOFF")) {
          throw new Error("Unsupported widget font.");
        }
        let binary = "";
        for (let start = 0; start < bytes.length; start += 8192) binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
        return "data:font/" + format + ";base64," + btoa(binary);
      })();
      fontsByUrl.set(url, download);
    }
    return fontsByUrl.get(url);
  }

  async function widgetFonts(root) {
    const doc = root.ownerDocument;
    const loaded = new Set(Array.from(doc.fonts || [])
      .filter((face) => face.status === "loaded").map((face) => normalizedFamily(face.family)));
    if (!loaded.size) return "";
    const wanted = new Set([root, ...root.querySelectorAll("*")].map((node) =>
      normalizedFamily(doc.defaultView.getComputedStyle(node).fontFamily.split(",")[0])
    ).filter((family) => loaded.has(family)));
    if (!wanted.size) return "";
    const glyphs = Array.from(new Set(Array.from(root.textContent || "", (text) => text.codePointAt(0))));
    const fontRules = [];
    for (const sheet of doc.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules) {
        const style = rule.style;
        if (rule.type !== CSSRule.FONT_FACE_RULE || !wanted.has(normalizedFamily(style.getPropertyValue("font-family")))
          || !relevantGlyphs(style.getPropertyValue("unicode-range"), glyphs)) continue;
        fontRules.push({ style, base: sheet.href || doc.baseURI });
      }
    }
    const found = new Set(fontRules.map(({ style }) => normalizedFamily(style.getPropertyValue("font-family"))));
    if (fontRules.length > 9 || Array.from(wanted).some((family) => !found.has(family))) return null;
    try {
      return (await Promise.all(fontRules.map(async ({ style, base }) => {
        const src = style.getPropertyValue("src");
        const candidate = Array.from(src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi))
          .map((match) => new URL(match[1], base))
          .find((url) => /^https?:$/.test(url.protocol) && /\.(woff2|woff)$/i.test(url.pathname));
        if (!candidate) throw new Error("Unresolved widget font.");
        const format = candidate.pathname.toLowerCase().endsWith(".woff2") ? "woff2" : "woff";
        const data = await loadFont(candidate.href, format);
        const declarations = ["font-family", "font-weight", "font-style", "font-stretch", "unicode-range"]
          .map((prop) => prop + ":" + (style.getPropertyValue(prop) || "normal")).filter((prop) => !prop.endsWith("range:normal"));
        return "@font-face{" + declarations.join(";") + ';src:url("' + data + '") format("' + format + '")}';
      }))).join("\n");
    } catch {
      return null;
    }
  }

  async function readVisualAssets(source, imageReader) {
    const offered = source.querySelector('a[download][href^="blob:"]');
    if (offered && !globalThis.notionHybridChartFiles?.has(source)) {
      try {
        const response = await fetch(offered.href, { signal: AbortSignal.timeout(1200), credentials: "omit" });
        const blob = await response.blob();
        const dataset = await globalThis.notionHybridDataSources.fromFile(new File([blob], offered.download));
        if (dataset) globalThis.notionHybridChartFiles.set(source, dataset);
      } catch {}
    }
    const frameElements = [...(source.matches("iframe") ? [source] : []), ...source.querySelectorAll("iframe")];
    if (frameElements.length > 1) throw new Error("multiple_frames");
    const frames = new Map();
    for (const frame of frameElements) {
      const body = frame.contentDocument?.body;
      if (!body || !body.childElementCount || body.querySelector(UNSUPPORTED + ", iframe")) throw new Error("inaccessible_frame");
      frames.set(frame, body);
    }
    const roots = [source, ...frames.values()];
    if (roots.some((root) => root.matches(UNSUPPORTED) || root.querySelector(UNSUPPORTED))
      || roots.reduce((size, root) => size + root.querySelectorAll("*").length, 0) > 750) throw new Error("unsupported_media_or_tree_limit");
    const images = roots.flatMap((root) => [...(root.matches("img,canvas") ? [root] : []), ...root.querySelectorAll("img,canvas")]);
    let analysis;
    if (images.some(node => node.matches('canvas,img[src^="data:image/"],img[src^="blob:"]'))) {
      try { analysis = analyzeModel(roots); } catch { /* Preserve the bitmap so static HTML can still be prepared. */ }
    }
    const items = [];
    let bytes = 0;
    for (const image of images) {
      if (analysis?.plot) break;
      const data = (await imageReader(image)).dataUrl;
      bytes += data.length;
      if (bytes > 2_800_000) throw new Error("clone_asset_limit");
      items.push([image, data]);
    }
    const fonts = analysis?.plot ? [] : await Promise.all(roots.map(widgetFonts));
    const fontCss = fonts.includes(null) ? null : fonts.join("\n");
    if (items.reduce((size, [, data]) => size + data.length, fontCss?.length || 0) > 2_800_000) throw new Error("clone_asset_limit");
    return { frames, analysis, images: new Map(items), fontCss: fontCss || "", externalFontMissing: fontCss === null };

  }

  function svgRoot(node) {
    return node.namespaceURI === SVG && node.localName === "svg";
  }

  function standalone(body, theme, extraCss = "", runtime) {
    const palette = document.createElement("div").style;
    palette.backgroundColor = theme.background;
    palette.color = theme.foreground;
    palette.colorScheme = theme.dark ? "dark" : "light";
    return '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<meta http-equiv="Content-Security-Policy" content="' + CSP + (runtime ? '; script-src ' + runtime.csp : '') + '"><style>'
      + "html{" + palette.cssText + "}body{margin:12px;font:15px/1.5 system-ui;overflow-wrap:anywhere}"
      + "img{height:auto;max-width:100%}.nhc-frozen-visual{display:block;max-width:100%;height:auto}"
      + ".nhc-display-equation{display:block;text-align:center;max-width:100%;overflow:auto;margin:1em 0;padding:3px 0}"
      + "pre{max-width:100%;overflow:auto}pre[data-nhc-code-language]{white-space:pre!important;font-family:ui-monospace,Consolas,monospace!important}table{max-width:100%}"
      + extraCss + "</style><body>" + body + (runtime?.html || "") + "</body></html>";
  }

  function previewDocument(html, theme, visuals, runtime) {
    const preview = new DOMParser().parseFromString(html, "text/html");
    const formulas = Array.from(preview.querySelectorAll("[data-notion-equation]"));
    let rendered = 0;
    for (const node of formulas) {
      if (!globalThis.katex) break;
      try {
        const display = node.dataset.notionEquationMode === "display";
        node.innerHTML = globalThis.katex.renderToString(node.dataset.notionEquation, {
          displayMode: display, throwOnError: true, trust: false, strict: "ignore", maxExpand: 250, maxSize: 20
        });
        if (display) node.classList.add("nhc-display-equation");
        rendered++;
      } catch {
        // Keep the original expression visible if this command is unsupported.
      }
    }
    for (const node of preview.querySelectorAll("[data-notion-visual]")) {
      const markup = visuals.get(node.dataset.notionVisual);
      if (markup) node.innerHTML = markup.markup;
    }
    preview.querySelectorAll("a[href]").forEach((link) => link.removeAttribute("href"));
    const css = rendered ? globalThis.notionHybridKatexCss || "" : "";
    return { html: standalone(preview.body.innerHTML, theme, css, runtime), rendered, expressions: formulas.map((node) => node.dataset.notionEquation) };
  }

  globalThis.notionHybridPreview = { captureTheme, freezeVisual, readVisualAssets, previewDocument, chartVector, fieldValues };
})();
