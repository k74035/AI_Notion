(() => {
  const marker = globalThis.notionHybridMarker;
  const blockSelector = "[data-block-id]";
  const editableSelector = '[contenteditable="true"],[contenteditable="plaintext-only"],[data-content-editable-leaf="true"]';
  const checkSelector = 'input[type="checkbox"],[role="checkbox"]';
  const labelPattern = /^((?:진행률|progress)\s*:\s*)(\d{1,3})(?:\.(\d{1,2}))?\s*%$/i;
  const outputClass = "nhc-checklist-value";
  const tracked = new Map();
  let pageId, visibleIds=[], remote=new Map(), remoteKey, retry, revision=0;
  const style = document.createElement("style");
  style.textContent =
    "[data-nhc-checklist-host]{position:relative}" +
    "[data-nhc-checklist-host]:not(:focus-within)>[data-nhc-checklist-text]{opacity:0}" +
    ".nhc-checklist-value{position:absolute;inset:0;pointer-events:none;white-space:pre-wrap}" +
    "[data-nhc-checklist-host]:focus-within>.nhc-checklist-value{visibility:hidden}";

  const idOf = block => marker.normalize(block?.getAttribute("data-block-id"));
  function checkboxValue(block) {
    const check = block.matches(checkSelector) ? block : block.querySelector(checkSelector);
    if (!check || idOf(check.closest(blockSelector))!==idOf(block)) return null;
    const value = check.matches("input") ? String(check.checked) : check.getAttribute("aria-checked") || check.dataset.state;
    if (["true","checked"].includes(value)) return true;
    if (["false","unchecked","mixed","indeterminate"].includes(value)) return false;
    return null;
  }

  function blocksBefore(block) {
    for (let root=block, depth=0; root?.parentElement && depth<4; root=root.parentElement,depth++) {
      const states=[];
      for (let row=root.previousElementSibling; row && states.length<100; row=row.previousElementSibling) {
        const item=row.matches(blockSelector) ? row : row.querySelector(blockSelector);
        if (!item || (!idOf(item) && !item.getAttribute("data-block-id"))) break;
        const checked=checkboxValue(item);
        if (checked===null) break;
        states.push(checked);
      }
      if(states.length>=2)return states;
      // A purely presentational row wrapper may house the real block and
      // have the row siblings. Never climb out of a group of Notion blocks.
      const parent=root.parentElement;
      if(parent.matches(".notion-page-content,[role=main]")||[...parent.children].some(node=>
        node!==root && (node.matches(blockSelector)||node.querySelector(blockSelector)))) break;
    }
    return [];
  }

  function showProgress(editable, value) {
    const parent=editable.parentElement;
    let output=tracked.get(editable);
    if (!output || output.parentElement!==parent) {
      output?.remove();
      output=document.createElement("output");
      output.className=outputClass;
      output.setAttribute("aria-live","polite");
      const computed=getComputedStyle(editable);
      output.style.font=computed.font;
      output.style.color=computed.color;
      parent.setAttribute("data-nhc-checklist-host","");
      editable.setAttribute("data-nhc-checklist-text","");
      parent.append(output);
      tracked.set(editable,output);
    }
    if(output.textContent!==value)output.textContent=value;
  }

  async function refresh(schedule) {
    if(!pageId || !visibleIds.length)return;
    const stamp=++revision;
    try {
      const response=await globalThis.notionHybridRequest("NHC_PAGE_PROGRESS",{ids:visibleIds});
      if(stamp!==revision)return;
      remote=new Map(response.groups.map(group=>[group.id,group.tasks]));
      schedule();
    } catch { /* Without the API connection, local Notion checkbox states still work. */ }
  }

  function scan(schedule) {
    const current=new Set(), pending=new Set();
    const active=marker.pageId(new URL(location.href));
    if(active!==pageId){
      pageId=active;
      remote=new Map();
      remoteKey=undefined;
      revision++;
    }
    let pageBlocks;
    for(const editable of document.querySelectorAll(editableSelector)){
      if(editable.childElementCount>12 || editable.textContent.length>75
        || editable.querySelector(editableSelector+","+blockSelector))continue;
      const label=labelPattern.exec(editable.textContent.replace(/[\u200b\ufeff]/g,"").trim());
      if(!label)continue;
      const block=editable.closest(blockSelector);
      if(!block)continue;
      const id=idOf(block);
      let states=blocksBefore(block);
      if(id){
        pending.add(id);
        const tasks=remote.get(id);
        if(tasks?.length){
          pageBlocks ||= new Map([...document.querySelectorAll(blockSelector)].filter(idOf).map(node=>[idOf(node),node]));
          states=tasks.map(task=>pageBlocks.has(task.id) ? checkboxValue(pageBlocks.get(task.id)) ?? task.checked : task.checked);
        }
      }
      if(states.length<2)continue;
      const completed=states.filter(Boolean).length;
      showProgress(editable,label[1]+(100*completed/states.length).toFixed(label[3]?.length||0)+"%");
      current.add(editable);
    }
    for(const [editable,output] of tracked){
      if(current.has(editable))continue;
      output.parentElement?.removeAttribute("data-nhc-checklist-host");
      editable.removeAttribute("data-nhc-checklist-text");
      output.remove();
      tracked.delete(editable);
    }
    visibleIds=[...pending].slice(0,32);
    const key=visibleIds.join();
    if(remoteKey!==key){
      remoteKey=key;
      void refresh(schedule);
    }
  }

  function start() {
    document.head.append(style);
    let scheduled=false;
    function schedule(){
      if(scheduled)return;
      scheduled=true;
      requestAnimationFrame(()=>{scheduled=false;scan(schedule);});
    }
    const observer=new MutationObserver(records=>{
      if(records.some(({target})=>!(target instanceof Element ? target : target.parentElement)?.closest("."+outputClass)))schedule();
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,
      attributeFilter:["aria-checked","checked","data-state","data-block-id"]});
    function changed(event){
      if(!(event.target instanceof Element) || !event.target.closest(checkSelector+",.notion-to_do-block"))return;
      schedule();
      clearTimeout(retry);
      retry=setTimeout(()=>{
        void refresh(schedule);
        retry=setTimeout(()=>void refresh(schedule),1000);
      },420);
    }
    document.addEventListener("change",changed,true);
    document.addEventListener("click",changed,true);
    window.addEventListener("popstate",schedule);
    schedule();
  }

  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});
  else start();
})();
