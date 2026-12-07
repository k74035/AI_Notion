(() => {
  const request=globalThis.notionHybridRequest;
  const marker=globalThis.notionHybridMarker;
  const host=document.createElement("div");
  host.id="nhc-page-charts";
  host.setAttribute("data-notion-hybrid-control","");
  const shadow=host.attachShadow({mode:"closed"});
  const style=document.createElement("style");
  style.textContent =
    ":host{all:initial;position:fixed;right:20px;bottom:68px;z-index:2147483600;font:14px system-ui}" +
    "button,select,input{font:inherit} button{cursor:pointer} button:disabled{cursor:wait}.trigger{background:#20334a;color:white;border:1px solid #8796a8;border-radius:8px;padding:8px 12px}" +
    "dialog{box-sizing:border-box;max-width:calc(100vw - 24px);width:900px;max-height:90vh;padding:16px;border:1px solid #707782;border-radius:12px;color:CanvasText;background:Canvas;font:14px system-ui;overflow:auto}" +
    "dialog::backdrop{background:#0007} header,footer{display:flex;align-items:center;gap:8px;flex-wrap:wrap} select{flex:1;max-width:100%} [role=status]{min-height:1.4em}" +
    ".preview{min-height:40px;overflow:auto} .nhc-frozen-visual{display:block;max-width:100%;height:auto}" +
    ".nhc-tooltip{position:fixed;z-index:2;pointer-events:none;background:#20242c;color:white;padding:6px 9px;border-radius:6px;font:13px system-ui;max-width:80vw}" +
    ".nhc-data-details,.nhc-series{padding:4px}.nhc-series button,.nhc-data-details button{margin:3px}.nhc-series [aria-pressed=false]{opacity:.5}" +
    ".nhc-data-details table,.nhc-series table{border-collapse:collapse}.nhc-data-details input,.nhc-series input{max-width:12ch}.nhc-series th,.nhc-series td,.nhc-data-details td{padding:2px 5px}" +
    "[hidden]{display:none!important}";
  shadow.append(style);
  const button=(label,parent)=>{
    const node=document.createElement("button");
    node.type="button";
    node.textContent=label;
    parent.append(node);
    return node;
  };
  const trigger=button("차트 조작",shadow);
  trigger.className="trigger";
  const dialog=document.createElement("dialog");
  dialog.setAttribute("aria-label","Notion 차트 조작");
  const header=document.createElement("header"), footer=document.createElement("footer");
  const choice=document.createElement("select");
  choice.setAttribute("aria-label","이 페이지의 차트");
  header.append(choice);
  const close=button("닫기",header);
  const preview=document.createElement("div");
  preview.className="preview";
  const status=document.createElement("p");
  status.setAttribute("role","status");
  const component=document.createElement("select");
  component.setAttribute("aria-label","저장할 차트 데이터");
  component.hidden=true;
  footer.append(component);
  const save=button("Notion에 저장",footer);
  save.hidden=true;
  dialog.append(header,status,preview,footer);
  shadow.append(dialog);

  let page,charts=[],revision,editors=[],sequence=0;
  const plotButtons=new Map();
  function clear() {
    preview.replaceChildren();
    editors=[];
    save.hidden=component.hidden=true;
  }
  function mount(model) {
    // The HTML is produced from the extension's locally saved, allowlisted
    // visual model. Copy only inert data and markup and attach packaged events.
    const raw=document.createElement("template");
    raw.innerHTML=model.html;
    const pageView=raw.content;
    const modelIds=new Set(["nhc-data-chart","nhc-series-charts","nhc-visual-model","nhc-widget-model"]);
    for(const node of pageView.querySelectorAll("script")){
      if(node.type!=="application/json"||!modelIds.has(node.id))node.remove();
    }
    for(const node of pageView.querySelectorAll("base,link,meta,iframe,object,embed,template,audio,video"))node.remove();
    for(const form of pageView.querySelectorAll("form")){
      const group=document.createElement("div");
      group.style.cssText=form.style.cssText;
      group.append(...form.childNodes);
      form.replaceWith(group);
    }
    for(const node of pageView.querySelectorAll("*")){
      for(const attr of [...node.attributes]){
        const value=attr.value.trim();
        if(/^on/i.test(attr.name) || ["srcset","srcdoc","autofocus","action","formaction"].includes(attr.name)
          || (["href","xlink:href"].includes(attr.name) && !/^#[\w.:-]+$/.test(value))
          || (attr.name==="src" && !/^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,/i.test(value)))node.removeAttribute(attr.name);
      }
    }
    for(const node of pageView.querySelectorAll("style")){
      if(/@import|url\(\s*['"]?(?!#|data:)/i.test(node.textContent))node.remove();
    }
    preview.style.setProperty("--nhc-ambient",model.theme?.dark ? "#171717" : "#fff");
    preview.style.background=model.theme?.dark ? "#171717" : "#fff";
    preview.style.color=model.theme?.dark ? "#f1f1f1" : "#171717";
    preview.replaceChildren(pageView);
    globalThis.nhcWidgets.run(preview);
    const formula=globalThis.nhcRunFormula(preview);
    const chart=globalThis.runChart(globalThis.notionHybridValidateChartRows,preview);
    const series=globalThis.runSeriesCharts(globalThis.notionHybridValidateSeriesRows,preview) || [];
    globalThis.wireTooltips(preview);
    editors = [...(formula ? [{name:"함수 계수",read:formula}] : []), ...(chart ? [{name:"차트 데이터",read:chart}] : []), ...series];
    component.replaceChildren(...editors.map((entry,i)=>new Option(entry.name,String(i))));
    save.hidden=!editors.length;
    component.hidden=editors.length<2;
    revision=model.revision;
    save.disabled=Boolean(model.pending);
    status.textContent=model.pending ? "이전 저장 결과를 Notion 페이지에서 확인하세요." : "";
  }
  async function openChart() {
    const stamp=++sequence;
    clear();
    if (!choice.value) return;
    status.textContent="차트 데이터를 불러오는 중입니다.";
    try {
      const model=await request("NHC_PAGE_CHART_OPEN",{id:choice.value});
      if(stamp===sequence && dialog.open) mount(model);
    } catch(error) { if(stamp===sequence) status.textContent=error.message; }
  }
  async function refresh() {
    const current=marker.pageId(new URL(location.href));
    const changed=current!==page;
    page=current;
    if (changed) {
      charts=[];
      for(const button of plotButtons.values())button.remove();
      plotButtons.clear();
      if(dialog.open)dialog.close();
      clear();
      host.remove();
    }
    if (!current) return;
    try {
      const result=await request("NHC_PAGE_CHARTS");
      if(page!==current || marker.pageId(new URL(location.href))!==current)return;
      charts=result.charts;
      if(charts.length && !host.isConnected) document.documentElement?.append(host);
      if(!charts.length && !dialog.open)host.remove();
      placePlotButtons();
    } catch { /* The standard Notion page remains usable when the extension is unavailable. */ }
  }
  function startEditor(id){
    choice.replaceChildren(...charts.map((chart,i)=>new Option(chart.title==="시각화" ? "차트 "+(i+1) : chart.title,chart.id)));
    if(id)choice.value=id;
    if(!dialog.open)dialog.showModal();
    void openChart();
  }
  function placePlotButtons(){
    for(const plot of charts.filter(chart=>chart.functionControl || chart.widgetControl)){
      const normal=marker.normalize(plot.id);
      if(!normal)continue;
      const block=document.querySelector('[data-block-id="'+normal+'"],[data-block-id="'+normal.replaceAll("-","")+'"]');
      if(!block || plotButtons.get(normal)?.parentElement===block)continue;
      plotButtons.get(normal)?.remove();
      const launch=button(plot.widgetControl ? "컴포넌트 조작" : "Interactive Plot 조작",block);
      launch.setAttribute("data-notion-hybrid-control","");
      launch.setAttribute("contenteditable","false");
      launch.style.cssText="display:block;margin:6px 0;cursor:pointer;color:inherit;background:transparent;border:1px solid currentColor;border-radius:6px;padding:3px 8px";
      launch.addEventListener("click",event=>{event.stopPropagation();startEditor(normal);});
      plotButtons.set(normal,launch);
    }
  }
  trigger.addEventListener("click",()=>startEditor());
  close.addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>{sequence++;clear();});
  choice.addEventListener("change",()=>void openChart());
  save.addEventListener("click",async()=>{
    const editor=editors[Number(component.value)];
    if(!editor || save.disabled || !choice.value)return;
    const stamp=sequence;
    save.disabled=choice.disabled=component.disabled=true;
    status.textContent="기존 Notion 블록에 저장 중입니다.";
    try {
      const response=await request("NHC_PAGE_CHART_SAVE",{id:choice.value,revision,...editor.read()});
      if(stamp===sequence){
        revision=response.revision;
        status.textContent="저장했습니다. 본문의 HTML도 페이지를 새로고침하면 갱신됩니다.";
      }
    } catch(error) { if(stamp===sequence)status.textContent=error.message; }
    finally { choice.disabled=save.disabled=component.disabled=false; }
  });
  globalThis.nhcRefreshInlineCharts=()=>void refresh();
  globalThis.addEventListener("popstate",()=>void refresh());
  globalThis.setInterval(()=>{
    if(marker.pageId(new URL(location.href))!==page)void refresh();
    else if(charts.some(chart=>chart.functionControl || chart.widgetControl))placePlotButtons();
  },1600);
  void refresh();
})();
