function validateCardRows(spec, rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50 || new Set(rows.map(row=>row.id)).size !== rows.length)
    throw new Error("단계 개수나 ID가 올바르지 않습니다.");
  const templates = new Map(spec.fields.map(row => [row.id,row]));
  if (!spec.editableRows && rows.some((row,i)=>row.id!==spec.original[i]?.id) || !spec.editableRows && rows.length!==spec.original.length)
    throw new Error("내부 차트가 있는 카드는 기존 행 순서를 유지해야 합니다.");
  for (const row of rows) {
    const template = templates.get(row.template);
    if (typeof row.id !== "string" || !/^[a-z0-9-]{1,64}$/.test(row.id) || !template || row.fields?.length !== template.fields.length ||
      row.fields.some((field,i) => field.key!==template.fields[i].key || typeof field.text!=="string" || field.text.length>12000))
      throw new Error("편집한 카드의 내용이 올바르지 않습니다.");
  }
}

function runCards(validate) {
  const data = document.getElementById("nhc-card-model");
  if (!data) return;
  const spec = JSON.parse(data.textContent);
  const group = document.querySelector("[data-nhc-card-group]");
  const elements = [...group.children].filter(node=>node.hasAttribute("data-nhc-card-row"));
  const first = elements[0];
  if (!first || elements.length !== spec.original.length) return;
  const anchor = document.createComment("cards");
  first.before(anchor);
  const known = new Map(spec.fields.map(row=>[row.id,row]));
  const templates = new Map(elements.map((node,i)=>[spec.original[i].id,node.cloneNode(true)]));
  const links = [...group.children].filter(node=>node.hasAttribute("data-nhc-card-link"));
  const cloneRows = source=>JSON.parse(JSON.stringify(source));
  let rows = cloneRows(spec.current || spec.original);
  const make = (tag,text,parent) => {
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    parent.append(node);
    return node;
  };
  const actions=document.createElement("div");
  actions.className="nhc-card-actions";
  group.after(actions);
  const toggle=make("button","카드 편집",actions);
  const detail=make("div",undefined,actions);
  detail.hidden=true;
  const fields=make("div",undefined,detail);
  const status=make("p",undefined,detail);
  status.setAttribute("role","status");
  function connector(i) {
    const source = links[i] || links[0];
    if (!source) return null;
    const link=source.cloneNode(true);
    const prefix="nhc-link-"+i+"-";
    for (const node of [link,...link.querySelectorAll("[id]")]) if(node.id)node.id=prefix+node.id;
    for (const node of [link,...link.querySelectorAll("*")]) for(const attr of [...node.attributes]){
      if(attr.name==="id")continue;
      const value=attr.value.replace(/url\(#([\w.:-]+)\)/g,(_,name)=>"url(#"+prefix+name+")");
      if(value!==attr.value)node.setAttribute(attr.name,value);
    }
    return link;
  }
  let drawn=[...elements,...links];
  function render() {
    if (spec.editableRows) {
      for (const node of drawn) node.remove();
      drawn=[];
    }
    rows.forEach((row,i)=>{
      const node=spec.editableRows?templates.get(row.template).cloneNode(true):elements[i];
      for(const field of row.fields){
        const target=[...node.querySelectorAll("[data-nhc-card-field]")].find(el=>el.dataset.nhcCardField===field.key);
        if(target&&target.textContent.trim()!==field.text){
          target.textContent=field.text;target.style.height="auto";target.style.whiteSpace="pre-wrap";target.style.overflowWrap="anywhere";
          target.style.maxHeight="none";
          for(let parent=target.parentElement;parent&&node.contains(parent);parent=parent.parentElement){parent.style.height="auto";parent.style.maxHeight="none";}
        }
      }
      const number=node.querySelector("[data-nhc-card-number]");
      if(spec.numbered&&number){
        const old=known.get(row.template).number;
        number.textContent=String(i+1).padStart(old.replace(".","").length,"0")+(old.endsWith(".")?".":"");
      }
      if(spec.editableRows){
        const link=i<rows.length-1?connector(i):null;
        drawn.push(node);if(link)drawn.push(link);
      }
    });
    if(spec.editableRows)anchor.after(...drawn);
  }
  function editor() {
    fields.replaceChildren();
    rows.forEach((row,i)=>{
      const section=make("fieldset",undefined,fields);
      make("legend","단계 "+(i+1),section);
      const template=known.get(row.template);
      row.fields.forEach((field,j)=>{
        const label=make("label",template.fields[j].type,section);
        const input=make("textarea",undefined,label);
        input.rows=field.text.includes("\n")?2:1;
        input.value=field.text;
        input.maxLength=12000;
        input.oninput=()=>{field.text=input.value;render();};
      });
      if(!spec.editableRows)return;
      for(const [caption,dir] of [["위로",-1],["아래로",1]]){
        const button=make("button",caption,section);button.disabled=!rows[i+dir];
        button.onclick=()=>{[rows[i],rows[i+dir]]=[rows[i+dir],rows[i]];render();editor();};
      }
      const remove=make("button","단계 삭제",section);remove.disabled=rows.length<=1;
      remove.onclick=()=>{rows.splice(i,1);render();editor();};
    });
  }
  toggle.onclick=()=>{detail.hidden=!detail.hidden;if(!detail.hidden)editor();};
  if(spec.editableRows)make("button","단계 추가",detail).onclick=()=>{
    if(rows.length>=50)return;
    const row=cloneRows(rows.at(-1));
    row.id="new-"+Date.now()+"-"+Math.floor(Math.random()*1000000);
    row.fields.forEach(field=>{field.text="";});rows.push(row);render();editor();
  };
  make("button","원본 복원",detail).onclick=()=>{rows=cloneRows(spec.original);status.textContent="";render();editor();};
  make("button","편집 데이터 저장",detail).onclick=()=>{
    validate(spec,rows);
    const url=URL.createObjectURL(new Blob([JSON.stringify({componentId:spec.componentId,rows})],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download=spec.componentId+".json";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    status.textContent="다운로드가 허용되면 JSON이 저장됩니다. 확장 프로그램 설정에서 이 블록에 적용할 수 있습니다.";
  };
  if (spec.current) render();
  group.dataset.runtimeReady="true";
}
globalThis.notionHybridValidateCardRows = validateCardRows;
globalThis.notionHybridCardRuntime = "(" + runCards.toString() + ")(" + validateCardRows.toString() + ");";
