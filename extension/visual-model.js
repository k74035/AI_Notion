(() => {
  const MODEL = '[data-visualization-model]';
  const VARIABLE = 'input[data-visual-var], td[data-visual-var], th[data-visual-var], span[data-visual-var]';
  const KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
  const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const OPERANDS = { add: 2, sub: 2, mul: 2, div: 2, pow: 2, min: 2, max: 2, sin: 1, cos: 1, tan: 1, exp: 1, ln: 1, log: 1, abs: 1, sqrt: 1 };
  const NUMERIC_ATTRIBUTES = new Set(["x", "y", "cx", "cy", "r", "rx", "ry", "x1", "x2", "y1", "y2", "width", "height", "opacity"]);
  const STYLE_PROPERTIES = new Set(["width", "height", "left", "top", "opacity"]);
  const nodeAndChildren = (root, selector) => [
    ...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)
  ];
  const numeric = (value) => {
    const text = String(value ?? "").trim();
    return NUMBER.test(text) ? Number(text) : NaN;
  };

  function checkExpression(expression, variables, scan, depth = 0) {
    if (depth > 10 || ++scan.count > 96) return false;
    if (typeof expression === "number") return Number.isFinite(expression);
    if (typeof expression === "string") return Object.hasOwn(variables, expression);
    if (!Array.isArray(expression) || typeof expression[0] !== "string" || !Object.hasOwn(OPERANDS, expression[0])
      || expression.length !== OPERANDS[expression[0]] + 1) return false;
    return expression.slice(1).every((term) => checkExpression(term, variables, scan, depth + 1));
  }

  function readModel(root) {
    const declarations = nodeAndChildren(root, MODEL);
    if (declarations.length !== 1) return { model: null, declared: declarations.length > 0 };

    const declaration = declarations[0];
    const json = declaration.localName === "script" && declaration.type === "application/json"
      ? declaration.textContent.trim() : declaration.getAttribute("data-visualization-model");
    if (!json || json.length > 80_000) return { model: null, declared: true };
    let source;
    try { source = JSON.parse(json); } catch { return { model: null, declared: true }; }
    const controls = nodeAndChildren(root, VARIABLE);
    const marks = nodeAndChildren(root, "[data-visual-key]");
    const variables = Object.create(null);
    const targets = new Map();
    if (source?.version !== 1 || !source.values || typeof source.values !== "object"
      || Array.isArray(source.values) || Object.keys(source.values).length > 96
      || !Array.isArray(source.bindings) || !source.bindings.length || source.bindings.length > 250
      || !controls.length || controls.length > 96 || marks.length > 350) return { model: null, declared: true };
    for (const [name, value] of Object.entries(source.values)) {
      if (!KEY.test(name) || name === "sample" || !Number.isFinite(value)) return { model: null, declared: true };
      variables[name] = value;
    }

    // Start with the values currently visible to the user. A numeric control or
    // an explicitly bound table cell can override that variable's initial value.
    for (const control of controls) {
      const name = control.getAttribute("data-visual-var");
      const isInput = control.localName === "input";
      if (!Object.hasOwn(variables, name) || (isInput && !["range", "number"].includes(control.type))) {
        return { model: null, declared: true };
      }
      const value = isInput ? control.valueAsNumber : numeric(control.textContent);
      if (!Number.isFinite(value)) return { model: null, declared: true };
      variables[name] = value;
    }

    for (const node of marks) {
      const key = node.getAttribute("data-visual-key");
      if (!KEY.test(key) || targets.has(key)) return { model: null, declared: true };
      targets.set(key, node);
    }

    const bindings = [];
    let sampleCount = 0;
    for (const entry of source.bindings) {
      const target = targets.get(entry?.key);
      if (!target) return { model: null, declared: true };
      const { key, kind } = entry;
      if (kind === "path") {
        const { from, to, samples, x, y } = entry;
        const vars = { ...variables, sample: 0 };
        if (target.localName !== "path" || target.namespaceURI !== "http://www.w3.org/2000/svg"
          || !target.hasAttribute("d") || !Number.isFinite(from) || !Number.isFinite(to) || from === to
          || !Number.isInteger(samples) || samples < 2 || samples > 512
          || !checkExpression(x, vars, { count: 0 }) || !checkExpression(y, vars, { count: 0 })) {
          return { model: null, declared: true };
        }
        sampleCount += samples;
        if (sampleCount > 2048) return { model: null, declared: true };
        bindings.push({ key, kind, from, to, samples, x, y });
        continue;
      }
      if (!checkExpression(entry.value, variables, { count: 0 })) return { model: null, declared: true };
      if (kind === "text" || kind === "tooltip") {
        const decimals = entry.decimals ?? null;
        const prefix = entry.prefix ?? "";
        const suffix = entry.suffix ?? "";
        if ((kind === "text" && target.children.length) || typeof prefix !== "string" || prefix.length > 96
          || typeof suffix !== "string" || suffix.length > 96
          || (decimals !== null && (!Number.isInteger(decimals) || decimals < 0 || decimals > 8))) {
          return { model: null, declared: true };
        }
        bindings.push({ key, kind, value: entry.value, decimals, prefix, suffix });
      } else if (kind === "attribute") {
        if (target.namespaceURI !== "http://www.w3.org/2000/svg" || !NUMERIC_ATTRIBUTES.has(entry.name)
          || !target.hasAttribute(entry.name)) return { model: null, declared: true };
        bindings.push({ key, kind, value: entry.value, name: entry.name });
      } else if (kind === "style") {
        const unit = entry.unit ?? "px";
        if (!STYLE_PROPERTIES.has(entry.name) || !["px", "%", ""].includes(unit)
          || ((entry.name === "opacity") !== (unit === ""))) return { model: null, declared: true };
        bindings.push({ key, kind, value: entry.value, name: entry.name, unit });
      } else return { model: null, declared: true };
    }
    return { model: { values: variables, bindings }, declared: true };
  }

  function parseFormula(input, variables) {
    const normalized = input.replace(/\\(?:left|right|,|;)/g,"").replace(/\\(?:cdot|times)/g,"*")
      .replace(/\\([a-z]+)/g,"$1").replace(/[×·]/g,"*").replace(/[−–]/g,"-")
      .replace(/²/g,"^2").replace(/³/g,"^3").replaceAll("{","(").replaceAll("}",")").replace(/\s/g,"");
    if (!normalized || normalized.length>180) return null;
    const tokens=normalized.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z]+|ρ|[()+*/^−-]/giu) || [];
    if(tokens.join("")!==normalized)return null;
    const fn = new Set(["sin","cos","tan","exp","ln","log","sqrt","abs"]);
    const binary = {"+":["add",1],"-":["sub",1],"*":["mul",2],"/":["div",2],"^":["pow",4]};
    let i=0;
    function expression(level=0) {
      const token=tokens[i++];
      let a;
      if(token==="("){a=expression();if(tokens[i++]!==")")throw new Error();}
      else if(token==="-"||token==="+"){a=expression(3);if(token==="-")a=["sub",0,a];}
      else if(token&&NUMBER.test(token))a=Number(token);
      else if(token==="pi")a=Math.PI;
      else if(token==="e")a=Math.E;
      else if(fn.has(token)&&tokens[i]==="("){i++;a=[token,expression()];if(tokens[i++]!==")")throw new Error();}
      else if(Object.hasOwn(variables,token))a=variables[token];
      else if(token?.length>1&&[...token].every(name=>Object.hasOwn(variables,name)))
        a=[...token].map(name=>variables[name]).reduce((left,right)=>["mul",left,right]);
      else throw new Error();
      while(i<tokens.length){
        const next=tokens[i];
        const implicit=next==="("||Boolean(next&&/^[a-zρ\d.]/i.test(next));
        const operator=implicit?binary["*"]:binary[next];
        if(!operator||operator[1]<level)break;
        if(!implicit)i++;
        a=[operator[0],a,expression(operator[1]+(next==="^"?0:1))];
      }
      return a;
    }
    try {const tree=expression();return i===tokens.length ? tree : null;}catch{return null;}
  }

  // Recognize a numeric KaTeX snapshot of f(x)=a*x² only when the labelled
  // slider, the displayed coefficient, and the original SVG trace all agree.
  function readQuadratic(root) {
    const rangeSelector = 'input[type="range"],[role="slider"][aria-valuenow][aria-valuemin][aria-valuemax]';
    const inputs = [...root.querySelectorAll(rangeSelector)].filter(node=>!node.disabled && node.getAttribute("aria-disabled")!=="true"
      && !node.querySelector('input[type="range"]') && node.getBoundingClientRect().width>0);
    if (inputs.length!==1) return {};
    const input = inputs[0];
    const native = input.matches('input[type="range"]');
    const number = native ? input.valueAsNumber : numeric(input.getAttribute("aria-valuenow"));
    const limits = native ? {min:input.min||"0",max:input.max||"100",step:input.step||"1"} : {
      min:input.getAttribute("aria-valuemin"),max:input.getAttribute("aria-valuemax"),step:input.getAttribute("data-step")||"any"};
    if (!Number.isFinite(numeric(limits.min))||!Number.isFinite(numeric(limits.max))||number<Number(limits.min)||number>Number(limits.max)) return {};
    const named = (input.getAttribute("aria-labelledby") || "").split(/\s+/).map(id=>input.ownerDocument.getElementById(id)?.textContent || "").join(" ").trim();
    const label = input.getAttribute("aria-label") || named || [...input.labels||[]].map(node=>node.textContent).join(" ") || input.name || "";
    const nearby = input.parentElement?.textContent.trim() || "";
    const coefficient = [...root.querySelectorAll("strong,label,p,span")].map(node=>node.textContent.trim())
      .find(text=>/^(?:함수\s*계수|coefficient)\s*a$/i.test(text));
    if (!Number.isFinite(number) || number===0 || !(/^(?:함수\s*계수\s*)?a(?:\s*(?:[:=]\s*)?[\d.]+)?$/i.test(label.trim())
      || !label && /^a$/i.test(nearby) || coefficient && /^(?:slider|슬라이더)?$/i.test(label.trim()))) return {};
    const clean = text => text.replace(/[\u200B-\u200D\u2060-\u2064\uFEFF]/g,"").replace(/[−–]/g,"-");
    const nodes = [...root.querySelectorAll("annotation,span,p,output,div,math,[data-latex],[data-tex],mjx-container")];
    const formula = new Map();
    const squared = node => {
      if (node.querySelector(".msupsub,msup,sup,mjx-msup")) return true;
      const leaves = [...node.querySelectorAll("span")].filter(part=>!part.children.length && part.textContent.trim() && part.getBoundingClientRect().height);
      const exponent = leaves.at(-1), base = leaves.at(-2);
      if (exponent?.textContent.trim()!=="2" || base?.textContent.trim()!=="x") return false;
      const lower=base.getBoundingClientRect(), upper=exponent.getBoundingClientRect();
      if (upper.bottom <= lower.bottom - Math.max(2,lower.height*.15)) return true;
      let common = base.parentElement;
      while (common && !common.contains(exponent)) common = common.parentElement;
      if (!common || clean(common.textContent).replace(/\s/g,"")!=="x2") return false;
      let depth=0;
      for (let part=exponent; part!==common; part=part.parentElement) depth++;
      return depth>=4 && (common===base.parentElement || base.parentElement.parentElement===common);
    };
    for (const node of nodes) {
      if (node.closest("pre,code,svg") || node.textContent.length>256) continue;
      const tex = node.getAttribute("data-tex") || node.getAttribute("data-latex")
        || (node.localName==="annotation" && node.textContent);
      const display=node.matches(".katex-html") ? node : node.querySelector(".katex-html") || node;
      let shown=clean(tex || display.textContent).trim().replace(/\u2061/g,"")
        .replace(/[𝑓𝑥𝑎]/gu,char=>char.normalize("NFKC"))
        .replace(/\\(?:left|right|displaystyle|,|;)/g,"").replace(/\\(?:cdot|times)/g,"*").replace(/\s+/g,"");
      if (shown.endsWith("x2") && squared(display)) shown=shown.slice(0,-1)+"²";
      const match=/^f\(x\)=(a|[+-]?(?:\d+(?:\.\d*)?|\.\d+))\*?x(?:²|\^2|\^\{2\})$/.exec(shown);
      if (!match || match[1]!=="a" && Math.abs(Number(match[1])-number)>1e-7) continue;
      const target = node.closest(".katex,mjx-container,[data-math-display],math") || node;
      if (target===root || !target.getBoundingClientRect().width || [...formula.keys()].some(other=>other.contains(target)&&other!==target)) continue;
      for(const other of formula.keys())if(target.contains(other))formula.delete(other);
      formula.set(target,Math.min(8,match[1].split(".")[1]?.length || 0));
    }
    if(formula.size!==1)return {};
    const resultPattern=/^f\(([+-]?\d+(?:\.\d+)?)\)\s*=\s*([+-]?\d+(?:\.\d+)?)$/;
    const shown=nodes.find(node=>node.textContent.length<100 && !node.closest("svg,.katex,pre,code")
      && resultPattern.test(clean(node.textContent).trim()));
    const sample=shown ? resultPattern.exec(clean(shown.textContent).trim()) : null;
    const at=Number(sample?.[1]);
    const digits=(sample?.[2].split(".")[1] || "").length;
    const checked = sample && at!==0 && Math.abs(Number(sample[2])-number*at*at)<=.5*10**-digits+1e-8;
    const charts=[...root.querySelectorAll("svg")].filter(svg=>svg.getBoundingClientRect().width>=140 && svg.querySelectorAll("text").length>=6);
    const canvases=[...root.querySelectorAll('canvas,img[src^="data:image/"],img[src^="blob:"]')].filter(node=>{
      const rect=node.getBoundingClientRect();
      return rect.width>=140 && rect.height>=75;
    });
    if (charts.length>1 || (!charts.length && (!checked || canvases.length!==1 || !coefficient))) return {};
    const svg=charts[0];
    const reconstructed = !svg;
    const traces=[];
    for(const shape of svg?.querySelectorAll("path[d],polyline[points]") || []){
      if(shape.closest("defs,marker,clipPath") || shape.getTotalLength()<=0)continue;
      const style=shape.ownerDocument.defaultView.getComputedStyle(shape);
      if(style.stroke==="none" || style.display==="none")continue;
      let adapter;
      try { adapter=globalThis.notionHybridDataSources.calibrateAxes(svg,shape); } catch { continue; }
      if(!adapter)continue;
      const {x,y}=adapter, points=[];
      const length=shape.getTotalLength();
      for(let i=0;i<=12;i++){
        const point=shape.getPointAtLength(length*i/12);
        points.push([(point.x-x.origin)/x.scale,(point.y-y.origin)/y.scale]);
      }
      const from=points[0][0],to=points.at(-1)[0];
      if(Math.abs(to-from)<(x.to-x.from)*.65 || Math.min(from,to)>-.05 || Math.max(from,to)<.05 ||
        Math.abs(Math.min(from,to)-x.from)>.1 || Math.abs(Math.max(from,to)-x.to)>.1) continue;
      const tolerance=Math.max(.05,1.2/Math.abs(y.scale));
      if(points.every(([px,py],i)=>Math.abs(py-number*px*px)<=tolerance
        && (!i || Math.sign(to-from)*(px-points[i-1][0])>=-.01))) traces.push({shape,x,y,from,to});
    }
    let plot;
    if (reconstructed) {
      const extent=Math.abs(at);
      const minY=Math.min(0,Number(limits.min)*extent**2),maxY=Math.max(0,Number(limits.max)*extent**2);
      if (!Number.isFinite(minY) || !Number.isFinite(maxY) || minY===maxY || maxY-minY>1e12) return {};
      const scale=-198/(maxY-minY);
      const x={origin:259,scale:216/extent},y={origin:218-minY*scale,scale};
      plot={node:canvases[0],x,y,from:-extent,to:extent,minY,maxY,number,label:coefficient,result:number*at**2};
      traces.push({shape:canvases[0],x,y,from:plot.from,to:plot.to});
    }
    if(traces.length!==1)return {};
    const {shape,x,y,from,to}=traces[0];
    const [target,decimals]=formula.entries().next().value;
    const targets=new Map([[target,"quadratic-formula"],[shape,"quadratic-curve"]]);
    const square=["pow","sample",2];
    const bindings=[
      {key:"quadratic-formula",kind:"text",value:"a",decimals:Math.max(1,decimals),prefix:"f(x) = ",suffix:"x²"},
      {key:"quadratic-curve",kind:reconstructed?"path":shape.localName,from,to,samples:128,
        x:["add",x.origin,["mul",x.scale,"sample"]],y:["add",y.origin,["mul",y.scale,["mul","a",square]]]}
    ];
    const field = coefficient ? root : input.closest("label")?.parentElement || input.parentElement;
    const counters = [...field.querySelectorAll("output,p,span")].filter(node=>!node.children.length && !target.contains(node)
      && numeric(node.textContent.trim())===number && node.getBoundingClientRect().width>0);
    if(counters.length===1 || reconstructed){
      if(counters.length===1) targets.set(counters[0],"quadratic-coefficient");
      bindings.push({key:"quadratic-coefficient",kind:"text",value:"a",decimals:Math.max(1,decimals),prefix:"",suffix:""});
    }
    if(checked){
      targets.set(shown,"quadratic-value");
      bindings.push({key:"quadratic-value",kind:"text",value:["mul","a",at**2],decimals:digits,prefix:"f("+sample[1]+") = ",suffix:""});
    }
    const reset=[...root.querySelectorAll("button")].find(node=>/^(?:reset|초기화|원본 복원)$/i.test(node.textContent.trim()));
    return {model:{values:{a:number},bindings,limits:{a:limits}},
      declared:true,inferred:true,controls:new Map([[input,"a"]]),range:!native ? {node:input,value:number,...limits} : null,targets,reset,plot};
  }

  function readVisibleModel(root) {
    const controls = [...root.querySelectorAll('input[type=range],input[type=number]')].filter(node=>!node.disabled&&!node.hidden);
    if (!controls.length || controls.length>8) return {};
    const variables = Object.create(null),values = Object.create(null),controlMap=new Map();
    for(const node of controls){
      const label=(node.getAttribute("aria-label")||[...node.labels||[]].map(label=>label.textContent).join(" ")||node.name).trim();
      const match=/^([a-zρ])(?:\s*(?:=|:|\().*)?$/iu.exec(label)||/\(([a-zρ])\)/iu.exec(label);
      if(!match||!Number.isFinite(node.valueAsNumber)||Object.hasOwn(variables,match[1]))continue;
      const key="v"+controlMap.size;
      controlMap.set(node,key);variables[match[1]]=key;values[key]=node.valueAsNumber;
      if(match[1]==="ρ") variables.rho=key;
    }
    if(!controlMap.size)return {};
    const elements=[...root.querySelectorAll("annotation,output,figcaption,span,p,div")].filter(node=>
      !node.children.length&&node.textContent.trim().length<180&&node.textContent.trim());
    const targets=new Map(),bindings=[];
    const put=(node, binding)=>{
      const key="visible-"+bindings.length;
      bindings.push({key,...binding});targets.set(node,key);
    };
    for(const node of elements){
      const text=node.textContent.trim();
      const line=/^([a-z])(?:\(([a-z])\))?\s*=\s*(.+)$/iu.exec(text);
      if(!line)continue;
      const [,result,x,rhs]=line;
      if(!x&&Object.hasOwn(variables,result))continue;
      const syntax={...variables,...(x?{[x]:"sample"}:{})};
      const tree=parseFormula(rhs,syntax);
      if(tree===null||!Object.values(variables).some(key=>JSON.stringify(tree).includes('"'+key+'"')))continue;
      if(!x){
        const shown=elements.find(el=>el!==node&&el.localName!=="annotation"&&new RegExp("^"+result+"\\s*[:=]\\s*[+\\-]?[\\d.]", "i").test(el.textContent.trim()));
        if(!shown)continue;
        const rendered=/^(.+?[:=]\s*)([+\-]?\d+(?:\.(\d+))?)(.*)$/.exec(shown.textContent.trim());
        if(rendered)put(shown,{kind:"text",value:tree,decimals:Math.min(8,rendered[3]?.length||0),prefix:rendered[1],suffix:rendered[4]});
        continue;
      }
      const shown=elements.find(el=>el.localName!=="annotation"&&new RegExp("^"+result+"\\(([+\\-]?\\d+(?:\\.\\d+)?)\\)\\s*=").test(el.textContent.trim()));
      const match=shown&&/^(.+?\(([+\-]?\d+(?:\.\d+)?)\)\s*=\s*)([+\-]?\d+(?:\.(\d+))?)(.*)$/.exec(shown.textContent.trim());
      const substitute=(value,replacement)=>Array.isArray(value)?[value[0],...value.slice(1).map(term=>substitute(term,replacement))]
        :value==="sample"?replacement:value;
      if (node.localName!=="annotation") put(node,{kind:"formula",text,variables:{...variables}});
      if(match)put(shown,{kind:"text",value:substitute(tree,Number(match[2])),decimals:Math.min(8,match[4]?.length||0),prefix:match[1],suffix:match[5]});
      const plots=[...root.querySelectorAll("svg")].filter(svg=>svg.getBoundingClientRect().width>=140&&svg.querySelectorAll("text").length>=4);
      if(plots.length!==1)continue;
      const svg=plots[0];
      const path=[...svg.querySelectorAll("path[d]")].filter(el=>!el.closest("defs")&&el.getAttribute("d").length>40&&
        svg.ownerDocument.defaultView.getComputedStyle(el).stroke!=="none"&&!el.hasAttribute("transform")&&el.parentElement===svg);
      if(path.length!==1)continue;
      const ticks=[...svg.querySelectorAll(":scope > text[x][y]")].map(el=>({x:+el.getAttribute("x"),y:+el.getAttribute("y"),value:numeric(el.textContent.replaceAll("−","-"))}))
        .filter(t=>Number.isFinite(t.value));
      const findAxis=(constant,moving)=>{
        for(const p of ticks){
          const line=ticks.filter(t=>Math.abs(p[constant]-t[constant])<.1).sort((a,b)=>a.value-b.value);
          if(line.length<3)continue;
          const begin=line[0],end=line.at(-1);
          if(begin.value===end.value)continue;
          const step=(end[moving]-begin[moving])/(end.value-begin.value);
          const offset=begin[moving]-begin.value*step;
          if(step&&line.every(t=>Math.abs(t[moving]-t.value*step-offset)<.4))return {step,offset,begin:begin.value,end:end.value};
        }
      };
      const xa=findAxis("y","x"),ya=findAxis("x","y");
      if(!xa||!ya)continue;
      put(path[0],{kind:"path",from:xa.begin,to:xa.end,samples:96,x:["add",xa.offset,["mul",xa.step,"sample"]],
        y:["add",ya.offset,["mul",ya.step,tree]]});
      break;
    }
    if (!bindings.length) return {};
    if(bindings.some(binding=>[binding.value,binding.x,binding.y].filter(value=>value!==undefined)
        .some(value=>!checkExpression(value,{...values,sample:0},{count:0})))) return {};
    const reset=[...root.querySelectorAll("button")].find(node=>/^(?:reset|초기화|원본 복원)$/i.test(node.textContent.trim()));
    return {model:{values,bindings},declared:true,controls:controlMap,targets,reset,inferred:true};
  }

  function tooltipFor(node) {
    const text = node.getAttribute("data-tooltip") || node.getAttribute("title");
    if (text?.trim() && text.length <= 512) return text.trim();
    const value = node.getAttribute("data-value");
    if (value !== null && Number.isFinite(numeric(value))) {
      const label = node.getAttribute("data-label") || node.getAttribute("aria-label") || "";
      return (label ? label + ": " : "") + value;
    }
    return "";
  }

  globalThis.notionHybridVisualModel = { readModel, readQuadratic, readVisibleModel, parseFormula, tooltipFor };
})();

