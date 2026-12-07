import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const code=["chart-runtime.js","card-runtime.js","interactive-html.js","chart-storage.js"]
  .map(name=>readFileSync(new URL("../extension/"+name,import.meta.url),"utf8")).join("\n");

function backend() {
  const kv=new Map([["credential",{}]]);
  let block={id:"demo-block",type:"embed",parent:{type:"page_id",page_id:"demo-page"},last_edited_time:"version1"};
  let html;
  let updates=0;
  return {
    kv,get html(){return html;},get updates(){return updates;},
    alter:()=>{block.last_edited_time="foreign-change";},
    context(){
      const ctx=vm.createContext({TextEncoder,TextDecoder,btoa,Date,
        crypto:{subtle:{digest:webcrypto.subtle.digest.bind(webcrypto.subtle),decrypt:async()=>new ArrayBuffer(0)}},
        notionHybridMarker:{normalize:id=>id},directBytes:value=>JSON.stringify(value).length,
        readDirectData:async key=>structuredClone(kv.get(key)),writeDirectData:async(key,value)=>kv.set(key,structuredClone(value)),
        changeDirectData:async action=>action(),
        DirectNotion:class {
          async upload(asset) {
            html=new TextDecoder().decode(asset.data);
            return {embed:{type:"file_upload",file_upload:{id:"known-upload"}}};
          }
          async request(method,path,body) {
            assert.equal(path,"/blocks/demo-block");
            if(method==="PATCH"){
              assert.equal(body.embed.file_upload.id,"known-upload");
              block.last_edited_time="version"+(++updates+1);
            }
            return structuredClone(block);
          }
        }});
      vm.runInContext(code,ctx);
      return ctx;
    },
    async remember(visual){
      const ctx=this.context();
      await ctx.rememberCharts("demo-page",{children:[{nhc_asset:0}],assets:[{title:"Saved visual",visual}]},[{type:"embed"}],[block],false);
      return ctx;
    }
  };
}

test("a changed flowchart is serialized and saved to the same embed, then read after restart",async()=>{
  const api=backend();
  const row={id:"step-1",template:"step-1",fields:[{key:"field-0",text:"Review"}]};
  const visual={markup:"<svg></svg>",theme:{dark:false},card:{componentId:"flow-id",editableRows:true,
    original:[row],fields:[{id:"step-1",fields:[{key:"field-0"}]}]}};
  const old=await api.remember(visual);
  const edited={componentId:"flow-id",rows:[{...row,fields:[{key:"field-0",text:"Revised"}]}]};
  assert.equal(await old.saveSavedChart("demo-block",1,undefined,edited),2);
  assert.equal(api.updates,1);
  assert.match(api.html,/"current":\[\{"id":"step-1".*?"Revised"/);
  const next=api.context();
  assert.equal((await next.readSavedChart("demo-block")).visual.card.current[0].fields[0].text,"Revised");
  api.alter();
  await assert.rejects(next.saveSavedChart("demo-block",2,undefined,edited),/블록이 변경/);
  assert.equal(api.updates,1);
});

test("series saves reject invented axes and retain edited data inside the original HTML block",async()=>{
  const api=backend();
  const spec={visualId:"chart-id",type:"line",yType:"linear",series:[{name:"A",rows:[["first",300," K"],["next",320," K"]]}]};
  const w=await api.remember({markup:"<svg></svg>",seriesCharts:[spec]});
  await assert.rejects(w.saveSavedChart("demo-block",1,null,{visualId:"chart-id",series:[[[1,331," K"],["next",320," K"]]]}),/올바르지/);
  assert.equal(await w.saveSavedChart("demo-block",1,null,{visualId:"chart-id",series:[[[ "first",331," K"],["next",320," K"]]]}),2);
  assert.equal(api.updates,1);
  assert.match(api.html,/"currentRows":\[\[\["first",331," K"\]/);
});


test("an editable function saves its coefficient on the existing Notion HTML block",async()=>{
  const api=backend();
  const visual={markup:"<svg></svg>",model:{values:{a:2.4},bindings:[],limits:{a:{min:"0",max:"3",step:".1"}}}};
  const w=await api.remember(visual);
  await assert.rejects(w.saveSavedChart("demo-block",1,null,{values:{a:2.45}}),/범위와 간격/);
  assert.equal(await w.saveSavedChart("demo-block",1,null,{values:{a:3}}),2);
  assert.equal(api.updates,1);
  assert.match(api.html,/"currentValues":\{"a":3\}/);
});
