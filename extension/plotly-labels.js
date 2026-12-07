(() => {
  const POINTS = "g.barlayer .point > path, g.scatterlayer .points path.point, g.pielayer .slice path.surface";
  const ATTRIBUTE = "data-nhc-v41-plot-points";
  const decimal = "([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?)";
  const rect = new RegExp("^M" + decimal + "," + decimal + "V" + decimal + "H" + decimal + "V" + decimal + "Z$", "i");
  const move = new RegExp("^translate\\(" + decimal + "[ ,]+" + decimal + "\\)$", "i");
  const pair = new RegExp("[ML]" + decimal + "," + decimal, "ig");

  function scale(values, pixels, type, limit) {
    if (!["", "linear", "log"].includes(type) || !values.every(Number.isFinite) || !pixels.every(Number.isFinite)) return null;
    const log = type === "log";
    if (log && values.some((value) => value <= 0)) return null;
    const axis = values.map((value) => log ? Math.log10(value) : value);
    const lo = axis.indexOf(Math.min(...axis));
    const hi = axis.indexOf(Math.max(...axis));
    if (lo === hi) return null;
    const step = (pixels[hi] - pixels[lo]) / (axis[hi] - axis[lo]);
    const origin = pixels[lo] - step * axis[lo];
    if (!Number.isFinite(step) || !step || axis.some((value, i) => Math.abs(origin + step * value - pixels[i]) > .2)) return null;
    return { step, origin, log, bottom: 0, top: limit || Math.max(...pixels) };
  }

  function label(packet, pair) {
    const name = packet.name ? packet.name + " · " : "";
    return packet.kind === "pie" ? name + pair[0] + ": " + pair[1]
      : name + (packet.xLabel || "x") + ": " + pair[0] + packet.xSuffix + " · "
        + (packet.yLabel || "y") + ": " + pair[1] + packet.ySuffix;
  }

  function existingPlotly(root) {
    const labels = new Map();
    const candidates = [], reconstructed = [];
    const plots = root.matches(".js-plotly-plot") ? [root] : [...root.querySelectorAll(".js-plotly-plot")];
    for (const plot of plots.slice(0, 4)) {
      plot.removeAttribute(ATTRIBUTE);
      try {
        plot.dispatchEvent(new Event("nhc-v41-read-plotly", { bubbles: true, composed: true }));
        const series = plot.getAttribute("data-nhc-series");
        if (series && series.length < 160_000) reconstructed.push({ plot, packet:JSON.parse(series) });
        const raw = plot.getAttribute(ATTRIBUTE);
        if (!raw || raw.length > 150_000) continue;
        const packet = JSON.parse(raw);
        const marks = [...plot.querySelectorAll(POINTS)];
        if (!Array.isArray(packet.rows) || packet.rows.length > 300 || marks.length !== packet.indices?.length
          || !packet.rows.every((entry) => Array.isArray(entry) && entry.length === 2)) continue;
        for (const [index, mark] of marks.entries()) {
          if (packet.rows[packet.indices[index]]) labels.set(mark, label(packet, packet.rows[packet.indices[index]]));
        }
        candidates.push({ plot, marks, packet });
      } catch {
        // The rendered chart still has its original labels.
      } finally { plot.removeAttribute(ATTRIBUTE); plot.removeAttribute("data-nhc-series"); }
    }
    return { labels, candidates, reconstructed };
  }

  function bind(candidate, visualRoot) {
    const {plot, marks, packet} = candidate;
    const { kind, rows, indices } = packet;
    const keyNodes = new Map();
    const key = (node) => {
      const value = "point-" + keyNodes.size;
      keyNodes.set(node, value);
      return value;
    };
    const keys = marks.map(key);
    const tables = globalThis.notionHybridDataSources;
    const own = globalThis.notionHybridChartFiles?.get(visualRoot);
    const linked = tables.chartTable(visualRoot);
    const loose = [...visualRoot.querySelectorAll("table")].map((table) => tables.table(table, "visible_table")).find((value) => tables.agrees(value, rows));
    const verified = [linked, own, loose].find((table) => tables.agrees(table, rows));
    const headings = verified?.columns || (kind === "pie" ? ["범주", "값"] : [packet.xLabel || "X", packet.yLabel || "Y"]);
    const source = { type: verified?.source.type || "plotly_public", accuracy: "exact", verified: true };
    const chart = {
      schemaVersion: "0.4.1", visualId: crypto.randomUUID(), type: kind, source,
      rows, columns: headings, name: packet.name, xSuffix: packet.xSuffix, ySuffix: packet.ySuffix,
      marks: keys, order: indices, edits: [false, false], capabilities: { tooltip: keys.length > 0, dataEditing: false }
    };
    if (!packet.complex) {
      const clip = plot.querySelector("clipPath.plotclip > rect");
      const width = Number(clip?.getAttribute("width"));
      const height = Number(clip?.getAttribute("height"));
      if (kind === "bar" && !packet.horizontal && !packet.base && height > 0 && packet.yScale !== "log") {
        const boxes = marks.map((mark) => rect.exec(mark.getAttribute("d") || "")?.slice(1).map(Number));
        if (boxes.every((box) => box && box[1] === box[4])) {
          const baseline = boxes[0][1];
          const ys = indices.map((index) => rows[index][1]);
          const pixels = boxes.map((box) => box[2]);
          const projected = scale([0, ...ys], [baseline, ...pixels], "", height);
          if (projected && boxes.every((box) => Math.abs(box[1] - baseline) <= .2)) {
            chart.geometry = { boxes, y: projected };
            chart.edits[1] = true;
          }
        }
      } else if (kind === "scatter" && width > 0 && height > 0) {
        const line = plot.querySelector("g.scatterlayer path.js-line");
        const path = line?.getAttribute("d") || "";
        const points = line ? [...path.matchAll(pair)].map((hit) => [Number(hit[1]), Number(hit[2])]) : [];
        if (line && (points.length !== rows.length || path.replace(pair, "").trim() || (path.match(/M/g) || []).length !== 1)) return { keyNodes, chart };
        const coords = line ? points : Array(rows.length);
        const offsets = marks.map((mark) => move.exec(mark.getAttribute("transform") || "")?.slice(1).map(Number));
        if (!offsets.every(Boolean)) return { keyNodes, chart };
        for (const [mark, i] of indices.entries()) {
          if (!line) coords[i] = offsets[mark];
          else if (offsets[mark].some((value, axis) => Math.abs(value - coords[i][axis]) > .2)) return { keyNodes, chart };
        }
        if (coords.length === rows.length && coords.every(Boolean)) {
          const x = scale(rows.map((entry) => entry[0]), coords.map((entry) => entry[0]), packet.xScale, width);
          const y = scale(rows.map((entry) => entry[1]), coords.map((entry) => entry[1]), packet.yScale, height);
          if (x || y || line) {
            chart.geometry = { coords, x, y, line: line ? key(line) : null };
            chart.edits = [Boolean(x), Boolean(y)];
            chart.capabilities.tooltip ||= Boolean(line);
          }
        }
      } else if (kind === "pie" && !packet.pieText && packet.sectors.length === rows.length && packet.sectors.every((s) => s.length === 4 && s.every(Number.isFinite))
        && rows.every((entry) => Number.isFinite(entry[1]) && entry[1] > 0) && packet.hole >= 0 && packet.hole < 1) {
        const [cx, cy, x, y] = packet.sectors[0];
        const radius = Math.hypot(x, y);
        const start = Math.atan2(y, x);
        const circle = 2 * Math.PI;
        const offsets = packet.sectors.map((s) => (Math.atan2(s[3], s[2]) - start + circle) % circle);
        const sorted = offsets.map((a, i) => ({ a, i })).sort((a, b) => a.a - b.a);
        const total = rows.reduce((sum, row) => sum + row[1], 0);
        let angle = 0;
        if (radius > 0 && packet.sectors.every((s) => Math.abs(s[0] - cx) < .1 && Math.abs(s[1] - cy) < .1
          && Math.abs(Math.hypot(s[2], s[3]) - radius) < .2) && sorted.every(({ a, i }) => {
          const matches = Math.abs(a - angle) < .015;
          angle += rows[indices[i]][1] * circle / total;
          return matches;
        })) {
          chart.geometry = { cx, cy, radius, start, hole: packet.hole, turn: sorted.map((item) => item.i) };
          chart.edits[1] = true;
        }
      }
    }
    if (chart.geometry && !chart.edits[0] && rows.every(([name]) => typeof name === "string")
      && new Set(rows.map(([name]) => name)).size === rows.length) {
      const selector = kind === "pie" ? "g.legend text.legendtext" : "g.xtick text";
      const axisLabels = [...plot.querySelectorAll(selector)].filter((node) => !node.children.length);
      const mapped = rows.map(([name]) => axisLabels.filter((node) => node.textContent === name));
      if (mapped.every((matches) => matches.length === 1)) {
        chart.categories = mapped.map(([node]) => key(node));
        chart.edits[0] = "category";
      }
    }
    chart.capabilities.dataEditing = chart.edits.some(Boolean);
    return { keyNodes, chart };
  }

  globalThis.notionHybridPlotly = { existingPlotly, bind, scale };
})();

