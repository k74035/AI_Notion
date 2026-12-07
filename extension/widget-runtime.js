
function runNotionWidgets(scope, initial) {
  const host=scope.querySelector("[data-nhc-widget]");
  const packet=scope.querySelector("#nhc-widget-model");
  if(!host || (!packet&&!initial))return false;
  const spec=initial || JSON.parse(packet.textContent);
  const element=(tag,label,parent=host)=>{
    const node=document.createElement(tag);
    if(label!==undefined)node.textContent=label;
    parent.append(node);
    return node;
  };
  const button=(label,parent,click)=>{
    const node=element("button",label,parent);
    node.type="button";
    node.addEventListener("click",click);
    return node;
  };
  const change=(node,handler)=>{
    node.addEventListener("input",handler);
    node.addEventListener("change",handler);
  };
  const range=(config,parent,handler)=>{
    const label=element("label",config.label,parent);
    label.className="nhc-range-label";
    const displayed=element("output",undefined,label);
    const input=element("input",undefined,label);
    input.type="range";
    for(const key of ["min","max","step","value"])input.setAttribute(key,config[key]);
    const render=()=>displayed.textContent=Number(input.value).toLocaleString("en", {maximumFractionDigits:3});
    const update=()=>{render();handler();};
    change(input,update);
    render();
    return {input,render};
  };
  const radio=(label,rows,parent,handler)=>{
    const group=element("fieldset",undefined,parent);
    element("legend",label,group);
    return rows.map((row,i)=>{
      const name=element("label",undefined,group);
      const input=element("input",undefined,name);
      input.type="radio";
      input.name="nhc-"+label;
      input.value=row.value ?? row.label;
      input.checked=input.defaultChecked=row.checked;
      change(input,handler);
      name.append(" ",row.label);
      return input;
    });
  };
  const summary=element("p");
  summary.hidden=true;
  summary.setAttribute("aria-live","polite");
  const exportText=async(value,parent)=>{
    try{
      if(!navigator.clipboard?.writeText)throw new Error();
      await navigator.clipboard.writeText(value);
      summary.textContent="복사했습니다.";
      summary.hidden=false;
    }catch{
      const field=parent.querySelector("textarea[data-export]") || element("textarea",undefined,parent);
      field.dataset.export="";
      field.setAttribute("aria-label","복사할 결과");
      field.readOnly=true;
      field.value=value;
      field.focus();
      field.select();
      summary.textContent="선택된 내용을 Ctrl+C로 복사할 수 있습니다.";
      summary.hidden=false;
    }
  };
  host.replaceChildren(summary);
  host.setAttribute("aria-label",spec.title);
  host.dataset.nhcWidgetKind=spec.kind;
  const icon=(model,parent,label)=>{
    if (!model) return;
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox",model.viewBox);
    svg.setAttribute("fill",model.filled ? "currentColor" : "none");
    if (!model.filled) {
      svg.setAttribute("stroke","currentColor");
      svg.setAttribute("stroke-width","2");
      svg.setAttribute("stroke-linecap","round");
      svg.setAttribute("stroke-linejoin","round");
    }
    if (label) {
      svg.setAttribute("role","img");
      svg.setAttribute("aria-label",label);
    } else svg.setAttribute("aria-hidden","true");
    for(const [tag,attributes] of model.elements){
      const shape=document.createElementNS(ns,tag);
      for(const [key,value] of Object.entries(attributes))shape.setAttribute(key,value);
      svg.append(shape);
    }
    parent.append(svg);
  };

  if(spec.kind==="aero"){
    element("h3",spec.title);
    const inputs=element("div");inputs.className="nhc-widget-grid nhc-aero-inputs";
    const metrics=element("div");metrics.className="nhc-widget-grid";
    const labels=["Lift Force","Drag Force","Lift Coefficient","Lift-to-Drag Ratio"];
    const results=labels.map(label=>element("output",undefined,element("section",label,metrics)));
    const render=()=>{
      const [v,alpha,area]=knobs.map(control=>Number(control.input.value));
      const rho=Number(density.find(control=>control.checked)?.value);
      const cl=2*Math.PI*alpha*Math.PI/180, cd=.01+.04*cl*cl,q=.5*rho*v*v*area;
      [q*cl,q*cd,cl,cl/cd].forEach((value,i)=>{
        results[i].value=value.toFixed(i===2?4:2)+(i<2?" N":"");
      });
    };
    const knobs=spec.knobs.map(control=>range(control,inputs,render));
    const density=radio("공기 밀도",spec.density,inputs,render);
    density[0].closest("fieldset").className="nhc-segments nhc-span-row";
    button("Reset Parameters",host,()=>{
      knobs.forEach(control=>{control.input.value=control.input.defaultValue;control.render();});
      density.forEach(control=>control.checked=control.defaultChecked);
      render();
    });
    element("small","박익 근사 계산 · 원본에 표시된 네 결과로 초기 상태를 검산했습니다.");
    render();
  } else if(spec.kind==="wave"){
    const ns="http://www.w3.org/2000/svg";
    const plot=document.createElementNS(ns,"svg");
    plot.setAttribute("viewBox","0 0 480 230");
    plot.setAttribute("role","img");
    host.append(plot);
    const draw=(tag,attributes,label)=>{
      const node=document.createElementNS(ns,tag);
      for(const [name,value] of Object.entries(attributes))node.setAttribute(name,value);
      if(label)node.textContent=label;
      plot.append(node);
      return node;
    };
    for(let i=0;i<=12;i++){
      const x=40+i*35;
      draw("line",{x1:x,x2:x,y1:18,y2:190,stroke:"currentColor",opacity:.2});
    }
    for(let i=0;i<=6;i++){
      const y=18+i*172/6;
      draw("line",{x1:40,x2:460,y1:y,y2:y,stroke:"currentColor",opacity:i===3?.48:.2});
    }
    draw("text",{x:40,y:215,fill:"currentColor","font-size":13},"0 s");
    draw("text",{x:460,y:215,fill:"currentColor","font-size":13,"text-anchor":"end"},"1 s");
    const curve=draw("polyline",{fill:"none",stroke:"#6c91f2","stroke-width":2.5});
    const render=()=>{
      const hz=Number(control.input.value);
      const points=Array.from({length:721},(_,i)=>{
        const t=i/720;
        return (40+420*t).toFixed(2)+","+(104-65*Math.sin(2*Math.PI*hz*t)).toFixed(2);
      });
      curve.setAttribute("points",points.join(" "));
      plot.setAttribute("aria-label",hz+" Hz 사인파, 0~1초");
    };
    const control=range(spec.range,host,render);
    host.insertBefore(control.input.parentElement,plot);
    render();
  } else if(spec.kind==="bars"){
    element("h3",spec.title);
    for(const {label,value} of spec.rows){
      const row=element("div",undefined);row.className="nhc-bar-row";
      const header=element("div",undefined,row);
      element("span",label,header);
      element("strong",value+"%",header);
      const meter=element("meter",undefined,row);
      meter.min=0;meter.max=100;meter.value=value;
      meter.setAttribute("aria-label",label);
    }
  } else if(spec.kind==="metrics"){
    const deck=element("div");
    deck.className="nhc-metrics";
    deck.style.setProperty("--nhc-columns",spec.columns);
    for(const card of spec.cards){
      const box=element("section",undefined,deck);
      const label=element("div",undefined,box);label.className="nhc-metric-label";
      icon(card.icon,label);
      element("span",card.label,label);
      const value=element("strong",card.value,box);value.className="nhc-metric-value";
      if(card.accent)value.classList.add("nhc-positive");
      for(const info of card.details) {
        const detail=element("div",info.text,box);
        if(info.accent)detail.className="nhc-positive";
      }
    }
  } else if(spec.kind==="flex"){
    for(const item of spec.rows){
      const row=element("section",undefined);row.className="nhc-layout-row";
      const glyph=element("span",undefined,row);glyph.className="nhc-row-glyph";
      icon(item.icon,glyph);
      const body=element("div",undefined,row);
      element("strong",item.title,body);
      for(const [index,line] of item.lines.entries())element(index===0?"p":"small",line,body);
      const status=element("span",undefined,row);
      status.className=item.complete?"nhc-positive":"nhc-muted";
      icon(item.status,status,item.complete?"완료":undefined);
    }
  } else if(spec.kind==="progress"){
    const showProgress=spec.showProgress!==false;
    if (showProgress) element("h3",spec.title);
    const progress=element("progress");
    progress.max=spec.tasks.length;
    progress.setAttribute("aria-label","완료율");
    const count=element("p");
    count.setAttribute("aria-live","polite");
    progress.hidden=count.hidden=!showProgress;
    const rows=element("div");
    rows.className="nhc-checklist";
    const render=()=>{
      const done=controls.filter(control=>control.checked).length;
      progress.value=done;
      count.textContent=done+" / "+controls.length+" Tasks Completed · "+Math.round(100*done/controls.length)+"%";
    };
    const controls=spec.tasks.map(task=>{
      const row=element("label",undefined,rows);
      const check=element("input",undefined,row);
      check.type="checkbox";
      check.defaultChecked=task.checked;
      element("span",task.label,row);
      change(check,render);
      return check;
    });
    if (showProgress) {
      const actions=element("div");
      const setAll=checked=>{controls.forEach(control=>control.checked=checked);render();};
      button("Select All",actions,()=>setAll(true));
      button("Clear All",actions,()=>setAll(false));
    }
    render();
  } else if(spec.kind==="configuration"){
    element("h3",spec.title);
    const grid=element("div");grid.className="nhc-widget-grid nhc-config-grid";
    const field=(label,tag,value,type)=>{
      const wrapper=element("label",label,grid);
      if (tag==="textarea") wrapper.className="nhc-span-row";
      const control=element(tag,undefined,wrapper);
      if(type)control.type=type;
      control.value=value;
      if(tag==="textarea")control.defaultValue=value;
      else if(tag==="input")control.setAttribute("value",value);
      return control;
    };
    const project=field("Project Name","input",spec.name,"text");
    const solver=field("Turbulence Model",spec.options.length?"select":"input",spec.solver,spec.options.length?null:"text");
    if(spec.options.length){
      for(const label of new Set([...spec.options,spec.solver])){
        const option=element("option",label,solver);
        option.value=label;option.defaultSelected=label===spec.solver;
      }
    }
    const iterations=field("Maximum Iterations","input",spec.iterations,"number");
    iterations.min="1";iterations.step="1";
    const current=()=>["Project: "+project.value,"Solver: "+solver.value,
      "Mesh: "+(meshes.find(item=>item.checked)?.value || ""),"Iterations: "+iterations.value];
    const render=()=>current().forEach((value,index)=>outputFields[index].textContent=value+"\n");
    const meshes=radio("Mesh Resolution",spec.meshes,grid,render);
    meshes[0].closest("fieldset").className="nhc-segments nhc-span-row";
    const notes=field("Simulation Notes","textarea",spec.notes);notes.rows=2;
    element("h4","Current Configuration");
    const output=element("pre");
    output.className="nhc-config-summary";
    output.setAttribute("aria-live","polite");
    const outputFields=Array.from({length:4},()=>element("span",undefined,output));
    [project,iterations,solver].forEach(node=>change(node,render));
    button("Copy Configuration",host,()=>exportText([...current(),"",notes.value].join("\n"),host));
    render();
  } else if(spec.kind==="objective"){
    let mode=spec.mode || "Quadratic";
    const modes=spec.canSwitch ? radio("함수 종류",["Quadratic","Nonlinear"].map(label=>({label,checked:label===mode})),host,()=>{
      mode=modes.find(input=>input.checked).value;
      render();
    }) : [];
    if(modes.length)modes[0].closest("fieldset").className="nhc-segments";
    const values=element("div");
    values.className="nhc-widget-grid";
    const current=element("output",undefined,element("section","Current position",values));
    const objective=element("output",undefined,element("section","Objective value",values));
    const ns="http://www.w3.org/2000/svg";
    const plot=document.createElementNS(ns,"svg");
    plot.setAttribute("viewBox","0 0 480 230");plot.setAttribute("role","img");plot.setAttribute("aria-label","f(x) = x²");
    host.append(plot);
    const shape=(tag,attrs,label)=>{
      const node=document.createElementNS(ns,tag);
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
      if(label!==undefined)node.textContent=label;
      plot.append(node);
      return node;
    };
    const {min,max}=spec.range;
    const xmax=Math.max(Math.abs(min),Math.abs(max)),ymax=Math.max(10,Math.ceil(xmax*xmax/5)*5);
    const px=x=>42+416*(x-min)/(max-min);
    const py=y=>200-178*y/ymax;
    for(let i=0;i<=5;i++){
      const y=ymax*i/5;
      shape("line",{x1:42,x2:458,y1:py(y),y2:py(y),stroke:"currentColor",opacity:.15});
      shape("text",{x:36,y:py(y)+4,"text-anchor":"end",fill:"currentColor","font-size":12},Number(y.toPrecision(3)));
    }
    for(let i=0;i<=6;i++){
      const x=min+(max-min)*i/6;
      shape("text",{x:px(x),y:222,"text-anchor":"middle",fill:"currentColor","font-size":12},Number(x.toPrecision(3)));
    }
    shape("path",{d:"M42 18V200H458",stroke:"currentColor",fill:"none"});
    const curve=shape("polyline",{fill:"none",stroke:"#6286e8","stroke-width":3});
    const guide=shape("line",{y2:200,stroke:"#df655e","stroke-dasharray":"4 3"});
    const dot=shape("circle",{fill:"#df655e",stroke:"white","stroke-width":1.5,r:5});
    const render=()=>{
      const x=Number(control.input.value);
      const evaluate=t=>mode==="Nonlinear" ? .2*t*t+1-Math.cos(3*t) : t*t;
      const y=evaluate(x);
      curve.setAttribute("points",Array.from({length:121},(_,i)=>{
        const t=min+(max-min)*i/120;
        return px(t)+","+py(evaluate(t));
      }).join(" "));
      plot.setAttribute("aria-label",mode==="Nonlinear" ? "f(x) = 0.2x² + 1 − cos(3x)" : "f(x) = x²");
      current.value="x = "+Number(x.toFixed(3));
      objective.value=y.toFixed(5);
      dot.setAttribute("cx",px(x));dot.setAttribute("cy",py(y));
      guide.setAttribute("x1",px(x));guide.setAttribute("x2",px(x));guide.setAttribute("y1",py(y));
    };
    const control=range(spec.range,host,render);
    host.insertBefore(control.input.parentElement,plot);
    host.append(values);
    render();
  } else if(spec.kind==="validation"){
    element("h3",spec.title);
    const counts=element("p");
    counts.setAttribute("aria-live","polite");
    const progress=element("progress");progress.max=spec.rows.length;
    progress.setAttribute("aria-label","검증 진행률");
    const table=element("table");
    const header=table.createTHead().insertRow();
    ["ID","검증 항목","상태"].forEach(label=>element("th",label,header));
    const body=table.createTBody();
    const selections=[];
    const render=()=>{
      const values=selections.map(select=>select.value);
      const passes=values.filter(value=>value==="PASS").length;
      const fails=values.filter(value=>value==="FAIL").length;
      progress.value=passes+fails;
      counts.textContent="PASS "+passes+" · FAIL "+fails+" · Pending "+(values.length-passes-fails)
        +" · 검증 진행률 "+(100*progress.value/values.length).toFixed(1)+"%";
    };
    for(const row of spec.rows){
      const tr=body.insertRow();
      element("td",row.id,tr);element("td",row.label,tr);
      const select=element("select",undefined,element("td",undefined,tr));
      select.setAttribute("aria-label",row.id+" "+row.label);
      for(const state of ["pending","PASS","FAIL"]){
        const option=element("option",state==="pending"?"—":state,select);
        option.value=state;option.defaultSelected=state===row.state;
      }
      selections.push(select);change(select,render);
    }
    button("Copy Test Results (JSON)",host,()=>exportText(JSON.stringify(spec.rows.map((row,i)=>({...row,state:selections[i].value})),null,2),host));
    button("Reset Test Results",host,()=>{selections.forEach(select=>select.value="pending");render();});
    render();
  } else return false;
  host.dataset.runtimeReady="true";
  scope.querySelector("#nhc-widget-pending")?.remove();
  return true;
}

(() => {
  const style=`
    .nhc-widget {
      --nhc-line:color-mix(in srgb,currentColor 18%,transparent);
      --nhc-muted:color-mix(in srgb,currentColor 75%,transparent);
      --nhc-good:#247247;
      --nhc-accent:#365cb4;
      box-sizing:border-box;
      padding:clamp(14px,3.6vw,26px);
      max-width:100%;
      min-width:0;
      border:1px solid var(--nhc-line);
      border-radius:16px;
      background:color-mix(in srgb,currentColor 4%,transparent);
      font-size:14px;line-height:1.5;
    }
    .nhc-widget[data-nhc-dark] { --nhc-good:#70c48d; --nhc-accent:#91acfa; }
    .nhc-widget h3,.nhc-widget h4 { margin:0 0 10px; line-height:1.3; }
    .nhc-widget h3 { font-size:1.24em; }
    .nhc-widget h4 { margin-top:12px; }
    .nhc-widget-grid { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:10px;margin:10px 0; }
    .nhc-widget section { padding:9px 11px;border:1px solid var(--nhc-line);border-radius:9px;min-width:0; }
    .nhc-widget output { display:block;font-variant-numeric:tabular-nums;font-weight:650; }
    .nhc-widget label { display:block;min-width:0; }
    .nhc-widget input:not([type=radio],[type=checkbox]),.nhc-widget textarea,.nhc-widget select { box-sizing:border-box;width:100%;min-width:0;font:inherit; }
    .nhc-widget label>input:not([type=radio],[type=checkbox]),.nhc-widget label>select,.nhc-widget label>textarea { display:block;margin-top:5px; }
    .nhc-widget .nhc-range-label { display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:3px 9px; }
    .nhc-range-label input { flex-basis:100%; }
    .nhc-widget input[type=range],.nhc-widget input[type=checkbox],.nhc-widget input[type=radio] { accent-color:var(--nhc-accent); }
    .nhc-widget input[type=text],.nhc-widget input[type=number],.nhc-widget select,.nhc-widget textarea {
      color:inherit;background:color-mix(in srgb,currentColor 4%,Canvas);border:1px solid var(--nhc-line);
      border-radius:8px;padding:7px 9px;
    }
    .nhc-widget textarea { resize:vertical; }
    .nhc-widget fieldset { min-width:0;margin:0;border:1px solid var(--nhc-line);border-radius:9px; }
    .nhc-widget .nhc-segments { padding:6px;display:flex;align-items:center;flex-wrap:wrap;gap:5px 9px; }
    .nhc-widget .nhc-segments label { display:flex;align-items:center;gap:4px; }
    .nhc-widget .nhc-segments input { margin:0; }
    .nhc-config-grid { grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr)); }
    .nhc-span-row { grid-column:1/-1; }
    .nhc-widget svg { display:block;width:100%;height:auto;margin-inline:auto; }
    .nhc-widget[data-nhc-widget-kind="objective"]>svg {
      max-width:min(100%,760px);max-height:calc(100vh - 240px);min-height:125px;
    }
    .nhc-widget[data-nhc-widget-kind="wave"]>svg {max-width:min(100%,760px);max-height:calc(100vh - 114px);min-height:120px;}
    .nhc-widget progress { width:100%;height:8px;accent-color:var(--nhc-good); }
    .nhc-widget table { width:100%;border-collapse:collapse;table-layout:fixed; }
    .nhc-widget th:first-child { width:3.2em; }
    .nhc-widget th:last-child { width:5.3em; }
    .nhc-widget th,.nhc-widget td { padding:6px;border-bottom:1px solid var(--nhc-line);text-align:left;overflow-wrap:anywhere; }
    .nhc-widget pre { white-space:pre-wrap;overflow-wrap:anywhere;margin:.35em 0 8px;padding:8px 10px;border-radius:8px;background:color-mix(in srgb,currentColor 6%,transparent);font:inherit; }
    .nhc-widget .nhc-config-summary {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:3px 10px;white-space:normal;}
    .nhc-widget button { padding:5px 11px;margin:7px 6px 0 0;cursor:pointer;border:1px solid var(--nhc-line);border-radius:999px;color:inherit;background:transparent;font:inherit; }
    .nhc-widget small { display:block;margin-top:5px;color:var(--nhc-muted); }
    .nhc-checklist label { display:flex;align-items:center;gap:9px;padding:5px 0; }
    .nhc-checklist input { flex:none;margin:0; }
    .nhc-checklist input:checked+span { color:var(--nhc-muted);text-decoration:line-through; }
    .nhc-widget .nhc-positive { color:var(--nhc-good); }
    .nhc-widget .nhc-muted { color:var(--nhc-muted); }
    .nhc-metrics { display:grid;gap:11px;grid-template-columns:repeat(var(--nhc-columns,2),minmax(0,1fr)); }
    @media(max-width:375px) { .nhc-metrics { grid-template-columns:1fr;gap:8px; } .nhc-metrics section {padding-block:8px;} }
    .nhc-metric-label { display:flex;align-items:center;gap:7px;color:var(--nhc-muted); }
    .nhc-metric-label>svg { width:1em;height:1em;flex:none;margin:0; }
    .nhc-metric-value { display:block;font-size:clamp(20px,4.2vw,32px);line-height:1.25;margin:5px 0;font-variant-numeric:tabular-nums; }
    .nhc-widget .nhc-layout-row { display:grid;grid-template-columns:clamp(25px,6vw,38px) minmax(0,1fr) 20px;align-items:center;gap:12px;padding-block:10px;border:0;border-radius:0; }
    .nhc-widget .nhc-layout-row+.nhc-layout-row { border-top:1px solid var(--nhc-line); }
    .nhc-layout-row p { margin:2px 0; }
    .nhc-layout-row small { margin:0; }
    .nhc-row-glyph { display:grid;place-items:center;padding:5px;border-radius:8px;background:color-mix(in srgb,currentColor 7%,transparent); }
    .nhc-bar-row { margin:8px 0; }
    .nhc-bar-row>div { display:flex;justify-content:space-between;gap:8px; }
    .nhc-bar-row meter { display:block;width:100%;height:12px;margin-top:3px; }
    .nhc-bar-row meter::-webkit-meter-bar { background:var(--nhc-line);border:0;border-radius:5px; }
    .nhc-bar-row meter::-webkit-meter-optimum-value { background:var(--nhc-accent);border-radius:5px; }
    @media(max-height:560px) { .nhc-widget {padding:14px;} }
  `;
  function freeze(source,spec,theme){
    const bounds=source.getBoundingClientRect(),ns="http://www.w3.org/2000/svg";
    const width=Math.max(180,Math.min(1200,Math.round(bounds.width)));
    const minHeight=spec.kind==="flex" ? 75*spec.rows.length+35 : 250;
    const height=Math.max(minHeight,Math.min(1500,Math.round(bounds.height)));
    const outer=document.createElementNS(ns,"svg");
    outer.setAttribute("viewBox","0 0 "+width+" "+height);
    outer.setAttribute("width",width);outer.setAttribute("height",height);
    const foreign=document.createElementNS(ns,"foreignObject");
    foreign.setAttribute("width","100%");foreign.setAttribute("height","100%");
    const root=document.createElement("div");
    root.style.color=theme.foreground;
    root.style.fontFamily="system-ui, sans-serif";
    root.style.backgroundColor=theme.background;
    const stylesheet=document.createElement("style");
    stylesheet.textContent=style;
    const host=document.createElement("section");
    host.className="nhc-widget";
    host.setAttribute("data-nhc-widget","");
    if(theme.dark)host.setAttribute("data-nhc-dark","");
    root.append(stylesheet,host);
    runNotionWidgets(root,spec);
    host.removeAttribute("data-runtime-ready");
    for(const control of host.querySelectorAll("input,textarea,select,button")) control.disabled=true;
    foreign.append(root);outer.append(foreign);
    return {width,height,hasInk:true,widget:spec,theme,htmlMarkup:stylesheet.outerHTML+host.outerHTML,
      markup:new XMLSerializer().serializeToString(outer)};
  }
  const isInteractive = kind => ["aero","objective","wave","configuration","progress","validation"].includes(kind);
  globalThis.nhcWidgets={freeze,isInteractive,run:runNotionWidgets,runtime:"("+runNotionWidgets.toString()+")(document);"};
})();

