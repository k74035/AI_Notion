function validateChartRows(chart, rows) {
  if (!Array.isArray(rows) || rows.length !== chart.rows.length || rows.length > 300) throw new Error("원본 행 개수와 일치해야 합니다.");
  const geometry = chart.geometry || {};
  const screen = (value, axis) => axis.origin + axis.step * (axis.log ? Math.log10(value) : value);
  const coordinates = rows.map((pair, i) => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error("데이터 열이 원본과 일치하지 않습니다.");
    for (let j = 0; j < 2; j++) {
      if (!chart.edits[j] && pair[j] !== chart.rows[i][j]) throw new Error("현재 원본에서 연결할 수 없는 열입니다.");
      if (chart.edits[j] === "category") {
        if (typeof pair[j] !== "string" || !pair[j].trim() || pair[j].length > 60) throw new Error("범주 이름은 1~60자로 입력하세요.");
      } else if (chart.edits[j] && (!Number.isFinite(pair[j]) || Math.abs(pair[j]) > 1e12)) throw new Error("유효한 숫자를 입력하세요.");
    }
    if (chart.type === "pie" && chart.edits[1] && pair[1] <= 0) throw new Error("원형 그래프 값은 0보다 커야 합니다.");
    const point = [geometry.x ? screen(pair[0], geometry.x) : geometry.coords?.[i][0],
      geometry.y ? screen(pair[1], geometry.y) : geometry.coords?.[i][1]];
    for (const [position, axis] of [[point[0], geometry.x], [point[1], geometry.y]]) {
      if (axis && (!Number.isFinite(position) || position < axis.bottom - .2 || position > axis.top + .2)) {
        throw new Error("원래 축에 표시할 수 있는 범위 안의 값을 입력하세요.");
      }
    }
    return point;
  });
  if (chart.categories && new Set(rows.map((entry) => entry[0])).size !== rows.length) throw new Error("범주 이름이 중복되었습니다.");
  return coordinates;
}

function runChart(validate, scope) {
  "use strict";
  scope ||= document;
  const data = scope.querySelector("script#nhc-data-chart");
  if (!data) return;
  const chart = JSON.parse(data.textContent);
  const panel = scope.querySelector("details.nhc-data-details");
  const head = panel.querySelector("thead");
  const body = panel.querySelector("tbody");
  const status = panel.querySelector("[role=status]");
  const shapes = new Map([...scope.querySelectorAll("[data-nhc-chart-node]")].map((element) => [element.dataset.nhcChartNode, element]));
  const svg = "http://www.w3.org/2000/svg";
  const geometry = chart.geometry || {};
  let rows = chart.rows;
  const headings = document.createElement("tr");
  for (const label of chart.columns) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    headings.append(cell);
  }
  head.append(headings);
  const number = (n) => Number(n.toFixed(5));
  const point = (x, y, radius, angle) => number(x + radius * Math.cos(angle)) + "," + number(y + radius * Math.sin(angle));
  const markNodes = chart.marks.map((name) => shapes.get(name));
  const hits = [];
  const line = geometry.line && shapes.get(geometry.line);
  const properties = ["d", "transform", "y", "height", "style"];
  const originals = new Map([...shapes.values()].map((node) => [node, properties.map((name) => node.getAttribute(name))]));

  function title(element, text) {
    let label = [...element.children].find((node) => node.localName === "title");
    if (!label) {
      label = document.createElementNS(svg, "title");
      element.prepend(label);
    }
    label.textContent = text;
    element.setAttribute("aria-label", text);
    element.setAttribute("data-nhc-tooltip", text);
    element.setAttribute("tabindex", "0");
  }

  const editors = chart.rows.map((pair, index) => {
    const row = document.createElement("tr");
    const controls = pair.map((value, column) => {
      const td = document.createElement("td");
      row.append(td);
      if (!chart.edits[column]) {
        td.textContent = value;
        return null;
      }
      const input = document.createElement("input");
      input.type = chart.edits[column] === "category" ? "text" : "number";
      input.step = "any";
      input.setAttribute("aria-label", chart.columns[column] + " " + (index + 1));
      input.value = value;
      input.addEventListener("change", () => {
        const next = rows.map((entry) => [...entry]);
        next[index][column] = input.type === "text" ? input.value.trim() : input.valueAsNumber;
        try {
          render(next);
          status.textContent = "";
        } catch (error) {
          input.value = rows[index][column];
          status.textContent = error.message;
        }
      });
      td.append(input);
      return input;
    });
    body.append(row);
    return controls;
  });

  if (line && !markNodes.length && geometry.coords) {
    for (const [x, y] of geometry.coords) {
      const hit = document.createElementNS(svg, "circle");
      hit.setAttribute("cx", x);
      hit.setAttribute("cy", y);
      hit.setAttribute("r", "8");
      hit.setAttribute("fill", "transparent");
      hit.setAttribute("tabindex", "0");
      line.parentElement.append(hit);
      hits.push(hit);
    }
  }

  function render(next, preserve = false) {
    // Even on the first render, all displayed tooltips come from exact rows.
    const coords = preserve ? geometry.coords || [] : validate(chart, next);
    if (!preserve && chart.type === "bar" && geometry.boxes) {
      markNodes.forEach((node, i) => {
        const [left, base, , right] = geometry.boxes[i];
        node.setAttribute("d", "M" + left + "," + base + "V" + number(coords[chart.order[i]][1]) + "H" + right + "V" + base + "Z");
      });
    }
    if (!preserve && chart.type === "bar" && Number.isFinite(geometry.rectBase)) {
      markNodes.forEach((node, i) => {
        const tip = coords[chart.order[i]][1];
        const y = number(Math.min(tip, geometry.rectBase));
        const height = number(Math.abs(tip - geometry.rectBase));
        node.setAttribute("y", y);
        node.setAttribute("height", height);
        if (node.style.height) node.style.height = height + "px";
      });
    }
    if (!preserve && chart.type === "scatter") {
      if (line) line.setAttribute("d", coords.map(([x, y], i) => (i ? "L" : "M") + number(x) + "," + number(y)).join(""));
      markNodes.forEach((node, i) => {
        if (!geometry.coords) return;
        const [x, y] = coords[chart.order[i]];
        node.setAttribute("transform", "translate(" + number(x) + "," + number(y) + ")");
        if (node.style.transform) node.style.transform = "translate(" + number(x) + "px," + number(y) + "px)";
      });
      hits.forEach((node, i) => {
        node.setAttribute("cx", number(coords[i][0]));
        node.setAttribute("cy", number(coords[i][1]));
      });
    }
    const total = chart.type === "pie" ? next.reduce((sum, row) => sum + row[1], 0) : null;
    if (!preserve && geometry.turn && total > 0) {
      let start = geometry.start;
      for (const i of geometry.turn) {
        const { cx, cy, radius, hole } = geometry;
        const angle = 2 * Math.PI * next[chart.order[i]][1] / total;
        const end = start + angle;
        const r = radius * hole;
        const flag = angle > Math.PI ? 1 : 0;
        const outer = point(cx, cy, radius, start);
        const outerEnd = point(cx, cy, radius, end);
        const arc = "M" + outer + " A" + radius + "," + radius + " 0 " + flag + " 1 " + outerEnd;
        const inner = r ? " L" + point(cx, cy, r, end) + " A" + r + "," + r + " 0 " + flag + " 0 " + point(cx, cy, r, start)
          : " L" + cx + "," + cy;
        markNodes[i].setAttribute("d", arc + inner + "Z");
        start = end;
      }
    }
    const tooltip = (entry) => (chart.name ? chart.name + " · " : "") + (chart.type === "pie"
      ? entry[0] + ": " + entry[1] + (total > 0 ? " (" + (100 * entry[1] / total).toFixed(2) + "%)" : "")
      : chart.columns[0].toLowerCase() + ": " + entry[0] + chart.xSuffix + " · "
        + chart.columns[1].toLowerCase() + ": " + entry[1] + chart.ySuffix);
    markNodes.forEach((node, i) => title(node, tooltip(next[chart.order[i]])));
    hits.forEach((node, i) => title(node, tooltip(next[i])));
    editors.forEach((controls, i) => controls.forEach((input, j) => { if (input) input.value = next[i][j]; }));
    chart.categories?.forEach((item, i) => { shapes.get(item).textContent = next[i][0]; });
    rows = next;
  }

  const legend = scope.querySelector("[data-nhc-legend]");
  if (legend) {
    let hidden = false;
    legend.setAttribute("role","button");
    legend.setAttribute("tabindex","0");
    const toggle = () => {
      hidden = !hidden;
      legend.setAttribute("aria-pressed",String(!hidden));
      for (const mark of [...markNodes,line,...hits].filter(Boolean)) mark.style.visibility = hidden ? "hidden" : "";
    };
    legend.addEventListener("click",toggle);
    legend.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
  }
  for (const format of ["CSV","JSON"]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = format + " 저장";
    button.onclick = () => {
      const quote = value => '"' + String(value).replaceAll('"','""') + '"';
      const csv = format === "CSV";
      const text = csv ? [chart.columns,...rows].map(row => row.map(quote).join(",")).join("\r\n")
        : JSON.stringify({columns:chart.columns,rows}, null, 2);
      const href = URL.createObjectURL(new Blob([text], {type:csv ? "text/csv;charset=utf-8" : "application/json"}));
      const link = document.createElement("a");
      link.href = href;
      link.download = "chart." + format.toLowerCase();
      link.click();
      setTimeout(() => URL.revokeObjectURL(href),1000);
    };
    panel.append(button);
  }
  panel.querySelector("button").addEventListener("click", () => {
    for (const [node, attributes] of originals) {
      for (const [i, attribute] of properties.entries()) {
        if (attributes[i] === null) node.removeAttribute(attribute);
        else node.setAttribute(attribute, attributes[i]);
      }
    }
    if (hits.length) hits.forEach((node, i) => {
      node.setAttribute("cx", geometry.coords[i][0]);
      node.setAttribute("cy", geometry.coords[i][1]);
    });
    render(chart.rows, true);
    status.textContent = "";
  });
  render(chart.rows, true);
  if (chart.currentRows) {
    try { render(chart.currentRows); }
    catch { status.textContent = "저장된 값의 범위를 확인하세요."; }
  }
  return chart.capabilities.dataEditing ? () => ({rows}) : null;
}
globalThis.notionHybridValidateChartRows = validateChartRows;
globalThis.notionHybridChartRuntime = "(" + runChart.toString() + ")(" + validateChartRows.toString() + ");";



function wireTooltips(scope) {
  scope ||= document;
  const tip = document.createElement("div");
  tip.className = "nhc-tooltip";
  tip.setAttribute("role","tooltip");
  tip.hidden = true;
  (scope===document ? document.body : scope).append(tip);
  function show(event) {
    const mark = event.target.closest?.("[data-nhc-tooltip]");
    if (!mark) { tip.hidden = true; return; }
    tip.textContent = mark.getAttribute("data-nhc-tooltip");
    tip.hidden = false;
    const box = mark.getBoundingClientRect();
    const x = event.clientX ?? (box.left + box.width / 2);
    const y = event.clientY ?? box.top;
    tip.style.left = Math.max(4,Math.min(innerWidth - tip.offsetWidth - 5,x + 10)) + "px";
    tip.style.top = Math.max(4,Math.min(innerHeight - tip.offsetHeight - 5,y + 10)) + "px";
  }
  scope.addEventListener("pointermove",show);
  scope.addEventListener("focusin",show);
  for (const name of ["pointerleave","focusout"]) scope.addEventListener(name, () => { tip.hidden = true; });
}

function validateSeriesRows(original, rows) {
  if (!Array.isArray(rows) || rows.length !== original.length) throw new Error("계열 개수가 원본과 다릅니다.");
  original.forEach((series,j) => {
    if (!Array.isArray(rows[j]) || rows[j].length !== series.rows.length) throw new Error("행 개수가 원본과 다릅니다.");
    rows[j].forEach((row,i) => {
      if (!Array.isArray(row) || row.length !== 3 || row[0] !== series.rows[i][0] || row[2] !== (series.rows[i][2] || "")
        || !(row[1] === null || Number.isFinite(row[1]) && Math.abs(row[1]) <= 1e15)) throw new Error("차트 데이터가 올바르지 않습니다.");
    });
  });
}

function runSeriesCharts(validate, scope) {
  scope ||= document;
  const data = scope.querySelector("#nhc-series-charts");
  const editors = [];
  if (!data) return;
  const compact = Boolean(scope.querySelector("[data-nhc-compact-charts]"));
  const namespace = "http://www.w3.org/2000/svg";
  const palette = ["#6489e8","#e67c5e","#49a880","#b078d1","#deab4b","#56aaca"];
  const svgTag = (name,attrs,text) => {
    const node = document.createElementNS(namespace,name);
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const make = (name, text, parent) => {
    const node = document.createElement(name);
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  };
  const scale = (type,value) => type === "date" ? Date.parse(value) : type === "log" ? Math.log10(value) : Number(value);
  const order = value => Number(value.toPrecision(5));
  for (const spec of JSON.parse(data.textContent)) {
    const slot = [...scope.querySelectorAll("[data-nhc-chart-slot]")].find(node => node.getAttribute("data-nhc-chart-slot") === spec.visualId);
    if (!slot) continue;
    const host = document.createElement("div");
    host.className = "nhc-series";
    host.style.cssText="width:100%;min-width:0;max-width:100%;box-sizing:border-box";
    const plot = svgTag("svg", { viewBox:"0 0 640 310", width:"640", height:"310", tabindex:"0", role:"img", "aria-label":spec.yLabel || "차트" });
    plot.style.cssText="display:block;width:100%;max-width:100%;height:auto";
    const plotArea = make("div",undefined,host);
    plotArea.style.cssText="width:100%;min-width:0;box-sizing:border-box;aspect-ratio:640 / 310";
    plotArea.append(plot);
    if (!compact && spec.source?.accuracy==="coordinate") make("p","원본 SVG 눈금과 점에서 환산한 값입니다.",host);
    const legend = make("div",undefined,host);
    const editor = compact ? null : make("details",undefined,host);
    let table, status;
    if (editor) {
      editor.style.cssText="max-width:100%;overflow-x:auto";
      make("summary","데이터 편집",editor);
      table = make("table",undefined,editor);
      const rowHead = table.insertRow();
      ["계열",spec.xLabel,"값"].forEach(label=>make("th",label,rowHead));
      status = make("p",undefined,editor);
      status.setAttribute("role","status");
    }
    const visible = new Set(spec.series.map((_,i)=>i));
    const originals = spec.series.map(trace=>trace.rows.map(([x,y,u])=>[x,y,u || ""]));
    let rows = originals.map(trace=>trace.map(row=>[...row]));
    if (spec.currentRows) {
      try { validate(spec.series,spec.currentRows); rows=spec.currentRows; }
      catch (error) { if (status) status.textContent=error.message; }
    }
    const colours = spec.series.map((trace,i)=>CSS.supports("color",trace.color) ? trace.color : palette[i%palette.length]);
    const sliceColor = i => {
      const color = spec.series[0].colors?.[i];
      return CSS.supports("color",color || "") ? color : palette[i%palette.length];
    };
    if (compact) {
      legend.style.cssText="display:flex;justify-content:center;flex-wrap:wrap;gap:6px 16px";
      const entries = spec.type === "pie" ? rows[0].map(([x], i) => [x, sliceColor(i)])
        : spec.series.length > 1 ? spec.series.map(({name},i) => [name,colours[i]]) : [];
      for (const [name,color] of entries) {
        if (!name || /^계열\s*\d+$/u.test(name)) continue;
        const key = make("span",undefined,legend);
        const dot = make("span","● ",key);
        dot.setAttribute("aria-hidden","true");
        dot.style.color=color;
        key.append(name);
      }
    }
    const axisColor = "currentColor";
    const mark = (shape, text) => {
      shape.setAttribute("data-nhc-tooltip",text);
      shape.setAttribute("aria-label",text);
      shape.setAttribute("tabindex","0");
      shape.append(svgTag("title",{},text));
      plot.append(shape);
      return shape;
    };
    const label = (j,i) => {
      const [x,y,u]=rows[j][i];
      const name = spec.series[j].name;
      const prefix = name && !(compact && /^계열\s*\d+$/u.test(name)) ? name + " · " : "";
      const approximately = compact && spec.source?.accuracy==="coordinate" ? "≈ " : "";
      return prefix + x + (spec.units?.[0] || "") + " · " + approximately + y + (u || spec.units?.[1] || "");
    };
    function render() {
      plot.replaceChildren();
      if (spec.type === "pie") {
        const trace = rows[0];
        const sum = trace.reduce((total,[,y])=>total+(y || 0),0);
        if (!sum || !visible.has(0)) return;
        let offset = 0;
        const hole = Math.min(.9,spec.hole || 0);
        trace.forEach(([,y],i) => {
          if (!y) return;
          const percent = y/sum;
          const radius=96;
          const shape = svgTag("circle",{cx:320,cy:155,r:radius,fill:"none",
            stroke:sliceColor(i),
            "stroke-width":2*radius*(1-hole)/(1+hole),pathLength:1,
            "stroke-dasharray":percent+" "+(1-percent),"stroke-dashoffset":-offset,transform:"rotate(-90 320 155)"});
          mark(shape,label(0,i)+(compact && (trace[i][2] || spec.units?.[1]) === "%" ? "" : " ("+order(100*percent)+"%)"));
          offset+=percent;
        });
        return;
      }
      const xValues=[...new Set(rows.flatMap(trace=>trace.map(([x])=>x)))];
      const categorical=spec.xType==="category";
      const points=spec.type==="bar";
      const bounded=(type,range,values,baseline) => {
        const clean=values.filter(Number.isFinite);
        const min=Number.isFinite(baseline) ? Math.min(baseline,...clean) : Math.min(...clean);
        const max=Number.isFinite(baseline) ? Math.max(baseline,...clean) : Math.max(...clean);
        if (Array.isArray(range) && range.length===2) {
          const [a,b]=range.map(v=>type==="log" ? Number(v) : scale(type,v));
          if (Number.isFinite(a)&&Number.isFinite(b)&&a!==b) return [a,b];
        }
        return clean.length ? min===max ? [min-.5,max+.5] : [min,max] : [0,1];
      };
      const xRange=bounded(spec.xType,spec.domain?.[0],xValues.map(x=>scale(spec.xType,x)));
      const yRange=bounded(spec.yType,spec.domain?.[1],rows.flatMap(trace=>trace.map(([,y])=>y===null?NaN:scale(spec.yType,y))),points&&spec.yType!=="log"?0:NaN);
      const xAt=x=>categorical||points ? 54+560*(xValues.indexOf(x)+.5)/xValues.length : 54+560*(scale(spec.xType,x)-xRange[0])/(xRange[1]-xRange[0]);
      const yAt=y=>260-238*(scale(spec.yType,y)-yRange[0])/(yRange[1]-yRange[0]);
      for(let i=0;i<=4;i++){
        const y=260-238*i/4;
        const value=yRange[0]+(yRange[1]-yRange[0])*i/4;
        plot.append(svgTag("line",{x1:54,x2:614,y1:y,y2:y,stroke:axisColor,opacity:.18}));
        plot.append(svgTag("text",{x:48,y:y+4,"text-anchor":"end",fill:axisColor,"font-size":11},order(spec.yType==="log"?10**value:value)+(spec.units?.[1]||"")));
      }
      const step=Math.max(1,Math.ceil(xValues.length/7));
      xValues.forEach((entry,i)=>{
        if(i%step) return;
        const x=xAt(entry);
        if(Number.isFinite(x)) plot.append(svgTag("text",{x,y:280,"text-anchor":"middle",fill:axisColor,"font-size":11},String(entry).slice(0,26)));
      });
      const width=Math.min(34,560/xValues.length*.76/rows.length);
      const pointer=svgTag("line",{y1:20,y2:261,stroke:axisColor,opacity:0,"stroke-dasharray":"4 4","pointer-events":"none"});
      rows.forEach((trace,j)=>{
        if(!visible.has(j))return;
        let path="",gap=true;
        trace.forEach(([x,y],i)=>{
          const bx=xAt(x),by=y===null?NaN:yAt(y);
          if(!Number.isFinite(bx)||!Number.isFinite(by)){gap=true;return;}
          const base=spec.yType==="log"?260:Math.max(22,Math.min(260,yAt(0)));
          const fill=colours[j];
          const shape=points?svgTag("rect",{x:bx+(j-rows.length/2)*width,y:Math.min(base,by),width,height:Math.max(2,Math.abs(by-base)),fill})
            :svgTag("circle",{cx:bx,cy:by,r:spec.type==="scatter"||spec.series[j].markers?5:9,fill:spec.type==="line"&&!spec.series[j].markers?"transparent":fill});
          mark(shape,label(j,i));
          for(const name of ["pointerenter","focus"]) shape.addEventListener(name,()=>{
            pointer.setAttribute("x1",bx);pointer.setAttribute("x2",bx);pointer.setAttribute("opacity",".55");
          });
          for(const name of ["pointerleave","blur"])shape.addEventListener(name,()=>pointer.setAttribute("opacity","0"));
          path+=(gap?"M":"L")+bx+" "+by;gap=false;
        });
        if(spec.type==="line")plot.prepend(svgTag("path",{d:path,fill:"none",stroke:colours[j],"stroke-width":Math.max(.5,Math.min(20,spec.series[j].width||2)),"pointer-events":"none"}));
      });
      plot.append(pointer);
    }
    const fields=[];
    if (editor) {
      spec.series.forEach((trace,j)=>{
        const button=make("button","● "+(trace.name || "계열 "+(j+1)),legend);
        button.type="button";
        button.style.color=colours[j];
        button.setAttribute("aria-pressed","true");
        button.onclick=()=>{
          if(visible.has(j))visible.delete(j);else visible.add(j);
          button.setAttribute("aria-pressed",String(visible.has(j)));render();
        };
        trace.rows.forEach(([x],i)=>{
          const line=table.insertRow();
          [trace.name || String(j+1),x].forEach(text=>make("td",text,line));
          const input=make("input",undefined,line.insertCell());
          input.type="number";input.step="any";input.value=rows[j][i][1]??"";
          input.setAttribute("aria-label",(trace.name||"값")+" "+x);
          input.onchange=()=>{
            const value=input.value===""?null:input.valueAsNumber;
            if((value!==null&&(!Number.isFinite(value)||Math.abs(value)>1e15))
              ||spec.type==="pie"&&(value===null||value<0)||spec.yType==="log"&&value!==null&&value<=0){
              status.textContent="이 축에 표시할 수 있는 값을 입력하세요.";input.value=rows[j][i][1]??"";return;
            }
            rows[j][i][1]=value;status.textContent="";render();
          };
          fields.push({input,j,i});
        });
      });
      make("button","원본 값으로 되돌리기",editor).onclick=()=>{
        rows=originals.map(trace=>trace.map(row=>[...row]));
        for(const {input,j,i} of fields)input.value=rows[j][i][1]??"";
        status.textContent="";render();
      };
      for(const format of ["csv","json"])make("button",format.toUpperCase()+" 저장",editor).onclick=()=>{
        const quote=value=>'"'+String(value??"").replaceAll('"','""')+'"';
        const text=format==="json"?JSON.stringify({visualId:spec.visualId,series:rows},null,2)
          :[["Series","X","Y","Unit"],...rows.flatMap((trace,j)=>trace.map(row=>[spec.series[j].name,...row]))].map(row=>row.map(quote).join(",")).join("\n");
        const url=URL.createObjectURL(new Blob([text],{type:format==="json"?"application/json":"text/csv"}));
        const a=document.createElement("a");a.href=url;a.download=spec.visualId+"."+format;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      };
    }
    render();
    host.dataset.runtimeReady="true";
    for(let ancestor=slot.parentElement;ancestor && ancestor!==scope && ancestor.localName!=="main";ancestor=ancestor.parentElement){
      for(const [property,value] of Object.entries({width:"100%","min-width":"0","max-width":"100%",height:"auto","min-height":"0","max-height":"none","box-sizing":"border-box","overflow-x":"clip"}))
        ancestor.style.setProperty(property,value,"important");
    }
    slot.replaceWith(host);
    for (const original of scope.querySelectorAll("[data-nhc-source-legend]")) {
      if (original.dataset.nhcSourceLegend===spec.visualId) original.remove();
    }
    if (editor) editors.push({name:spec.yLabel || spec.series[0]?.name || "계열",read:()=>({edited:{visualId:spec.visualId,series:rows}})});
  }
  return editors;
}
globalThis.notionHybridValidateSeriesRows = validateSeriesRows;
globalThis.notionHybridSeriesRuntime = "(" + runSeriesCharts.toString() + ")(" + validateSeriesRows.toString() + ");";
globalThis.notionHybridTooltipRuntime = "(" + wireTooltips.toString() + ")();";
