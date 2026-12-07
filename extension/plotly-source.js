(() => {
  const POINTS = "g.barlayer .point > path, g.scatterlayer .points path.point, g.pielayer .slice path.surface";
  const cell = (x) => Number.isFinite(x) || typeof x === "string" && x.length <= 100;
  const array = (value) => Array.isArray(value) || ArrayBuffer.isView(value) ? Array.from(value) : [];
  document.addEventListener("nhc-v41-read-plotly", (event) => {
    const plot = event.target;
    if (!(plot instanceof Element) || !plot.matches(".js-plotly-plot") || !Array.isArray(plot.data)) return;
    const traces = plot.data.filter((trace) => trace.visible !== false && trace.visible !== "legendonly");
    const layout = plot.layout || {};
    const short = text => typeof text === "string" ? text.slice(0, 120) : "";
    const kinds = new Set(traces.map(trace => trace.type || "scatter"));
    if (traces.length && traces.length <= 10 && kinds.size === 1 && ["bar","scatter","pie"].includes([...kinds][0])
      && !["stack","relative","overlay"].includes(layout.barmode) && traces.every(t => !t.transforms?.length && (!t.xaxis || t.xaxis === "x")
        && (!t.yaxis || t.yaxis === "y") && t.orientation !== "h")) {
      const builtin = [...kinds][0];
      const series = traces.map(trace => {
        const xs = array(builtin === "pie" ? trace.labels : trace.x);
        const ys = array(builtin === "pie" ? trace.values : trace.y);
        if (xs.length < 2 || xs.length > 300 || xs.length !== ys.length || !xs.every(cell) || !ys.every(y => y === null || Number.isFinite(y))) return null;
        return { name:short(trace.name), rows:xs.map((x,i) => [x,ys[i]]),
          color:short(trace.line?.color || trace.marker?.color), colors:array(trace.marker?.colors).slice(0,300).map(short),
          width:Number(trace.line?.width)||2, markers:trace.mode?.includes("markers") };
      });
      if (series.every(Boolean)) plot.setAttribute("data-nhc-series", JSON.stringify({
        kind:builtin === "scatter" && traces.some(t => t.mode?.includes("lines") || !t.mode) ? "line" : builtin,
        series, xLabel:short(layout.xaxis?.title?.text || layout.xaxis?.title), yLabel:short(layout.yaxis?.title?.text || layout.yaxis?.title),
        xScale:short(layout.xaxis?.type), yScale:short(layout.yaxis?.type), xSuffix:short(layout.xaxis?.ticksuffix), ySuffix:short(layout.yaxis?.ticksuffix),
        domain:[layout.xaxis?.range,layout.yaxis?.range], hole:Number(traces[0].hole || 0)
      }));
    }
    const trace = traces.length === 1 ? traces[0] : null;
    const kind = trace?.type || "scatter";
    if (!trace || !["bar", "scatter", "pie"].includes(kind) || trace.transforms?.length) return;
    const xs = array(kind === "pie" ? trace.labels : trace.x);
    const ys = array(kind === "pie" ? trace.values : trace.y);
    if (xs.length < 2 || xs.length > 300 || xs.length !== ys.length || !xs.every(cell) || !ys.every(cell)) return;
    const markNodes = Array.from(plot.querySelectorAll(POINTS));
    const lines = Array.from(plot.querySelectorAll("g.scatterlayer path.js-line"));
    if ((!markNodes.length && lines.length !== 1) || (markNodes.length && markNodes.length !== xs.length) || lines.length > 1) return;
    const indices = [];
    const sectors = [];
    for (const [index, mark] of markNodes.entries()) {
      const binding = mark.__data__ ?? mark.parentElement?.__data__;
      const at = kind === "pie" ? xs.indexOf(binding?.label) : binding?.i ?? index;
      if (!Number.isInteger(at) || at < 0 || at >= xs.length || indices.includes(at)) return;
      indices.push(at);
      if (kind === "pie") {
        if (ys[at] !== binding?.v) return;
        sectors.push([binding.cxFinal, binding.cyFinal, ...(binding.px0 || [])]);
      }
    }
    const packet = {
      kind, rows: xs.map((x, i) => [x, ys[i]]), indices, sectors, name: short(trace.name),
      xLabel: short(layout.xaxis?.title?.text || layout.xaxis?.title), yLabel: short(layout.yaxis?.title?.text || layout.yaxis?.title),
      xScale: short(layout.xaxis?.type), yScale: short(layout.yaxis?.type),
      xSuffix: short(layout.xaxis?.ticksuffix), ySuffix: short(layout.yaxis?.ticksuffix),
      horizontal: trace.orientation === "h", hole: Number(trace.hole || 0),
      base: trace.base != null, pieText: trace.textinfo !== "none",
      complex: Boolean(trace.xaxis && trace.xaxis !== "x" || trace.yaxis && trace.yaxis !== "y"
        || ["stack", "relative"].includes(layout.barmode) || trace.line?.shape && trace.line.shape !== "linear")
    };
    plot.setAttribute("data-nhc-v41-plot-points", JSON.stringify(packet));
  });
})();



// Use the documented chart registries when a widget exposes these libraries.
// Only bounded labels and numbers cross into the extension's isolated world.
(() => {
  const kinds = {line:"line",bar:"bar",scatter:"scatter",pie:"pie",doughnut:"pie"};
  const short = text => typeof text==="string" ? text.slice(0,120) : "";
  const axis = value => ({time:"date",timeseries:"date",logarithmic:"log",value:"linear"})[value] || short(value);
  function readRows(data, labels, type) {
    if (!Array.isArray(data) || data.length<2 || data.length>300) return null;
    const rows = data.map((value,i)=>{
      if (Array.isArray(value)) return value.length===2 ? value : null;
      if (value && typeof value==="object") {
        if (typeof value.name==="string" && (Number.isFinite(value.value) || value.value===null)) return [value.name,value.value];
        if (Object.hasOwn(value,"x") && Object.hasOwn(value,"y")) return [value.x,value.y];
        return null;
      }
      const x = labels?.[i] ?? (type==="pie" ? null : i);
      return [x,value];
    });
    return rows.every(row=>row && (Number.isFinite(row[0]) || typeof row[0]==="string" && row[0].length<=120)
      && (row[1]===null || Number.isFinite(row[1]))) ? rows : null;
  }

  function chartJs(node) {
    if (!(node instanceof HTMLCanvasElement) || typeof window.Chart?.getChart!=="function") return null;
    const instance=window.Chart.getChart(node);
    if (!instance || instance.canvas!==node) return null;
    const type=instance.config?.type;
    const kind=kinds[type];
    const tracks=instance.data?.datasets;
    if(!kind||!Array.isArray(tracks)||tracks.length<1||tracks.length>10||
      tracks.some(track=>track.type&&track.type!==type)||instance.options?.indexAxis==="y"
      || instance.options?.scales?.x?.stacked || instance.options?.scales?.y?.stacked)return null;
    const series=tracks.map(track=>{
      const rows=readRows(track.data,instance.data.labels,kind);
      return rows&&{rows,name:short(track.label),color:short(Array.isArray(track.backgroundColor)?track.backgroundColor[0]:track.borderColor||track.backgroundColor),
        colors:Array.isArray(track.backgroundColor)?track.backgroundColor.slice(0,300).map(short):[],width:Number(track.borderWidth)||2,markers:true};
    });
    return series.every(Boolean)?{kind,series,library:"chartjs_public",hole:type==="doughnut"?.55:0,
      xScale:axis(instance.scales?.x?.type),yScale:axis(instance.scales?.y?.type),
      xLabel:short(instance.scales?.x?.options?.title?.text),yLabel:short(instance.scales?.y?.options?.title?.text)}:null;
  }

  function eCharts(node) {
    if (!node.hasAttribute("_echarts_instance_") || typeof window.echarts?.getInstanceByDom!=="function") return null;
    const instance=window.echarts.getInstanceByDom(node);
    if (!instance || instance.getDom()!==node) return null;
    const options=instance.getOption(), tracks=options?.series, x=options?.xAxis?.[0],y=options?.yAxis?.[0];
    const kind=kinds[tracks?.[0]?.type];
    if(!kind||!Array.isArray(tracks)||tracks.length<1||tracks.length>10||
      tracks.some(track=>kinds[track.type]!==kind||track.stack||track.xAxisIndex||track.yAxisIndex))return null;
    const series=tracks.map(track=>{
      const rows=readRows(track.data,x?.data,kind);
      return rows&&{rows,name:short(track.name),color:short(track.lineStyle?.color || track.itemStyle?.color),width:Number(track.lineStyle?.width)||2,markers:track.showSymbol!==false};
    });
    return series.every(Boolean)?{kind,series,library:"echarts_public",xScale:axis(x?.type),yScale:axis(y?.type),xLabel:short(x?.name),yLabel:short(y?.name)}:null;
  }

  document.addEventListener("nhc-read-public-chart",event=>{
    const node=event.target;
    if (!(node instanceof Element)) return;
    try {
      const packet=chartJs(node)||eCharts(node);
      if(packet)node.setAttribute("data-nhc-public-chart",JSON.stringify(packet));
    } catch { /* Keep the original display when there is no verified chart data. */ }
  });
})();
