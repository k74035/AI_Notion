const CHART_RECORDS = "editable-charts";

async function rememberCharts(page, batch, uploaded, results, dark) {
  const additions = [];
  for (const [position, block] of results.entries()) {
    const index = batch.children[position]?.nhc_asset;
    const asset = batch.assets[index];
    const visual = asset?.visual;
    const editable = visual?.chart?.capabilities?.tooltip || visual?.chart?.capabilities?.dataEditing || visual?.card || visual?.seriesCharts?.length || visual?.model || globalThis.nhcWidgets?.isInteractive(visual?.widget?.kind);
    const id = globalThis.notionHybridMarker.normalize(block.id);
    if (!id || uploaded[index]?.type !== "embed" || !editable || JSON.stringify(visual).length > 2_500_000) continue;
    additions.push([id, { id, page, dark, title: asset.title, revision: 1,
      modified: Date.now(), remoteEdited: block.last_edited_time || "", parent: block.parent, visual }]);
  }
  if (!additions.length) return;
  await changeDirectData(async () => {
    const records = await readDirectData(CHART_RECORDS) || {};
    for (const [id, record] of additions) records[id] = record;
    let bytes = 0;
    const recent = Object.entries(records).sort((a, b) => b[1].modified - a[1].modified).filter(([,record]) => (bytes += directBytes(record)) < 20_000_000).slice(0, 24);
    await writeDirectData(CHART_RECORDS, Object.fromEntries(recent));
  });
}

async function listSavedCharts() {
  const records = await readDirectData(CHART_RECORDS) || {};
  return Object.values(records).map(({ id, page, title, modified, visual }) => ({ id, page, title, modified,
    chartControls:Boolean(visual.chart || visual.seriesCharts?.length || visual.model || visual.widget),
    widgetControl:Boolean(visual.widget),
    functionControl:Boolean(visual.model?.limits) }))
    .sort((a, b) => b.modified - a.modified);
}

async function readSavedChart(id) {
  id = globalThis.notionHybridMarker.normalize(id);
  const chart = id && (await readDirectData(CHART_RECORDS))?.[id];
  if (!chart) throw new Error("이 Chrome 프로필에서 저장할 차트를 찾지 못했습니다.");
  return chart;
}

async function saveSavedChart(id, revision, rows, edited) {
  return changeDirectData(async () => {
    const record = await readSavedChart(id);
    if (record.pending) throw new Error("이전 저장의 결과를 확인하지 못했습니다. Notion 페이지에서 결과를 확인하세요.");
    if (revision !== record.revision) throw new Error("다른 곳에서 차트를 저장했습니다. 목록에서 차트를 다시 여세요.");
    let visual = { ...record.visual };
    const modified = new Date().toISOString();
    if (edited?.values && visual.model?.limits) {
      const currentValues = {};
      for (const [name,limit] of Object.entries(visual.model.limits)) {
        const value = edited.values[name];
        const min = Number(limit.min), max = Number(limit.max), step = Number(limit.step);
        if (!Number.isFinite(value) || value < min || value > max
          || (step > 0 && Math.abs((value-min)/step-Math.round((value-min)/step))>1e-7))
          throw new Error("슬라이더에 표시된 범위와 간격에 맞게 값을 입력하세요.");
        currentValues[name] = value;
      }
      visual.model = {...visual.model,currentValues};
    } else if (edited?.componentId && visual.card?.componentId === edited.componentId) {
      globalThis.notionHybridValidateCardRows(visual.card,edited.rows);
      visual.card = { ...visual.card, current:edited.rows, revision:record.revision+1, modified };
    } else if (edited?.visualId && visual.seriesCharts?.some(spec=>spec.visualId===edited.visualId)) {
      visual.seriesCharts = visual.seriesCharts.map(spec=>{
        if(spec.visualId!==edited.visualId)return spec;
        globalThis.notionHybridValidateSeriesRows(spec.series,edited.series);
        if(edited.series.flat().some(([,y]) => (spec.type==="pie" || spec.yType==="log") && (y!==null&&y<=0&&spec.yType==="log" || spec.type==="pie"&&(y===null||y<0))))
          throw new Error("차트 값이 축 범위에 맞지 않습니다.");
        return {...spec,currentRows:edited.series,revision:record.revision+1,modified};
      });
    } else if (!edited && visual.chart?.capabilities?.dataEditing) {
      globalThis.notionHybridValidateChartRows(visual.chart, rows);
      visual.chart = {...visual.chart,currentRows:rows,revision:record.revision+1,modified};
    } else throw new Error("편집 파일과 선택한 Notion 블록이 일치하지 않습니다.");
    const credential = await readDirectData("credential");
    if (!credential) throw new Error("Notion 연결을 먼저 설정하세요.");
    const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: credential.iv }, credential.key, credential.secret);
    const notion = new DirectNotion(new TextDecoder().decode(clear));
    const path = "/blocks/" + record.id;
    const block = await notion.request("GET", path);
    if (block.type !== "embed" || block.in_trash || block.archived
      || (record.parent && block.parent?.[record.parent.type] !== record.parent[record.parent.type])
      || (record.remoteEdited && block.last_edited_time !== record.remoteEdited)) {
      throw new Error("Notion에서 블록이 변경됐습니다. 내용을 확인한 뒤 필요한 경우 다시 복사하세요.");
    }
    const content = await globalThis.notionHybridBuildHtml(visual, record.dark, { compactCharts: true });
    const media = await notion.upload({ type: "html", data: new TextEncoder().encode(content) }, 0);
    const current = await notion.request("GET",path);
    if (current.last_edited_time !== block.last_edited_time || current.type !== "embed" || current.archived || current.in_trash)
      throw new Error("업로드 중 다른 곳에서 Notion 블록을 변경했습니다.");
    const records = await readDirectData(CHART_RECORDS);
    records[record.id] = { ...record, pending: true };
    await writeDirectData(CHART_RECORDS, records);
    let response;
    try {
      response = await notion.request("PATCH", path, { embed: media.embed });
      if (response.type !== "embed" || globalThis.notionHybridMarker.normalize(response.id) !== record.id) throw new Error();
      const checked = await notion.request("GET", path);
      if(checked.type !== "embed" || checked.last_edited_time !== response.last_edited_time || checked.in_trash || checked.archived) throw new Error();
    } catch (error) {
      if (!response && error.status >= 400 && error.status < 500 && ![408, 409].includes(error.status)) {
        records[record.id] = record;
        await writeDirectData(CHART_RECORDS, records);
        throw error;
      }
      throw new Error("Notion의 저장 결과를 확인하지 못했습니다. 페이지를 새로고침해 먼저 확인하세요.");
    }
    const saved = { ...record, visual, modified: Date.now(), remoteEdited: response.last_edited_time || "", revision: record.revision + 1 };
    records[record.id] = saved;
    await writeDirectData(CHART_RECORDS, records);
    return saved.revision;
  });
}

