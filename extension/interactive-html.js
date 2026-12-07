(() => {
  // This function is the only executable code placed in an uploaded HTML file.
  // The model is read as JSON and evaluated as numeric operations.
  function runVisual(calculate, scope) {
    "use strict";
    scope ||= document;
    const root = scope.querySelector("main.nhc-visual");
    const modelNode = scope.querySelector("script#nhc-visual-model");
    if (!root || !modelNode) return;
    const model = JSON.parse(modelNode.textContent);
    const originals = Object.freeze({ ...model.values });
    let values = originals;
    const controls = Array.from(root.querySelectorAll("[data-nhc-var]"));
    const byKey = new Map(Array.from(root.querySelectorAll("[data-nhc-key]"), (node) => [node.dataset.nhcKey, node]));
    const status = scope.querySelector("#nhc-visual-feedback");
    function number(value) {
      if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error("invalid result");
      return value;
    }

    function formatted(binding, result) {
      return binding.prefix + (binding.decimals === null ? String(result) : result.toFixed(binding.decimals)) + binding.suffix;
    }

    const changes = model.bindings.map((binding) => {
      const node = byKey.get(binding.key);
      const { kind, name } = binding;
      if (kind === "text" || kind === "formula") return { get: () => node.textContent, set: (value) => { node.textContent = value; } };
      if (kind === "style") return { get: () => node.style.getPropertyValue(name), set: (value) => node.style.setProperty(name, value) };
      let element = node;
      let attribute = kind === "path" ? "d" : kind === "polyline" ? "points" : name;
      if (kind === "tooltip") {
        attribute = "title";
        if (node.namespaceURI === "http://www.w3.org/2000/svg") {
          element = Array.from(node.children).find((child) => child.localName === "title");
          if (!element) {
            element = document.createElementNS(node.namespaceURI, "title");
            node.prepend(element);
          }
          return { get: () => element.textContent, set: (value) => { element.textContent = value; } };
        }
      }
      const hadStyle = kind === "attribute" && Boolean(node.style.getPropertyValue(attribute));
      return {
        get: () => [element.getAttribute(attribute), hadStyle ? node.style.getPropertyValue(attribute) : ""],
        set: ([value, css]) => {
          if (value === null) element.removeAttribute(attribute);
          else element.setAttribute(attribute, value);
          if (hadStyle) node.style.setProperty(attribute, css);
        }
      };
    });
    const snapshots = changes.map((change) => change.get());

    function output(binding, state) {
      if (binding.kind === "formula") return binding.text.replace(/[a-zρ]+/gi,name=>Object.hasOwn(binding.variables,name) ? String(state[binding.variables[name]]) : name);
      if (binding.kind === "path" || binding.kind === "polyline") {
        const commands = [];
        for (let i = 0; i < binding.samples; i++) {
          const sample = binding.from + (binding.to - binding.from) * i / (binding.samples - 1);
          const x = number(calculate(binding.x, state, sample));
          const y = number(calculate(binding.y, state, sample));
          commands.push(binding.kind==="polyline" ? x+","+y : (i ? "L" : "M") + x + " " + y);
        }
        return [commands.join(" "), ""];
      }
      const result = number(calculate(binding.value, state));
      if (binding.kind === "text") return formatted(binding, result);
      if (binding.kind === "tooltip") return byKey.get(binding.key).namespaceURI === "http://www.w3.org/2000/svg"
        ? formatted(binding, result) : [formatted(binding, result), ""];
      if (binding.kind === "style") return result + binding.unit;
      return [String(result), result + (binding.name === "opacity" ? "" : "px")];
    }

    function report(message) {
      status.hidden = !message;
      status.textContent = message;
    }

    function updateControls(but) {
      for (const control of controls) {
        if (control === but) continue;
        const value = String(values[control.dataset.nhcVar]);
        if (control.localName === "input") control.value = value;
        else control.textContent = value;
      }
    }

    function commit(control) {
      const text = control.localName === "input" ? control.value : control.textContent.trim();
      const value = Number(text);
      if (!text || !Number.isFinite(value) || (control.localName === "input" && !control.validity.valid)) {
        report("입력 범위 안의 숫자를 입력하세요.");
        return false;
      }
      const next = { ...values, [control.dataset.nhcVar]: value };
      try {
        const nextOutput = model.bindings.map((binding) => output(binding, next));
        changes.forEach((change, index) => change.set(nextOutput[index]));
        values = next;
        updateControls(control);
        report("");
        return true;
      } catch {
        report("이 값에서는 결과를 계산할 수 없습니다.");
        return false;
      }
    }

    root.dataset.nhcRuntimeReady = "true";
    scope.querySelector("#nhc-runtime-pending")?.remove();
    if (model.currentValues) {
      const next = { ...originals, ...model.currentValues };
      const computed = model.bindings.map(binding=>output(binding,next));
      changes.forEach((change,i)=>change.set(computed[i]));
      values=next;
      updateControls();
    }
    for (const control of controls) {
      if (control.localName === "input") {
        control.disabled = false;
        control.addEventListener("input", () => {
          if (!commit(control) && control.type === "range") updateControls();
        });
        control.addEventListener("change", () => { if (!commit(control)) updateControls(); });
        control.addEventListener("blur", () => updateControls());
      } else {
        control.contentEditable = "plaintext-only";
        control.addEventListener("keydown", (event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          control.blur();
        });
        control.addEventListener("blur", () => { if (!commit(control)) updateControls(); });
      }
    }
    for (const button of root.querySelectorAll("[data-nhc-reset]")) {
      button.disabled = false;
      button.addEventListener("click", () => {
        values = originals;
        changes.forEach((change, index) => change.set(model.currentValues ? output(model.bindings[index], originals) : snapshots[index]));
        updateControls();
        report("");
      });
    }
    return model.limits ? () => ({edited:{values}}) : null;
  }

  function makeEvaluator() {
    const operations = {
      add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b,
      pow: Math.pow, min: Math.min, max: Math.max, sin: Math.sin, cos: Math.cos, tan:Math.tan, ln:Math.log, log:Math.log10, exp:Math.exp, abs: Math.abs, sqrt: Math.sqrt
    };

    function calculate(expression, state, sample) {
      if (typeof expression === "number") return expression;
      if (typeof expression === "string") return expression === "sample" ? sample : state[expression];
      return operations[expression[0]](...expression.slice(1).map((term) => calculate(term, state, sample)));
    }

    return calculate;
  }

  function withSavedModel(markup, model, layout) {
    if (!layout || !model?.currentValues) return markup;
    const calculate = makeEvaluator();
    const values = {...model.values,...model.currentValues};
    for (const {original,template,name,key} of layout.replacements) {
      const binding=model.bindings.find(item=>item.key===key);
      let value;
      if (name) value=values[name];
      else if (binding?.kind==="text"){
        const n=calculate(binding.value,values);
        value=binding.prefix+(binding.decimals===null ? String(n) : n.toFixed(binding.decimals))+binding.suffix;
      } else if (binding?.kind==="path" || binding?.kind==="polyline") {
        const line=[];
        for(let i=0;i<binding.samples;i++){
          const x=binding.from+(binding.to-binding.from)*i/(binding.samples-1);
          const xy=[calculate(binding.x,values,x),calculate(binding.y,values,x)];
          if (!xy.every(Number.isFinite)) throw new Error("저장할 그래프를 계산할 수 없습니다.");
          line.push(binding.kind==="polyline" ? xy.join(",") : (i?"L":"M")+xy.join(" "));
        }
        value=line.join(" ");
      } else continue;
      const escaped = String(value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
      markup=markup.replace(original,()=>template.replace(layout.token,()=>escaped));
    }
    return markup;
  }

  const TEXT_ENCODER = new TextEncoder();
  const SCRIPT = ("(" + runVisual.toString() + ")((" + makeEvaluator.toString() + ")());").replace(/\r\n?/g, "\n");
  let scriptHash;
  let chartHash;
  const color = (value, fallback) => /^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\))$/i.test(value || "") ? value : fallback;

  async function buildInteractiveHtml(visual, destinationDark, { compactCharts = false } = {}) {
    const { markup, htmlMarkup, theme, model, chart, controls, card, seriesCharts } = visual;
    const scheme = theme?.dark ? "dark" : "light";
    const background = color(theme?.background, theme?.dark ? "#171717" : "#fff");
    const ambient = typeof destinationDark === "boolean" && destinationDark === Boolean(theme?.dark) ? "transparent" : background;
    const foreground = color(theme?.foreground, theme?.dark ? "#f1f1f1" : "#171717");
    let csp = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
    let runtime = "";
    const hashes = [];
    if (model) {
      scriptHash ??= crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(SCRIPT))
        .then((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))));
      hashes.push("'sha256-" + await scriptHash + "'");
      const json = JSON.stringify(model).replace(/</g, "\\u003c");
      runtime = '<p id="nhc-visual-feedback" role="status" hidden></p>'
        + '<script id="nhc-visual-model" type="application/json">' + json + "</script><script>" + SCRIPT + "</script>";
    }
    if (chart) {
      const script = globalThis.notionHybridChartRuntime.replace(/\r\n?/g, "\n");
      chartHash ??= crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(script))
        .then((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))));
      hashes.push("'sha256-" + await chartHash + "'");
      const data = JSON.stringify(chart).replace(/</g, "\\u003c");
      const editable = chart.capabilities.dataEditing;
      runtime += '<details class="nhc-data-details"' + (compactCharts ? " hidden" : "") + '><summary>' + (editable ? "데이터 편집" : "원본 데이터")
        + '</summary><table><thead></thead><tbody></tbody></table><button type="button"'
        + (editable ? "" : " hidden") + '>원본 값으로 되돌리기</button><p role="status"></p></details>'
        + '<script id="nhc-data-chart" type="application/json">' + data + "</script><script>" + script + "</script>";
    }
    if (controls) {
      const script = await globalThis.nhcControlScript();
      hashes.push(script.csp);
      runtime += script.html;
    }
    const append = async (id, data, runtimeCode) => {
      const script = runtimeCode.replace(/\r\n?/g,"\n");
      const hash = await crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(script));
      hashes.push("'sha256-"+btoa(String.fromCharCode(...new Uint8Array(hash)))+"'");
      if (id) runtime += '<script id="'+id+'" type="application/json">'+JSON.stringify(data).replace(/</g,"\\u003c")+"</script>";
      runtime += "<script>"+script+"</script>";
    };
    const interactiveWidget=visual.widget && globalThis.nhcWidgets.isInteractive(visual.widget.kind);
    if (interactiveWidget) await append("nhc-widget-model",visual.widget,globalThis.nhcWidgets.runtime);
    if (card) await append("nhc-card-model",card,globalThis.notionHybridCardRuntime);
    if (seriesCharts?.length) await append("nhc-series-charts",seriesCharts,globalThis.notionHybridSeriesRuntime);
    if (chart || seriesCharts?.length) await append(null,null,globalThis.notionHybridTooltipRuntime);
    if (hashes.length) csp += "; script-src " + hashes.join(" ");
    return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<meta http-equiv="Content-Security-Policy" content="' + csp + '"><style>'
      + "html{color-scheme:" + scheme + ";background:" + ambient + ";--nhc-ambient:" + ambient + ";color:" + foreground + "}"
      + "body{margin:0;min-height:100vh;display:flex;flex-direction:column;font:14px/1.5 system-ui,'Segoe UI','Malgun Gothic',sans-serif}"
      + ".nhc-visual{width:100%;max-width:1000px;min-width:0;margin:auto;padding:clamp(9px,2vw,20px);box-sizing:border-box;overflow-wrap:anywhere}"
      + ".nhc-frozen-visual{display:block;max-width:100%;height:auto;margin-inline:auto}.nhc-visual>div{margin-inline:auto}"
      + "main :has([data-nhc-chart-slot]),main [data-nhc-chart-slot]{width:100%!important;min-width:0!important;max-width:100%!important;height:auto!important;min-height:0!important;max-height:none!important;box-sizing:border-box;overflow-x:clip!important}"
      + "#nhc-visual-feedback,.nhc-data-details{font:14px system-ui;margin:8px 10px}.nhc-data-details table{border-collapse:collapse}.nhc-data-details td,.nhc-data-details th{padding:3px 7px}.nhc-data-details input{width:9ch;font:inherit}.nhc-data-details summary{cursor:pointer}</style></head>"
      + '<style>.nhc-tooltip{position:fixed;z-index:10;pointer-events:none;max-width:90vw;padding:6px 9px;border-radius:6px;background:#20242c;color:#fff;box-shadow:0 2px 8px #0006;font:13px system-ui}.nhc-series,.nhc-card-actions{font:14px system-ui}.nhc-series button,.nhc-card-actions button{cursor:pointer;margin:4px}.nhc-series [aria-pressed=false]{opacity:.45}.nhc-series table{max-width:100%;border-collapse:collapse}.nhc-series input{max-width:14ch}.nhc-card-actions fieldset{margin:8px 0}.nhc-card-actions label{display:block}.nhc-card-actions textarea{display:block;width:min(95%,48rem);font:inherit}.nhc-card-group{min-width:0}</style>'
      + '<body><main class="nhc-visual"' + (compactCharts ? ' data-nhc-compact-charts' : '') + '>'
      + (interactiveWidget ? '<p id="nhc-widget-pending">입력이 잠겨 있으면 블록 아래의 컴포넌트 조작을 누르세요.</p>' : model?.limits ? '<p id="nhc-runtime-pending">그래프가 여기서 움직이지 않으면 블록 아래의 Interactive Plot 조작을 누르세요.</p>' : "")
      + withSavedModel(htmlMarkup || markup, model, visual.modelMarkup) + "</main>" + runtime + "</body></html>";
  }

  globalThis.notionHybridBuildHtml = buildInteractiveHtml;
  globalThis.nhcRunFormula = scope=>runVisual(makeEvaluator(),scope);
})();

