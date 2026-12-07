(() => {
  const request = globalThis.notionHybridRequest;
  const section = document.querySelector("#saved-charts");
  const select = section.querySelector("select");
  const form = section.querySelector("form");
  const status = section.querySelector("[role=status]");
  const table = form.querySelector("table");
  let active;
  let fields = [];
  let collectEdited = null, resetEdited = null;
  const visualEditor = form.querySelector("[data-visual-editor]");

  async function list() {
    try {
      const result = await request("NHC_CHART_LIST");
      select.replaceChildren(new Option("Notion에 붙여넣은 블록 선택", ""));
      for (const chart of result.charts) {
        select.add(new Option(chart.title + " · " + new Date(chart.modified).toLocaleString(), chart.id));
      }
      status.textContent = result.charts.length ? "" : "편집 가능한 차트나 카드를 붙여넣으면 여기에 표시됩니다.";
    } catch (error) { status.textContent = error.message; }
  }

  async function open() {
    form.hidden = true;
    if (!select.value) return;
    try {
      const response = await request("NHC_CHART_OPEN", { id: select.value });
      active = response.chart;
      collectEdited = resetEdited = null;
      visualEditor.hidden = Boolean(active.columns);
      table.hidden = !active.columns;
      if (!active.columns) {
        renderVisualEditor();
        form.hidden = false;
        status.textContent = active.pending ? "이전 저장 결과를 확인하려면 Notion 페이지를 새로고침하세요." : "";
        return;
      }
      const top = table.createTHead();
      top.replaceChildren();
      const labels = top.insertRow();
      for (const column of active.columns) {
        const heading = document.createElement("th");
        heading.scope = "col";
        heading.textContent = column;
        labels.append(heading);
      }
      const body = table.tBodies[0];
      body.replaceChildren();
      fields = active.rows.map((row, index) => row.map((value, column) => {
        const line = column === 0 ? body.insertRow() : body.rows[index];
        const cell = line.insertCell();
        if (!active.edits[column]) {
          cell.textContent = value;
          return value;
        }
        const input = document.createElement("input");
        input.type = active.edits[column] === "category" ? "text" : "number";
        input.step = "any";
        input.required = true;
        input.value = value;
        input.setAttribute("aria-label", active.columns[column] + " " + (index + 1));
        cell.append(input);
        return input;
      }));
      form.hidden = false;
      status.textContent = active.pending ? "이전 저장 결과를 확인하려면 Notion 페이지를 새로고침하세요." : "";
    } catch (error) { status.textContent = error.message; }
  }

  function renderVisualEditor() {
    visualEditor.replaceChildren();
    const card = active.card;
    const model = active.functionModel;
    const charts = active.series || [];
    const choice = document.createElement("select");
    choice.setAttribute("aria-label","편집할 구성요소");
    if(card)choice.add(new Option("카드","card"));
    if(model)choice.add(new Option("함수 계수","function"));
    for(const [i,chart] of charts.entries())choice.add(new Option(chart.yLabel||"차트 "+(i+1),String(i)));
    visualEditor.append(choice);
    const content=document.createElement("div");
    visualEditor.append(content);
    const copy=source=>JSON.parse(JSON.stringify(source));
    const button=(parent,text,action)=>{
      const el=document.createElement("button");el.type="button";el.textContent=text;el.onclick=action;parent.append(el);return el;
    };
    choice.onchange=()=>{
      content.replaceChildren();
      if(choice.value==="function"){
        const entries = Object.entries(model.limits).map(([name,limit])=>{
          const label=document.createElement("label");label.textContent=name+" ";
          const input=document.createElement("input");
          input.type="number";input.min=limit.min;input.max=limit.max;input.step=limit.step;input.required=true;
          input.value=model.saved?.[name] ?? model.base[name];
          label.append(input);content.append(label);return [name,input];
        });
        collectEdited=()=>({values:Object.fromEntries(entries.map(([name,input])=>[name,input.valueAsNumber]))});
        resetEdited=()=>entries.forEach(([name,input])=>{input.value=model.base[name];});
      }else if(choice.value==="card"){
        let rows=copy(card.current||card.original);
        const templates=new Map(card.fields.map(row=>[row.id,row]));
        const grid=document.createElement("div");content.append(grid);
        const update=()=>{
          grid.replaceChildren();
          for(const [i,row] of rows.entries()){
            const section=document.createElement("fieldset");
            const title=document.createElement("legend");
            title.textContent="단계 "+(i+1);section.append(title);
            for(const [j,field] of row.fields.entries()){
              const label=document.createElement("label");
              label.textContent=templates.get(row.template).fields[j].type+" ";
              const area=document.createElement("textarea");
              area.value=field.text;area.rows=2;area.maxLength=12000;
              area.oninput=()=>{field.text=area.value;};
              label.append(area);section.append(label,document.createElement("br"));
            }
            if(card.editableRows){
              for(const [label,delta] of [["위로",-1],["아래로",1]])button(section,label,()=>{
                [rows[i],rows[i+delta]]=[rows[i+delta],rows[i]];update();
              }).disabled=!rows[i+delta];
              button(section,"단계 삭제",()=>{rows.splice(i,1);update();}).disabled=rows.length<=1;
            }
            grid.append(section);
          }
        };
        if(card.editableRows)button(content,"단계 추가",()=>{
          if(rows.length>=50)return;
          const row=copy(rows.at(-1));row.id="new-"+crypto.randomUUID();
          row.fields.forEach(field=>{field.text="";});rows.push(row);update();
        });
        const load=document.createElement("input");load.type="file";load.accept=".json,application/json";
        load.setAttribute("aria-label","카드 편집 JSON 불러오기");
        load.onchange=async()=>{
          try{
            const file=load.files[0];
            if(!file||file.size>2_500_000)throw new Error("카드 JSON 파일 크기를 확인하세요.");
            const packet=JSON.parse(await file.text());
            if(packet.componentId!==card.componentId || !Array.isArray(packet.rows) || packet.rows.length<1 || packet.rows.length>50
              || packet.rows.some(row=>!templates.has(row.template)||!Array.isArray(row.fields)
                || row.fields.length!==templates.get(row.template).fields.length || row.fields.some(field=>typeof field.text!=="string")))
              throw new Error("선택한 카드에 맞는 편집 파일을 불러오세요.");
            rows=packet.rows;update();status.textContent="편집 데이터를 불러왔습니다.";
          }catch(error){status.textContent=error.message;}
        };
        content.append(load);
        collectEdited=()=>({componentId:card.componentId,rows});
        resetEdited=()=>{rows=copy(card.original);update();};
        update();
      }else{
        const spec=charts[Number(choice.value)];
        if(!spec)return;
        const original=spec.series.map(trace=>trace.rows.map(([x,y,u])=>[x,y,u||""]));
        const rows=copy(spec.currentRows||original);
        const inputs=[];
        for(const [j,trace] of rows.entries()){
          const title=document.createElement("h3");title.textContent=spec.series[j].name||"계열 "+(j+1);content.append(title);
          const fields=trace.map(([x,y,u])=>{
            const label=document.createElement("label");label.textContent=x+" ";
            const input=document.createElement("input");input.type="number";input.step="any";input.value=y??"";
            label.append(input,document.createTextNode(u));content.append(label,document.createElement("br"));return input;
          });
          inputs.push(fields);
        }
        collectEdited=()=>({visualId:spec.visualId,series:original.map((trace,j)=>trace.map(([x,,u],i)=>[x,inputs[j][i].value===""?null:inputs[j][i].valueAsNumber,u]))});
        resetEdited=()=>original.forEach((trace,j)=>trace.forEach(([,y],i)=>{inputs[j][i].value=y??"";}));
      }
    };
    choice.onchange();
  }

  select.addEventListener("change", () => void open());
  form.querySelector("[data-reset]").addEventListener("click", () => {
    if (resetEdited) { resetEdited(); return; }
    fields.forEach((pair, i) => pair.forEach((input, j) => {
      if (input instanceof HTMLInputElement) input.value = active.original[i][j];
    }));
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!active) return;
    const button = form.querySelector('[type="submit"]');
    button.disabled = select.disabled = true;
    status.textContent = "기존 Notion HTML 블록에 저장하고 있습니다.";
    try {
      const rows = fields.map((pair) => pair.map((entry) => entry instanceof HTMLInputElement ? (entry.type === "text" ? entry.value.trim() : entry.valueAsNumber) : entry));
      const edited = collectEdited?.();
      const result = await request("NHC_CHART_SAVE", { id: active.id, revision: active.revision, rows, edited });
      active.revision = result.revision;
      status.textContent = "기존 Notion 블록에 저장했습니다. Notion 페이지를 새로고침하면 변경값이 표시됩니다.";
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = select.disabled = false; }
  });
  void list();
})();

