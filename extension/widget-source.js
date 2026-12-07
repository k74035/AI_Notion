
(() => {
  const text = node => node.textContent.replace(/\s+/g," ").trim();
  const ownText = node => [...node.childNodes].filter(child=>child.nodeType===3).map(child=>child.data).join(" ").replace(/\s+/g," ").trim();
  const leaves = root => [...root.querySelectorAll("h1,h2,h3,h4,h5,h6,div,p,span,label,strong,button,option,output,[role=button]")]
    .filter(node=>(!node.children.length || ownText(node))
      && !node.closest("svg,code,pre,[hidden],[aria-hidden=true]"));
  const labelText = node => node.children.length ? ownText(node) : text(node);
  const number = value => {
    const match=String(value ?? "").match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/i);
    return match ? Number(match[0]) : NaN;
  };
  const limit = (value,size=300) => String(value ?? "").trim().slice(0,size);
  const ranges = root => [...root.querySelectorAll('input[type=range],[role=slider][aria-valuenow]')]
    .filter(node=>!node.querySelector("input[type=range]") && node.getClientRects().length);
  const checked = node => node.matches("input") ? node.checked : node.getAttribute("aria-checked")==="true" || node.dataset.state==="checked";
  const active = node => node.getAttribute("aria-selected")==="true" || node.getAttribute("aria-pressed")==="true"
    || ["active","on","checked","selected"].includes(node.dataset.state) || checked(node);
  const controlText = node => limit(node.getAttribute("aria-label") || [...node.labels || []].map(text).join(" ") || text(node));
  const component = name => '[data-d-component="' + name + '"]';
  function slider(node,label,defaults) {
    const native=node.matches("input");
    const value=native ? node.valueAsNumber : number(node.getAttribute("aria-valuenow"));
    const min=number((native ? node.min : node.getAttribute("aria-valuemin")) || defaults?.min || (native ? "0" : null));
    const max=number((native ? node.max : node.getAttribute("aria-valuemax")) || defaults?.max || (native ? "100" : null));
    const step=number((native ? node.step : node.getAttribute("data-step")) || defaults?.step);
    if (!Number.isFinite(value)||!Number.isFinite(min)||!Number.isFinite(max)||min>=max||value<min||value>max)return null;
    const onStep=step>0 && Math.abs((value-min)/step-Math.round((value-min)/step)) < 1e-6;
    return {label,value,min,max,step:onStep ? step : "any"};
  }
  function labelledValue(root, items, label) {
    const start=items.find(node=>labelText(node)===label);
    for(let parent=start?.parentElement;parent && parent!==root;parent=parent.parentElement){
      const value=text(parent).slice(label.length).trim();
      if (value.length>25)break;
      if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\s*N)?$/i.test(value))return number(value);
    }
    const following=items[items.indexOf(start)+1];
    return start && following && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\s*N)?$/i.test(text(following)) ? number(text(following)) : NaN;
  }
  function aero(root, items) {
    const controls=ranges(root);
    if(controls.length!==3 || !["유속","받음각","날개 면적","공기 밀도"].every(key=>root.textContent.includes(key)))return null;
    const knobs=controls.map((node,i)=>slider(node,["유속 (m/s)","받음각 (°)","날개 면적 (m²)"][i]));
    if(knobs.some(item=>!item))return null;
    const radios=[...root.querySelectorAll('input[type=radio],[role=radio]')].filter(node=>!node.querySelector('input[type=radio]'));
    const density=radios.map(node=>{
      let label = controlText(node);
      for(let p=node.parentElement,i=0;!(/kg\/m[³3]/.test(label))&&p&&p!==root&&i<4;p=p.parentElement,i++){
        const value=text(p);
        if(value.length<100 && /kg\/m[³3]/.test(value))label=value;
      }
      return {label,value:number(label),checked:checked(node)};
    });
    if(density.length<2 || density.length>12 || density.some(item=>!(item.value>0)) || density.filter(item=>item.checked).length!==1)return null;
    const initial=density.find(item=>item.checked).value;
    const [v,angle,area]=knobs.map(item=>item.value);
    const cl=2*Math.PI*angle*Math.PI/180,cd=.01+.04*cl*cl,q=.5*initial*v*v*area;
    const labels=["Lift Force","Drag Force","Lift Coefficient","Lift-to-Drag Ratio"];
    const computed=[q*cl,q*cd,cl,cl/cd],digits=[2,2,4,2];
    if(!labels.every((label,i)=>Math.abs(labelledValue(root,items,label)-computed[i])<=.51*10**(-digits[i])))return null;
    return {kind:"aero",title:"Interactive Aerodynamic Calculator",knobs,density,verifiedModel:true};
  }

  function configuration(root, items) {
    const fields=["Project Name","Turbulence Model","Mesh Resolution","Maximum Iterations","Simulation Notes","Current Configuration"];
    if(!fields.every(label=>items.some(node=>labelText(node)===label)))return null;
    const name=root.querySelector('input:not([type]),input[type=text]');
    const count=root.querySelector('input[type=number]');
    const notes=root.querySelector("textarea");
    const modelLabel=items.find(node=>labelText(node)==="Turbulence Model");
    const sibling=modelLabel?.nextElementSibling || modelLabel?.parentElement?.nextElementSibling;
    const displayed=sibling && !sibling.querySelector("input,textarea") && text(sibling).length<=80 && !/^(?:Mesh Resolution|Maximum Iterations)$/i.test(text(sibling)) ? text(sibling) : "";
    const model=root.querySelector("select,[role=combobox],button[aria-haspopup=listbox]," + component("select"));
    const radios=[...root.querySelectorAll('input[type=radio],[role=radio]')].filter(node=>!node.querySelector('input[type=radio]'));
    const meshes=radios.map(node=>({label:controlText(node),checked:checked(node)})).filter(item=>item.label);
    if(!name || !Number.isFinite(count?.valueAsNumber) || !notes || meshes.length<2 || meshes.length>12)return null;
    const solver=limit(model ? model.selectedOptions?.[0]?.textContent || text(model) || model.getAttribute("aria-valuetext") : displayed);
    const popupId=model?.querySelector("[aria-controls]")?.getAttribute("aria-controls");
    const popup=popupId && model.ownerDocument.getElementById(popupId);
    const options=[...model?.querySelectorAll("option,[role=option]") || [],...popup?.querySelectorAll("[role=option]") || []].map(text).filter(Boolean);
    if(!solver || meshes.filter(item=>item.checked).length!==1)return null;
    const known={"SST":"k-ω SST","RNG":"RNG k-ε","SA":"Spalart–Allmaras","Transition":"Transition SST"};
    // The rendered select keeps the option ID in a hidden input and opens its
    // menu in a portal. Use the inspected choices for this configuration.
    const code=model?.matches(component("select")) && model.querySelector("input")?.value;
    if(!options.length && Object.hasOwn(known,code) && known[code]===solver) options.push(...Object.values(known));
    return {kind:"configuration",title:"CFD Configuration",name:limit(name.value,400),iterations:count.valueAsNumber,notes:limit(notes.value,16000),solver,options,meshes};
  }

  function verifiedObjectiveImage(image, mode) {
    const url=image?.getAttribute("src");
    if (!/^data:image\/svg\+xml(?:;charset=utf-8)?,/i.test(url || "") || url.length>100000) return false;
    try {
      const svg=new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(",")+1)),"image/svg+xml").documentElement;
      if (svg.getAttribute("viewBox")!=="0 0 340 240" || !svg.textContent.includes("Objective function f(x)")
        || !svg.textContent.includes("Design variable x")) return false;
      const points=svg.querySelector("polyline")?.getAttribute("points")?.trim().split(/\s+/) || [];
      return points.length===121 && points.every((pair,i)=>{
        const [px,py]=pair.split(",").map(Number);
        const x=i/20-3;
        const value=mode==="Nonlinear" ? .2*x*x+1-Math.cos(3*x) : x*x;
        return Math.abs(px-(36+284*i/120))<1e-5 && Math.abs(py-(205-17*value))<1e-5;
      });
    } catch { return false; }
  }

  function objective(root, items, byHeading=false) {
    const choices=items.map(labelText);
    if(!["Design Variable (x)","Current position","Objective value"].every(value=>choices.includes(value)))return null;
    const inputs=ranges(root);
    if(inputs.length!==1)return null;
    const range=slider(inputs[0],"Design Variable (x)",{min:-3,max:3,step:.1});
    if(!range)return null;
    const position=choices.find(value=>/^x\s*=\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/i.test(value));
    const selected=[...root.querySelectorAll("button,[role=button],[role=tab],[role=radio]")].find(node=>/^(?:Quadratic|Nonlinear)$/i.test(text(node))&&active(node));
    const mode=selected && text(selected).toLowerCase()==="nonlinear" ? "Nonlinear" : "Quadratic";
    const verifiedGraph=verifiedObjectiveImage(root.querySelector('img[src^="data:image/svg+xml"]'),mode);
    if(!verifiedGraph && (mode==="Nonlinear" || !root.querySelector("svg,canvas,iframe")))return null;
    const current=labelledValue(root,items,"Objective value");
    const expected=mode==="Nonlinear" ? .2*range.value**2+1-Math.cos(3*range.value) : range.value**2;
    if(!Number.isFinite(current) || Math.abs(expected-current)>0.000011
      || position && Math.abs(number(position)-range.value)>1e-6)return null;
    if(!choices.includes("Quadratic")&&!/Objective function f\(x\)/i.test(root.textContent)&&!byHeading)return null;
    return {kind:"objective",title:"Interactive Plot",range,mode,canSwitch:verifiedGraph&&choices.includes("Nonlinear")};
  }

  function wave(root,items,byHeading=false) {
    const named=root.querySelector('iframe[title="Interactive Wave Plot" i]');
    const frames=named ? [named] : [...root.querySelectorAll("iframe,canvas")];
    const controls=ranges(root);
    if(frames.length!==1||controls.length!==1)return null;
    const title=frames[0].title || frames[0].getAttribute("aria-label") || "";
    if(!byHeading&&!/Interactive Wave Plot/i.test(title+" "+root.textContent))return null;
    if(!items.some(node=>labelText(node)==="Frequency"))return null;
    const range=slider(controls[0],"Frequency (Hz)",{min:1,max:5,step:1});
    const valueNodes=root.querySelectorAll("p,output,strong,span,[data-d-component=text]");
    if(!range||range.min<0||range.max>120||![...valueNodes].some(node=>/^[\d.]+\s*Hz$/i.test(text(node))&&number(text(node))===range.value))return null;
    return {kind:"wave",title:"Interactive Wave Plot",range};
  }

  function progress(root,items) {
    const checks=[...root.querySelectorAll('input[type=checkbox],[role=checkbox]')].filter(node=>!node.querySelector("input[type=checkbox]"));
    const counts=items.map(item=>/^(\d+)\s*\/\s*(\d+)\s+Tasks Completed$/i.exec(labelText(item))).find(Boolean);
    if(!counts||checks.length<2||checks.length>12||Number(counts[2])!==checks.length)return null;
    const tasks=checks.map(node=>{
      let label=controlText(node);
      for(let parent=node.parentElement;!label&&parent&&parent!==root;parent=parent.parentElement){
        if(parent.querySelectorAll('input[type=checkbox],[role=checkbox]').length>1)break;
        label=limit(text(parent),200);
      }
      return {label,checked:checked(node)};
    });
    if(tasks.some(task=>!task.label)||new Set(tasks.map(task=>task.label)).size!==tasks.length
      || tasks.filter(task=>task.checked).length!==Number(counts[1]))return null;
    return {kind:"progress",title:"Project Progress",tasks};
  }

  function bars(root,items) {
    if(root.querySelector("input,button,table,iframe,canvas"))return null;
    const semanticRows=[...root.querySelectorAll(component("row"))].map(row=>{
      const content=[...row.children].map(text).filter(Boolean);
      const [label,percent]=content;
      if (content.length!==2 || label.length>65 || !/^\d+(?:\.\d+)?\s*%$/.test(percent)) return null;
      const value=number(percent);
      return value<=100 ? {label,value} : null;
    });
    if (semanticRows.length>=3 && semanticRows.length<=20 && semanticRows.every(Boolean))
      return {kind:"bars",title:"Optimizer Comparison",rows:semanticRows};
    const values=items.filter(node=>/^\d+(?:\.\d+)?%$/.test(labelText(node)));
    if(values.length<3||values.length>12)return null;
    const rows=values.map(node=>{
      for(let row=node.parentElement;row&&row!==root;row=row.parentElement){
        if(values.some(other=>other!==node&&row.contains(other)))break;
        const label=text(row).replace(labelText(node),"").trim();
        const value=number(labelText(node));
        if(label && label.length<=65 && !label.includes("Optimizer Comparison") && value>=0 && value<=100)return {label,value};
      }
      return null;
    });
    return rows.every(Boolean)&&new Set(rows.map(row=>row.label)).size===rows.length
      ? {kind:"bars",title:"Optimizer Comparison",rows} : null;
  }

  function validation(root, items) {
    if(!/(?:검증 진행률|Test Progress)/i.test(root.textContent) || !root.textContent.includes("Reset Test Results"))return null;
    const testIds=items.filter(node=>/^T\d{2,3}$/.test(text(node)));
    if(testIds.length<2 || testIds.length>70 || new Set(testIds.map(text)).size!==testIds.length)return null;
    const rows=testIds.map((node,i)=>{
      let row=node.parentElement;
      const controls="select,[role=combobox],button,[role=radio],[role=button]";
      while(row && row!==root && !row.querySelector(controls))row=row.parentElement;
      if(!row || row===root || (testIds[i+1] && row.contains(testIds[i+1])) || (i && row.contains(testIds[i-1])))return null;
      const choices=[...row.querySelectorAll(controls)];
      const control=choices.find(node=>node.matches("select,[role=combobox]"));
      if(!control && !(choices.some(node=>/^PASS$/i.test(text(node))) && choices.some(node=>/^FAIL$/i.test(text(node)))))return null;
      const label=leaves(row).filter(item=>item!==node && !item.closest(controls)
        && text(item)!==text(node)).map(text).filter(Boolean).join(" ");
      if(!label || label.length>250)return null;
      const on=control ? control.selectedOptions?.[0]?.textContent || text(control) :
        choices.find(active)?.textContent || "";
      return {id:text(node),label,state:/^\s*(PASS|FAIL)\s*$/i.test(on) ? on.trim().toUpperCase() : "pending"};
    });
    return rows.every(Boolean) ? {kind:"validation",title:"최종 검증표",rows} : null;
  }

  const headingSelector="h1,h2,h3,h4,h5,h6,[role=heading]";

  function iconShape(svg) {
    if (!svg || !/^[-.\d ]{5,60}$/.test(svg.getAttribute("viewBox") || "")) return null;
    const elements=[...svg.children];
    const geometry=["d","x","y","x1","x2","y1","y2","cx","cy","r","width","height","rx","ry","points",
      "fill","stroke","stroke-width","stroke-linecap","stroke-linejoin","fill-rule","clip-rule"];
    if (!elements.length || elements.length>20 || elements.some(node=>!node.matches("path,line,polyline,polygon,rect,circle"))) return null;
    return {viewBox:svg.getAttribute("viewBox"), filled:svg.getAttribute("fill")!=="none", elements:elements.map(node=>[
      node.localName,Object.fromEntries(geometry.filter(key=>node.hasAttribute(key) && /^[a-z\d+.,\s#-]{1,6000}$/i.test(node.getAttribute(key)))
        .map(key=>[key,node.getAttribute(key)]))
    ])};
  }

  function metrics(grid) {
    if (!grid?.matches(component("grid"))) return null;
    const cards=[...grid.children].map(cell=>{
      const card=cell.querySelector(":scope > "+component("card"));
      const title=card?.querySelector(component("caption"));
      const value=card?.querySelector(component("title"));
      if (!title || !value || !text(title) || !text(value)) return null;
      const accent=value.style.color.includes("success");
      return {label:text(title),value:text(value),accent,icon:iconShape(title.querySelector("svg")),
        details:[...card.children].filter(node=>node!==title && node!==value && text(node)).map(node=>({text:text(node),accent:node.style.color.includes("success")}))};
    });
    if (cards.length<2 || cards.length>24 || cards.some(card=>!card)) return null;
    const columns=Number(grid.style.gridTemplateColumns.match(/^repeat\(\s*([2-4]),/)?.[1]) || 2;
    return {kind:"metrics",title:"KPI Dashboard",cards,columns};
  }

  function flexRow(node) {
    if (!node?.matches(component("row"))) return null;
    const [leading,body,trailing]=node.children;
    if (node.children.length!==3 || !trailing.matches("svg")) return null;
    const [title,...lines]=[...body.children].map(text).filter(Boolean);
    if (!title || !lines.length || lines.length>5 || title.length>150) return null;
    const icon=iconShape(leading.querySelector("svg"));
    const status=iconShape(trailing);
    if (!icon || !status) return null;
    return {title,lines,icon,status,complete:trailing.style.color.includes("success")};
  }

  function sectionWidgets(answer,result,groups) {
    for (const heading of answer.querySelectorAll(headingSelector)) {
      const name=text(heading);
      const read=/Interactive Plot.*(?:최적화 함수|objective function)/i.test(name) ? objective
        : /Original UI.*HTML\s*\/\s*Canvas/i.test(name) ? wave : null;
      const checklist=/Markdown.*(?:체크박스|체크리스트|checklist|checkbox)/i.test(name);
      const kpi=/\bKPI Dashboard\b/i.test(name);
      const flex=/\bHorizontal Flex Layout\b/i.test(name);
      if (!read && !checklist && !kpi && !flex) continue;
      // A generated panel can be split into adjacent text, slider and iframe blocks.
      const section=heading.parentElement!==answer && heading.parentElement.matches("div,header")
        && heading.parentElement.children.length===1 ? heading.parentElement : heading;
      const parts=[];
      const first=heading.nextElementSibling || section.nextElementSibling;
      if (kpi) {
        const spec=metrics(first);
        if (spec) result.set(first,spec);
      }
      if (flex && flexRow(first)) {
        const rows=[flexRow(first)];
        for (let part=first.nextElementSibling;part && rows.length<20;) {
          const separator=part.matches(component("divider")) ? part : null;
          const next=separator ? part.nextElementSibling : part;
          const row=flexRow(next);
          if (!row) break;
          if (separator) parts.push(separator);
          parts.push(next);
          rows.push(row);
          part=next.nextElementSibling;
        }
        if (rows.length>1) {
          result.set(first,{kind:"flex",title:"Horizontal Flex Layout",rows});
          groups.set(first,parts);
        }
      }
      if (checklist && first?.matches("ul,ol")) {
        const tasks=[...first.children].map(row=>{
          const checks=[...row.querySelectorAll('input[type=checkbox],[role=checkbox]')].filter(node=>!node.querySelector("input[type=checkbox]"));
          return row.matches("li") && checks.length===1 && !row.querySelector("ol,ul,table,pre,img,iframe")
            ? {label:limit(text(row),200),checked:checked(checks[0])} : null;
        });
        if (tasks.length && tasks.every(task=>task?.label) && tasks.length<=70) {
          result.set(first,{kind:"progress",title:"체크리스트",tasks,showProgress:false});
        }
      }
      if (!read) continue;
      const overlaps=node=>[...result.keys()].some(owner=>owner.contains(node)||node.contains(owner));
      for (let part=first;part && parts.length<12;part=part.nextElementSibling) {
        const partHeading=part.matches(headingSelector) ? part : part.firstElementChild?.matches(headingSelector) ? part.firstElementChild : null;
        if ((partHeading && !/^(?:(?:x\s*=\s*)?[+-]?[\d.]+(?:\s*Hz)?|Current position|Objective (?:value|function f\(x\))|Interactive (?:Plot|Wave Plot)|Frequency|Design Variable \(x\))$/i.test(text(partHeading)))
          || part.matches("pre,table") || part.querySelector("pre,table") || overlaps(part)) break;
        if (!parts.length && !(read===objective ? /Quadratic|Design Variable \(x\)/i : /Frequency|Interactive Wave Plot/i).test(text(part))) {
          if (part.matches(headingSelector) || part.querySelector("svg,canvas,iframe,input,[role=slider]")) break;
          continue;
        }
        parts.push(part);
        const querySelectorAll=selector=>parts.flatMap(node=>[...(node.matches(selector) ? [node] : []),...node.querySelectorAll(selector)]);
        const scope={querySelectorAll,querySelector:selector=>querySelectorAll(selector)[0],textContent:parts.map(text).join(" ")};
        const spec=read(scope,leaves(scope),true);
        if (!spec) continue;
        result.set(parts[0],spec);
        if (groups) groups.set(parts[0],parts.slice(1));
        break;
      }
    }
  }

  function find(answer,groups) {
    const result=new Map();
    const matchers=new Map([["Interactive Aerodynamic Calculator",aero],["Design Variable (x)",objective],
      ["CFD Configuration",configuration],["Reset Test Results",validation],["Project Progress",progress],["Frequency",wave],
      ["Optimizer Comparison",bars]]);
    for(const anchor of leaves(answer)){
      const read=matchers.get(labelText(anchor));
      if(!read || anchor.closest("pre,code,table"))continue;
      for(let node=anchor,depth=0;node && node!==answer && depth<12;node=node.parentElement,depth++){
        if(!node.matches("div,section,aside,form,fieldset,figure") || node.matches(".markdown,.prose,[data-message-author-role]"))continue;
        if(node.textContent.length>16000 || node.querySelector("pre,[data-message-author-role]") || read!==validation && node.querySelector("table"))break;
        const spec=read(node,leaves(node));
        if(!spec)continue;
        if(![...result.keys()].some(owner=>owner.contains(node)||node.contains(owner)))result.set(node,spec);
        break;
      }
    }
    if (groups) sectionWidgets(answer,result,groups);
    return result;
  }
  globalThis.nhcWidgetSource={find};
})();

