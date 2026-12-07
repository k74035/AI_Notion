(() => {
  const arrows = /^[←↑→↓↔↕➜➝➞➟➠➤➔⟶•│─|]+$/u;
  const display = node => node.ownerDocument.defaultView.getComputedStyle(node);
  const controls = "input,textarea,select,form,[role=checkbox],[role=slider]";
  const id = node => node.localName + ":" + [...node.parentElement.children].indexOf(node);

  function connector(node) {
    const text = node.textContent.trim();
    if (arrows.test(text) || node.matches("hr")) return true;
    if (text) return false;
    const svg = node.matches("svg") ? node : node.querySelector("svg");
    return Boolean(svg && svg.querySelector("marker,[marker-end],[marker-start],path,polyline,line")
      && Math.min(svg.getBoundingClientRect().width,svg.getBoundingClientRect().height) <= 64);
  }

  function candidates(root) {
    if (root.matches(".markdown,.prose,main,article") || root.closest("p,pre,table,li") || root.querySelector("pre")) return null;
    const children = [...root.children].filter(node => node.getBoundingClientRect().height > 0 && display(node).visibility !== "hidden");
    if (children.length < 2 || children.length > 50) return null;
    const links = children.filter(connector);
    const parent = display(root);
    const cards = children.filter(node => {
      if (links.includes(node) || node.matches("p,img,svg,canvas,hr,button") || !node.textContent.trim()) return false;
      const style = display(node),box = node.getBoundingClientRect();
      const accent = style.backgroundColor !== parent.backgroundColor && style.backgroundColor !== "rgba(0, 0, 0, 0)";
      const number = [...node.querySelectorAll("span,div,strong,b")].find(leaf => !leaf.children.length && /^\d{1,2}\.?$/.test(leaf.textContent.trim()));
      const textParts = [...node.querySelectorAll("h1,h2,h3,h4,h5,strong,p,span,div")]
        .filter(leaf => !leaf.children.length && leaf.textContent.trim());
      const statusRow=style.display.includes("flex") && style.flexDirection.startsWith("row")
        && node.querySelectorAll("svg").length>=2 && textParts.length>=2;
      const repeated = /grid|flex/.test(parent.display) && textParts.length>=2 &&
        (parseFloat(style.borderTopLeftRadius)>=6 || node.matches("section,article,aside") && style.display!=="inline");
      return box.width >= 75 && box.height >= 20 && (parseFloat(style.borderTopWidth) >= 1 || parseFloat(style.borderBottomWidth)>=1 || accent
        || repeated || statusRow || number && textParts.length >= 2 && (parent.display.includes("flex") || links.length || style.display.includes("flex")));
    });
    const layout = parent.display.includes("grid") ? "grid" : parent.display.includes("flex") && parent.flexDirection.startsWith("row") ? "row" : "column";
    if (cards.length < 2 || cards.length + links.length < children.length - 2 || root.querySelectorAll(controls).length) return null;
    const first=cards[0].getBoundingClientRect();
    const columns=layout==="column" ? 1 : cards.filter(node=>Math.abs(node.getBoundingClientRect().top-first.top)<7).length;
    return { cards, links, extras:children.filter(node => !cards.includes(node) && !links.includes(node)), layout,columns };
  }

  function inspect(root) {
    const group = candidates(root);
    if (!group) return null;
    const groupId = crypto.randomUUID();
    const nodeKeys = new Map([[root, {group:groupId}]]);
    const rows = [];
    const info = group.cards.map((row, index) => {
      const rowId = "step-" + (index+1);
      nodeKeys.set(row,{row:rowId});
      const leaves = [...row.querySelectorAll("div,span,p,h1,h2,h3,h4,h5,h6,strong,b,small,em,output")].filter(node =>
        node.textContent.trim() && !node.children.length && node.getBoundingClientRect().height > 0
        && !node.closest("svg,button,table,.sr-only,.visually-hidden,[role=list],ul,ol"));
      let number = leaves.find(node => /^\d{1,2}\.?$/.test(node.textContent.trim()));
      if (number && Number.parseInt(number.textContent) !== index+1) number = null;
      const selected = leaves.filter(node => node !== number).slice(0,24);
      if (!selected.length) return null;
      const fields = selected.map((node,i)=>{
        const text=node.textContent.trim();
        const type=i===0?"제목":/^(?:p\.?\s*\d+|페이지\s*\d+)/i.test(text)?"참고 페이지"
          :/^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:\s*[\p{L}%°/]+)?$/u.test(text)?"수치·단위":i===1?"설명":"보조 텍스트";
        const key="field-"+i;
        nodeKeys.set(node,{field:key});
        return {key,type,text,path:id(node)};
      });
      if (number) nodeKeys.set(number,{number:""});
      const style = display(row);
      rows.push({id:rowId,template:rowId,fields:fields.map(({key,text})=>({key,text}))});
      return { id:rowId, path:id(row), parentId:groupId, number:number?.textContent.trim(), fields,
        style:{display:style.display,color:style.color,background:style.backgroundColor,border:style.borderTop} };
    });
    if (info.some(row=>!row)) return null;
    const connected = group.cards.slice(0,-1).map((row,i) => {
      let link=row.nextElementSibling;
      return link && link !== group.cards[i+1] && group.links.includes(link) ? link : null;
    });
    const flow = connected.every(Boolean);
    if (flow) connected.forEach((node,i)=>nodeKeys.set(node,{link:String(i)}));
    const numbered = info.every(row=>row.number);
    const resize = !root.querySelector("iframe");
    return {nodeKeys,spec:{version:1,componentId:groupId,type:flow?"flowchart":"card",layout:group.layout,columns:group.columns,
      fields:info,original:rows,numbered,links:flow ? connected.map((node,i)=>({from:rows[i].id,to:rows[i+1].id,path:id(node)})) : [],
      editableRows:resize && !root.querySelector("canvas,.js-plotly-plot,[data-testid*=chart],svg:not([width='24']):not([width='16']) path.js-line"),
      extras:group.extras.map(id)}};
  }
  globalThis.nhcCards = {candidates,inspect};
})();
