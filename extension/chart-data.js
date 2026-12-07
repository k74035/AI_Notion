(() => {
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const cell = (value) => {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (value == null) return null;
    if (typeof value !== "string") throw new Error("표에서 지원하지 않는 데이터 형식입니다.");
    const text = value.trim();
    if (text.length > 300) throw new Error("표 셀의 내용이 너무 깁니다.");
    return numeric.test(text) && Number.isFinite(Number(text)) && !/^0\d/.test(text) ? Number(text) : text || null;
  };

  function normalize(matrix, type) {
    if (!Array.isArray(matrix) || matrix.length < 2 || matrix.length > 501 || !Array.isArray(matrix[0])) return null;
    const columns = matrix[0].map((label) => String(label ?? "").trim());
    if (!columns.length || columns.length > 32 || columns.some((label) => !label || label.length > 100)
      || new Set(columns).size !== columns.length
      || matrix.some((row) => !Array.isArray(row) || row.length !== columns.length)) return null;
    return { columns, rows: matrix.slice(1).map((line) => line.map(cell)), source: { type, accuracy: "partial", verified: false } };
  }

  function csv(text) {
    const matrix = [];
    let row = [];
    let field = "";
    let quoted = false;
    let ended = false;
    const endField = () => { row.push(field); field = ""; ended = false; };
    const endRow = () => { endField(); matrix.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') { quoted = false; ended = true; }
        else field += ch;
      } else if (ch === "," ) endField();
      else if (ch === "\n" || ch === "\r") {
        endRow();
        if (ch === "\r" && text[i + 1] === "\n") i++;
      } else if (ch === '"' && !field && !ended) quoted = true;
      else if (ended || ch === '"') throw new Error("CSV의 따옴표 형식을 확인하세요.");
      else field += ch;
      if (matrix.length > 501 || row.length > 32 || field.length > 500) throw new Error("파일의 표가 너무 큽니다.");
    }
    if (quoted) throw new Error("닫히지 않은 CSV 따옴표가 있습니다.");
    if (row.length || field || ended) endRow();
    return normalize(matrix, "csv");
  }

  function json(text) {
    const source = JSON.parse(text);
    if (Array.isArray(source) && source.length && !Array.isArray(source[0])
      && source.every((item) => item && typeof item === "object" && !Array.isArray(item))) {
      const headers = Object.keys(source[0]);
      if (source.some((item) => Object.keys(item).length !== headers.length || !headers.every((key) => Object.hasOwn(item, key)))) return null;
      return normalize([headers, ...source.map((item) => headers.map((name) => item[name]))], "json");
    }
    return normalize(Array.isArray(source) ? source : [source?.columns, ...(Array.isArray(source?.rows) ? source.rows : [])], "json");
  }

  function table(node, type) {
    if (!node || node.localName !== "table" || node.rows.length > 501
      || Array.from(node.rows).some((row) => Array.from(row.cells).some((entry) => entry.colSpan !== 1 || entry.rowSpan !== 1))) return null;
    return normalize(Array.from(node.rows, (row) => Array.from(row.cells, (entry) => entry.textContent)), type);
  }

  function chartTable(widget) {
    const linked = Array.from(widget.querySelectorAll("[aria-controls]"))
      .filter((element) => /view\s+as\s+table|chart\s+data|표로\s*보기|차트\s*데이터/i.test(element.getAttribute("aria-label") || element.textContent))
      .map((element) => widget.ownerDocument.getElementById(element.getAttribute("aria-controls")))
      .map((target) => target?.matches("table") ? target : target?.querySelector("table"))
      .filter(Boolean);
    const set = new Set(linked);
    return set.size === 1 ? table(set.values().next().value, "chart_table") : null;
  }

  function displayedChartValues(widget) {
    if (!widget.querySelector("svg,canvas") && !widget.matches("svg,canvas,[role=img]")) return null;
    const valuePattern = /^(.+?)\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:%|\s+[\p{L}°µμ][\p{L}\d°µμ/·²³^-]{0,15})?)$/iu;
    const bareValue = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:%|\s+[\p{L}°µμ][\p{L}\d°µμ/·²³^-]{0,15})?$/iu;
    const datasets = [];
    for (const list of widget.querySelectorAll("ul,ol,[role=list]")) {
      if (list.closest("table,pre,figcaption")) continue;
      const items = [...list.children];
      if (items.length < 2 || items.length > 300 || !items.every(item => item.matches("li,[role=listitem]") && !item.querySelector("li,[role=listitem]"))) continue;
      const keys = new Set();
      let columns;
      const rows = [];
      for (const item of items) {
        const entry = /^([^:\n]{1,80}):\s*(.{1,280})$/u.exec(item.textContent.trim());
        if (!entry || keys.has(entry[1])) break;
        keys.add(entry[1]);
        const pairs = entry[2].split(/,\s+/).map(part =>
          bareValue.test(part) ? ["","값",part] : valuePattern.exec(part));
        if (pairs.some(pair => !pair)) break;
        const labels = pairs.map(pair => pair[1].trim());
        columns ||= labels;
        if (labels.length > 10 || new Set(labels).size !== labels.length
          || labels.length !== columns.length || labels.some((label,i) => label !== columns[i])) break;
        rows.push([entry[1].trim(), ...pairs.map(pair => pair[2])]);
      }
      if (rows.length === items.length) datasets.push({ columns:["항목",...columns], rows });
    }
    return datasets.length === 1 ? datasets[0] : null;
  }

  function publicCharts(root) {
    const selector = "canvas,[_echarts_instance_]";
    const nodes = root.matches(selector) ? [root] : [...root.querySelectorAll(selector)].slice(0,12);
    return nodes.flatMap(node=>{
      if (node.closest(".js-plotly-plot")) return [];
      node.removeAttribute("data-nhc-public-chart");
      try {
        node.dispatchEvent(new Event("nhc-read-public-chart",{bubbles:true,composed:true}));
        const raw=node.getAttribute("data-nhc-public-chart");
        if(!raw || raw.length>155000)return [];
        const packet=JSON.parse(raw);
        return ["chartjs_public","echarts_public"].includes(packet.library) ? [{node,packet}] : [];
      } catch { return []; }
      finally { node.removeAttribute("data-nhc-public-chart"); }
    });
  }

  function calibrateAxes(svg, reference, requireBoth = true) {
    const inverse = reference.getCTM()?.inverse();
    if (!inverse) return null;
    const ticks = [...svg.querySelectorAll("text")].flatMap(node=>{
      const raw=node.textContent.trim().replaceAll("−","-").replaceAll(",","");
      const number=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%?)$/i.exec(raw);
      if (!number || !node.getCTM()) return [];
      const a=node.x.baseVal,b=node.y.baseVal;
      const point=new DOMPoint(a.numberOfItems?a.getItem(0).value:0,b.numberOfItems?b.getItem(0).value:0)
        .matrixTransform(node.getCTM()).matrixTransform(inverse);
      return Number.isFinite(point.x)&&Number.isFinite(point.y) ? [{x:point.x,y:point.y,value:Number(number[1]),unit:number[2]}] : [];
    });
    function axis(fixed,moving) {
      const groups=[];
      for(const tick of ticks) {
        let group=groups.find(nodes=>Math.abs(nodes[0][fixed]-tick[fixed])<.75);
        if(!group)groups.push(group=[]);
        group.push(tick);
      }
      const results=[];
      for(const line of groups){
        if(line.length<3 || new Set(line.map(tick=>tick.value)).size!==line.length || new Set(line.map(tick=>tick.unit)).size!==1)continue;
        let best;
        const sorted=[...line].sort((a,b)=>a[moving]-b[moving]);
        for(let i=0;i<sorted.length-2;i++){
          const first=sorted[i],last=sorted.at(-1);
          for(const end of [last,sorted.at(-2)]){
            if(end===first || end.value===first.value)continue;
            const scale=(end[moving]-first[moving])/(end.value-first.value),origin=first[moving]-scale*first.value;
            if(Math.abs(scale)<1e-7)continue;
            const matching=sorted.filter(t=>Math.abs(origin+t.value*scale-t[moving])<.75);
            const unmatched=sorted.filter(t=>!matching.includes(t));
            if(matching.length>=3 && unmatched.length<=1 && unmatched.every(t=>t===sorted[0]||t===last)
              && (!best || matching.length>best.count))best={scale,origin,count:matching.length,unit:first.unit,
                from:Math.min(...line.map(t=>t.value)),to:Math.max(...line.map(t=>t.value))};
          }
        }
        if(best)results.push(best);
      }
      return results.length===1?results[0]:null;
    }
    const x=axis("y","x"),y=axis("x","y");
    return y && (x || !requireBoth) ? {x,y} : null;
  }

  function measuredMarks(root, svg) {
    const chart='[aria-label*="차트"],[aria-label*="chart" i],[data-chart],[data-d-component*="chart"],[data-testid*="chart"],.recharts-wrapper';
    if (!svg.matches("svg") || ![root,svg].some(node=>node.matches(chart)) && !svg.closest(chart)) return null;
    const marks=selector=>[...svg.querySelectorAll(selector)].filter(node=>!node.closest("defs,clipPath,marker"));
    const number=(node,key)=>Number(node.getAttribute(key));
    const finite=(node,attrs)=>attrs.every(key=>node.hasAttribute(key)&&Number.isFinite(number(node,key)));
    const axisValue=(axis,p)=>Number(((p-axis.origin)/axis.scale).toPrecision(5));
    const color=(node,kind)=>getComputedStyle(node)[kind];
    const pathPoints=marks("path[cx][cy][width][height][d]").filter(node=>finite(node,["cx","cy","width","height"])
      && /^M\s*-?[\d.]+,\s*-?[\d.]+\s*A/i.test(node.getAttribute("d"))
      && number(node,"width")>0 && number(node,"width")<=32 && Math.abs(number(node,"width")-number(node,"height"))<.5);
    if(pathPoints.length>=2&&pathPoints.length<=300){
      const axes=calibrateAxes(svg,svg);
      if(axes){
        const series=new Map();
        const tags=new Map();
        for(const node of pathPoints){
          const x=axisValue(axes.x,number(node,"cx")),y=axisValue(axes.y,number(node,"cy"));
          if(x<axes.x.from-.001||x>axes.x.to+.001||y<axes.y.from-.001||y>axes.y.to+.001)return null;
          const fill=color(node,"fill");
          if(!series.has(fill))series.set(fill,{name:"",rows:[],color:fill,markers:true});
          series.get(fill).rows.push([x,y,axes.y.unit]);
          tags.set(node,"x "+x+axes.x.unit+" · y "+y+axes.y.unit+" (환산값)");
        }
        return {kind:"scatter",library:"rendered_svg",series:[...series.values()],xScale:"linear",yScale:"linear",tags,
          domain:[[axes.x.from,axes.x.to],[axes.y.from,axes.y.to]]};
      }
    }
    const bars=marks("path[x][y][width][height][d],rect[x][y][width][height]").filter(node=>
      finite(node,["x","y","width","height"]) && number(node,"width")>2 && number(node,"height")>0 && color(node,"fill")!=="none");
    const ticks=marks("foreignObject[x][y][width],text[x][y]").filter(node=>!node.closest("foreignObject") || node.localName==="foreignObject");
    if(bars.length>=2 && bars.length<=80){
      const axes=calibrateAxes(svg,svg,false);
      if(axes?.y.scale<0){
        const base=axes.y.origin+Math.max(0,axes.y.from)*axes.y.scale;
        const labels=ticks.filter(node=>number(node,"y")>base+2&&node.textContent.trim().length>0&&node.textContent.trim().length<=100);
        const series={name:"",rows:[],markers:true};
        const tags=new Map();
        for(const node of bars){
          if(Math.abs(number(node,"y")+number(node,"height")-base)>1.5)break;
          const center=number(node,"x")+number(node,"width")/2;
          const label=labels.find(tick=>Math.abs(number(tick,"x")+
            (tick.localName==="foreignObject" ? number(tick,"width")/2 : 0)-center)<14)?.textContent.trim();
          const value=axisValue(axes.y,number(node,"y"));
          if(!label||series.rows.some(row=>row[0]===label)||value>axes.y.to+1)break;
          series.rows.push([label,value,axes.y.unit]);
          tags.set(node,label+" · "+value+axes.y.unit+" (환산값)");
        }
        if(tags.size===bars.length) return {kind:"bar",library:"rendered_svg",series:[series],xScale:"category",yScale:"linear",tags,
          domain:[null,[axes.y.from,axes.y.to]]};
      }
    }
    const arcs=marks("path[cx][cy][d]");
    if(arcs.length<2 || arcs.length>35) return null;
    const vector="([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))";
    const sep="[\\s,]+";
    const outer=new RegExp("^M\\s*"+vector+sep+vector+"\\s*A\\s*"+vector+sep+vector+sep+"0"+sep+"([01])"+sep+"[01]"+sep+vector+sep+vector,"i");
    const legendRoot=svg.closest("section[aria-label]") || root;
    const labels=[...legendRoot.querySelectorAll("span,div,button")].filter(node=>node.children.length===2 && !svg.contains(node)
      && node.lastElementChild.textContent.trim() && node.lastElementChild.textContent.trim().length<=100
      && !node.firstElementChild.textContent.trim());
    const center=[number(arcs[0],"cx"),number(arcs[0],"cy")];
    const parts=arcs.map(node=>{
      if(!finite(node,["cx","cy"]) || number(node,"cx")!==center[0] || number(node,"cy")!==center[1])return null;
      const match=outer.exec(node.getAttribute("d"));
      if(!match)return null;
      const [x1,y1,rx,ry,large,x2,y2]=match.slice(1).map(Number);
      if(rx<20||Math.abs(rx-ry)>.2||[Math.hypot(x1-center[0],y1-center[1]),Math.hypot(x2-center[0],y2-center[1])].some(r=>Math.abs(r-rx)>.7))return null;
      const fill=color(node,"fill");
      const label=labels.find(item=>color(item.firstElementChild,"backgroundColor")===fill)?.lastElementChild.textContent.trim();
      if(!label)return null;
      const diff=2*Math.asin(Math.min(1,Math.hypot(x2-x1,y2-y1)/(2*rx)));
      return {node,label,fill,angle:large ? 2*Math.PI-diff : diff};
    });
    if(parts.some(part=>!part)||new Set(parts.map(part=>part.label)).size!==parts.length)return null;
    const total=parts.reduce((sum,part)=>sum+part.angle,0);
    if(total<Math.PI*1.9 || total>Math.PI*2.02)return null;
    // Spacing between sectors is not part of a category. Recover the common pad.
    const pad=(2*Math.PI-total)/parts.length;
    const rates=parts.map(({angle})=>Number(((angle+pad)*50/Math.PI).toFixed(1)));
    return {kind:"pie",library:"rendered_svg",series:[{name:"",rows:parts.map(({label},i)=>[label,rates[i],"%"]),
      colors:parts.map(part=>part.fill)}], hole:arcs[0].getAttribute("d").match(/\bA\s/g)?.length>1 ? .5 : 0,
      tags:new Map(parts.map(({node,label},i)=>[node,label+" · 약 "+rates[i]+"%"]))};
  }

  function measuredLine(root, graphic) {
    if (!graphic.matches("svg") || ![root,graphic].some(node=>node.matches('[aria-label*="차트"],[aria-label*="chart" i],[data-chart],[data-d-component*="chart"],[data-testid*="chart"],.recharts-wrapper'))) return null;
    const traces=[...graphic.querySelectorAll("path[d],polyline[points]")].filter(node=>{
      if(node.closest("defs,clipPath,marker")||getComputedStyle(node).stroke==="none")return false;
      const geometry=node.getAttribute("d")||node.getAttribute("points")||"";
      return node.localName==="polyline" || /^M[\d., +-]+(?:L[\d., +-]+){2,}$/i.test(geometry);
    });
    if(!traces.length||traces.length>6)return null;
    const colorOf=(node,kind)=>getComputedStyle(node)[kind];
    const hues=traces.map(node=>colorOf(node,"stroke"));
    if(new Set(hues).size!==hues.length)return null;
    const points=[...graphic.querySelectorAll("circle[cx][cy]")].filter(node=>!node.closest("defs,clipPath,marker"));
    const labels=[...root.querySelectorAll("button")].filter(node=>!node.closest("svg") && node.textContent.trim().length<=60);
    const series=traces.map((trace,j)=>{
      try{
        const axes=calibrateAxes(graphic,trace);
        const hue=hues[j];
        if(!axes)return null;
        const length=trace.getTotalLength();
        const matching=points.filter(node=>colorOf(node,"fill")===hue || colorOf(node,"stroke")===hue);
        if(matching.length<3 || matching.length>300)return null;
        const inv=trace.getCTM().inverse();
        const label=labels.find(button=>[...button.querySelectorAll("span,div")].some(node=>colorOf(node,"backgroundColor")===hue))?.textContent.trim();
        const coords=matching.map(node=>new DOMPoint(node.cx.baseVal.value,node.cy.baseVal.value).matrixTransform(node.getCTM()).matrixTransform(inv));
        coords.sort((a,b)=>a.x-b.x);
        const vertices=(trace.getAttribute("d")||trace.getAttribute("points")).trim().split(/\s*[ML]\s*/i).filter(Boolean)
          .flatMap(part=>part.split(/[,\s]+/).map(Number));
        if(!length || vertices.length < 6 || vertices.length%2 ||
          coords.some(({x,y})=>!vertices.some((vx,i)=>i%2===0 && Math.hypot(x-vx,y-vertices[i+1])<1.4)))return null;
        const rows=coords.map(({x,y})=>{
          const value=(x-axes.x.origin)/axes.x.scale;
          const crossesZero=axes.x.from<=0 && axes.x.to>=0;
          const xValue=crossesZero && Math.abs(value)<(axes.x.to-axes.x.from)*1e-7 ? 0 : Number(value.toPrecision(7));
          return [xValue,Number(((y-axes.y.origin)/axes.y.scale).toPrecision(5))];
        });
        if(rows.some(([x,y],i)=>!Number.isFinite(x)||!Number.isFinite(y)||i&&x===rows[i-1][0]))return null;
        return {name:label||"계열 "+(j+1),rows,color:hue,width:parseFloat(getComputedStyle(trace).strokeWidth),markers:true,
          domain:[[axes.x.from,axes.x.to],[axes.y.from,axes.y.to]]};
      } catch {return null;}
    });
    return series.every(Boolean)?{kind:"line",library:"rendered_svg",series,xScale:"linear",yScale:"linear",domain:series[0].domain}:null;
  }

  function directPointValues(graphic) {
    const points=[];
    const selectors = "circle[aria-label],circle[data-x][data-y],rect[data-x][data-y],path[data-x][data-y],circle > title";
    for (const node of graphic.querySelectorAll(selectors)) {
      if (node.closest("defs,marker,clipPath")) continue;
      const label = node.getAttribute("aria-label") || node.textContent || "";
      const match = /^([^:\n]{1,75}):\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:\s*[%\p{L}°µμ/]{1,12})?)$/iu.exec(label.trim());
      const x = node.getAttribute("data-x") || match?.[1]?.trim();
      const y = node.getAttribute("data-y") || match?.[2];
      if (x && y && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)/.test(y)) points.push([x,y]);
    }
    if (points.length < 2 || points.length>300 || new Set(points.map(row=>row[0])).size!==points.length) return null;
    return {columns:["항목","값"],rows:points};
  }

  function buildChartSpec(root, packet) {
    const graphic = root.matches("svg,canvas") ? root : [...root.querySelectorAll("svg,canvas")].find(node => {
      const r = node.getBoundingClientRect();
      return r.width >= 140 && r.height >= 70;
    });
    if (!graphic) return null;
    const source = packet ? null : chartTable(root) || displayedChartValues(root) || directPointValues(graphic);
    if (!packet && !source) packet=measuredLine(root,graphic) || measuredMarks(root,graphic);
    if (!packet && !source) return null;
    const raw = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i;
    const shapes = [...graphic.querySelectorAll("path,polyline,circle,rect")].filter(node => !node.closest("defs"));
    const hint = [root.getAttribute("data-testid"),root.getAttribute("aria-label"),root.getAttribute("data-d-component"),graphic.getAttribute("aria-label"),root.className?.baseVal || root.className].join(" ");
    let type = (["line","bar","scatter","pie"].includes(packet?.kind) ? packet.kind : "") || (/donut|doughnut|pie|원형/i.test(hint) ? "pie"
      : /scatter|산점/i.test(hint) ? "scatter" : /bar|막대/i.test(hint) ? "bar"
      : /line|temperature|정체온도|수렴|선 그래프/i.test(hint) || shapes.some(node => node.localName === "polyline" || node.matches(".recharts-line-curve, path[data-series]"))
        ? "line" : shapes.filter(node => node.localName === "rect").length >= (source?.rows.length || Infinity) ? "bar" : "");
    if (!type) return null;
    const fromTrace = trace => ({ name:trace.name, rows:trace.rows, color:trace.color, colors:trace.colors, width:trace.width, markers:trace.markers });
    const series = packet ? packet.series.map(fromTrace) : source.columns.slice(1).map((name,j) => {
      const shape = shapes.filter(node => ["path","polyline"].includes(node.localName) && getComputedStyle(node).stroke !== "none")[j];
      const rows = source.rows.map(row => {
        const cell = String(row[j+1] ?? "");
        const value = raw.exec(cell);
        return [row[0], value ? Number(value[0]) : null, value ? cell.slice(value[0].length) : ""];
      });
      return { name, rows, color:shape ? getComputedStyle(shape).stroke : "", width:shape ? parseFloat(getComputedStyle(shape).strokeWidth) : 2, markers:true };
    });
    if (!series.length || series.length > 10 || series.some(trace => trace.rows.length < 2 || trace.rows.length > 300 ||
      !trace.rows.every(([x,y]) => (typeof x === "string" || Number.isFinite(x)) && (y === null || Number.isFinite(y)))
      || !trace.rows.some(([,y]) => y !== null))) return null;
    if (type === "pie" && (series.length !== 1 || series[0].rows.some(([,y]) => y === null || y < 0))) return null;
    const axis = (declared, values) => ["linear","log","date","category"].includes(declared) ? declared
      : values.every(Number.isFinite) ? "linear" : "category";
    return { schemaVersion:"0.5.0", visualId:crypto.randomUUID(), type, graphic, tags:packet?.tags,
      source:{type:packet ? (packet.library || "plotly_public") : source.source?.type || "accessible_display", accuracy:packet?.library==="rendered_svg" ? "coordinate" : packet || source.source ? "exact" : "shown_precision"},
      series, xType:axis(packet?.xScale, series.flatMap(trace => trace.rows.map(row => row[0]))), yType:packet?.yScale === "log" ? "log" : "linear",
      xLabel:packet?.xLabel || source?.columns[0] || "X", yLabel:packet?.yLabel || "", units:[packet?.xSuffix || "",packet?.ySuffix || ""],
      domain:packet?.domain, hole:packet?.hole || (/donut|doughnut/i.test(hint) ? .55 : 0),
      width:graphic.getBoundingClientRect().width, height:graphic.getBoundingClientRect().height };
  }

  function agrees(source, rows) {
    if (!source || rows.length !== source.rows.length || source.columns.length !== 2) return false;
    return source.rows.every((row, i) => row.every((value, j) => value === rows[i][j]
      || (typeof value === "number" && typeof rows[i][j] === "string" && String(value) === rows[i][j])));
  }

  async function fromFile(file) {
    if (file.size > 5_000_000) throw new Error("5MB 이하의 데이터 파일을 선택하세요.");
    if (/\.xlsx$/i.test(file.name)) return normalize(await globalThis.notionHybridReadXlsx(await file.arrayBuffer()), "excel");
    const text = (await file.text()).replace(/^\uFEFF/, "");
    if (/\.csv$/i.test(file.name)) return csv(text);
    if (/\.json$/i.test(file.name)) return json(text);
    throw new Error("CSV, XLSX 또는 JSON 파일을 선택하세요.");
  }

  globalThis.notionHybridDataSources = { normalize, csv, json, table, chartTable, displayedChartValues, buildChartSpec, publicCharts, calibrateAxes, agrees, fromFile };
})();

