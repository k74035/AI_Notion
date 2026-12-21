import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {webcrypto} from "node:crypto";
import {readFileSync} from "node:fs";

const code = ["notion-writer.js","notion-direct.js"].map(name =>
  readFileSync(new URL("../extension/"+name, import.meta.url),"utf8")).join("\n");
const block = (type,data) => ({object:"block",type,[type]:data});
const rich = content => [{type:"text",text:{content},annotations:{bold:true}}];
const p = name => block("paragraph",{rich_text:rich(name)});
const bundle = children => ({children,assets:[],format:"nhc-native-v1"});
const position = {type:"after_block",after_block:{id:"anchor"}};
const fresh = () => ({parent:"page",position,inserted:0,errors:[],uploaded:[],rasterized:0});
const clone = value => JSON.parse(JSON.stringify(value));

function server() {
  const lists = new Map([["page",[{id:"anchor"},{id:"later"}]]]);
  const requests = [];
  let next = 0;
  function create(item) {
    const id = "block-"+(++next);
    const data = clone(item[item.type]);
    const children = data.children || [];
    delete data.children;
    lists.set(id,children.map(create));
    return {id,type:item.type,created_time:new Date().toISOString(),has_children:children.length>0,[item.type]:data};
  }
  let loseResponse = false, dropRequest = false, shortReply;
  async function request(method,path,body) {
    const parent = path.split("/")[2];
    const siblings = lists.get(parent);
    assert.ok(siblings,"parent must exist");
    if (method === "GET") {
      const params = new URL("https://mock.invalid"+path).searchParams;
      const start=Number(params.get("start_cursor"))||0, limit=Number(params.get("page_size"))||100;
      return {results:siblings.slice(start,start+limit),has_more:start+limit<siblings.length,next_cursor:String(start+limit)};
    }
    if(dropRequest){dropRequest=false;throw Error("Not sent or not observable");}
    assert.equal(method,"PATCH");
    const size=Buffer.byteLength(JSON.stringify(body));
    assert.ok(size <= 400000);
    assert.ok(body.children.length <= 80);
    let nodes=0;
    function visit(b,depth) {
      nodes++;
      assert.ok(depth<=2);
      const children=b[b.type].children || [];
      assert.ok(children.length<=100);
      if (b.type==="table") assert.ok(children.length>0);
      if (b.type==="column_list") assert.ok(children.length>=2 && children.every(c=>c.column.children.length));
      children.forEach(c=>visit(c,depth+1));
    }
    body.children.forEach(b=>visit(b,0));
    assert.ok(nodes<=1000);
    const found=body.position.type==="after_block" ? siblings.findIndex(s=>s.id===body.position.after_block.id) : -1;
    if (body.position.type==="after_block") assert.ok(found>=0);
    const outcome=shortReply;
    shortReply=undefined;
    const results=body.children.slice(0,outcome?.committed ?? body.children.length).map(create);
    const offset=found>=0 ? found+1 : body.position.type==="start" ? 0 : siblings.length;
    siblings.splice(offset,0,...results);
    requests.push({parent,size,count:results.length,attempted:body.children.length});
    if(loseResponse){loseResponse=false;throw Error("Response lost");}
    if (outcome) return {results:results.slice(0,outcome.returned),has_more:outcome.hasMore};
    return {results};
  }
  function rebuild(row) {
    const children=lists.get(row.id);
    const data={...row[row.type]};
    if(children?.length) data.children=children.map(rebuild);
    return block(row.type,data);
  }
  return {request,requests,lose:()=>{loseResponse=true;},drop:()=>{dropRequest=true;},
    shorten:(committed,returned,hasMore=false)=>{shortReply={committed,returned,hasMore};},
    result:()=>lists.get("page").slice(1,-1).map(rebuild)};
}

function worker(api) {
  const event={addListener(){}};
  const context=vm.createContext({console,TextEncoder,TextDecoder,api,Blob,FormData,
    crypto:{subtle:{decrypt:async()=>new ArrayBuffer(0),digest:webcrypto.subtle.digest.bind(webcrypto.subtle)}},
    chrome:{runtime:{onStartup:event},alarms:{onAlarm:event}},notionHybridMarker:{normalize:x=>x},rememberCharts:async()=>{}});
  vm.runInContext(code+"\nDirectNotion.prototype.request=api.request; globalThis.prepare=prepareDirectCopy;globalThis.write=writeDirectCopy;",context);
  return context;
}

async function transfer(children, restart=false) {
  const api=server();
  let w=worker(api);
  let batch=w.prepare(bundle(children));
  let state=fresh();
  if(restart) {
    let snapshot;
    await assert.rejects(w.write({},"page",[],batch,false,state,async()=>{
      if(!state.pending && state.inserted && !snapshot) {snapshot=clone(state);throw Error("worker stopped");}
    }),/worker stopped/);
    w=worker(api);
    state=snapshot;
    batch=clone(batch);
  }
  const result=await w.write({},"page",[],batch,false,state,async()=>{});
  assert.equal(result.phase,"done");
  assert.deepEqual(api.result(),clone(batch.children));
  return {api,batch};
}

for (const size of [99,100,101,250,1000]) test(size+" ordered blocks inside an existing page", async()=>{
  const {api}=await transfer(Array.from({length:size},(_,i)=>p(String(i))),size===250);
  assert.equal(api.requests.length,Math.ceil(size/80));
});

test("5-level ordered lists, toggle, callout and 250-row table survive worker checkpoint recovery", async()=>{
  const table=block("table",{table_width:1,children:Array.from({length:250},(_,i)=>block("table_row",{cells:[rich(String(i))]}))});
  let nested=table;
  for(const type of ["bulleted_list_item","toggle","callout","numbered_list_item","to_do"])
    nested=block(type,{rich_text:rich(type),children:[p("before"),nested,p("after")]});
  const {api}=await transfer([nested,p("end")],true);
  assert.ok(api.requests.length>=8);
});

test("large Unicode code is lossless and preserves formatting",async()=>{
  const source="    print('한글🙂')\n".repeat(36000);
  const {batch,api}=await transfer([block("code",{language:"python",rich_text:rich(source)})]);
  assert.ok(api.requests.length>1);
  assert.equal(batch.children.flatMap(b=>b.code.rich_text.map(r=>r.text.content)).join(""),source);
  for(const b of batch.children) {
    assert.ok(b.code.rich_text.length<=100);
    assert.ok(b.code.rich_text.every(r=>r.annotations.bold && r.text.content.length<=2000));
  }
});

test("columns seeded with original content retain descendants and sibling order",async()=>{
  const nested=block("bulleted_list_item",{rich_text:rich("item"),children:[p("subitem")]});
  const column=(first)=>block("column",{width_ratio:.5,children:[first,p("end")]});
  const columns=block("column_list",{children:[column(nested),column(p("other"))]});
  await transfer([columns]);
  await transfer([block("callout",{rich_text:rich("Report"),color:"gray_background",
    children:[p("Before metrics"),columns,block("equation",{expression:"x^2"}),p("After metrics")]}),p("end")]);
});
test("oversize indivisible equations fail before writing",()=>{
  const api=server();
  assert.throws(()=>worker(api).prepare(bundle([block("equation",{expression:"x".repeat(1001)})])),/제한/);
  assert.equal(api.requests.length,0);
});

test("failed uploads cannot insert a page of placeholders, even after approval",()=>{
  const w=worker(server());
  const onlyFailures=[block("quote",{rich_text:[],children:[p("[이미지 1 준비 실패]"),{nhc_asset:0}]})];
  const state={uploaded:[p("[시각 자료 1 업로드 실패]")],errors:[{assetIndex:1}],approved:1};
  assert.throws(()=>w.directApproval(bundle(onlyFailures),state),/본문이나 파일/);
  state.approved=0;
  assert.equal(w.directApproval(bundle([p("keep"),...onlyFailures]),state).phase,"approval");
});


for (const marker of ["[첨부 자료 [최종].pdf 준비 실패]", "[이미지 준비 실패]", "[시각화 3 준비 실패] [그림 3]"]) {
  test("failure markers alone cannot authorize insertion: "+marker,()=>{
    const w=worker(server());
    const batch={...bundle([p(marker)]),warnings:{preparationFailed:1},autoPartial:true};
    assert.throws(()=>w.directApproval(batch,{...fresh(),errors:[{assetIndex:1}]}),/본문이나 파일/);
    assert.throws(()=>w.directApproval(batch,fresh()),/본문이나 파일/);
  });
}

test("real text between attachment markers still allows partial approval",()=>{
  const w=worker(server());
  const batch=bundle([p("[첨부 a.pdf 준비 실패]실제 본문[첨부 b.pdf 준비 실패]")]);
  assert.equal(w.directApproval(batch,{...fresh(),errors:[{assetIndex:1}]}).phase,"approval");
});

test("preparation failures allow real content and successful files without extra approval",()=>{
  const w=worker(server());
  const marker=p("[이미지 준비 실패]");
  const batch={...bundle([marker]),warnings:{preparationFailed:1}};
  assert.equal(w.directApproval(bundle([marker]),fresh()),null);
  assert.equal(w.directApproval({...batch,children:[marker,p("본문")]},fresh()),null);
  assert.equal(w.directApproval({...batch,children:[marker,{nhc_asset:0}]},
    {...fresh(),uploaded:[block("file",{type:"file_upload",file_upload:{id:"media"}})]}),null);
});

const remoteBatch = {
  ...bundle([p("본문"),{nhc_asset:0}]), warnings:{},
  assets:[{type:"remote",mediaType:"image",url:"https://example.invalid/image.png",filename:"image.png"}]
};

for (const transport of ["network","timeout"]) test("remote import resumes after "+transport,async()=>{
  const api=server();
  const state=fresh();
  const failure=Object.assign(Error(transport),{status:0,transport});
  const calls=[];
  let interrupted=false;
  const mock={request:async(method,path,body)=>{
    if (!path.startsWith("/file_uploads")) return api.request(method,path,body);
    calls.push(method+" "+path);
    if (method==="POST" && transport==="timeout") return {id:"media",status:"pending"};
    if (!interrupted) { interrupted=true; throw failure; }
    return {id:"media",status:"uploaded"};
  }};
  const w=worker(mock);
  w.setTimeout=resolve=>resolve();
  let snapshot=clone(state);
  await assert.rejects(w.write({},"page",[],remoteBatch,false,state,async()=>{snapshot=clone(state);}),e=>e===failure);
  assert.equal(api.requests.length,0);
  assert.equal(state.uploaded.length,0);
  assert.equal(state.errors.length,0);
  const resumed=worker(mock);
  resumed.setTimeout=w.setTimeout;
  const result=await resumed.write({},"page",[],remoteBatch,false,snapshot,async()=>{});
  assert.equal(result.phase,"done");
  assert.equal(api.requests.length,1);
  assert.equal(api.result()[1].image.type,"file_upload");
  assert.deepEqual(calls,transport==="timeout"
    ? ["POST /file_uploads","GET /file_uploads/media","GET /file_uploads/media"]
    : ["POST /file_uploads","POST /file_uploads"]);
});

test("ordinary upload failure still requests partial approval on status zero",async()=>{
  const w=worker({request:async()=>{throw Object.assign(Error("network"),{status:0});}});
  const batch={...remoteBatch,assets:[{type:"image",kind:"png"}]};
  const result=await w.write({},"page",[],batch,false,fresh(),async()=>{});
  assert.equal(result.phase,"approval");
  assert.equal(result.errors[0].status,0);
});

test("explicit remote import rejection still permits an external link",async()=>{
  const api=server();
  const w=worker({request:(method,...args)=>method==="POST"
    ? Promise.reject(Object.assign(Error("unsupported"),{status:422})) : api.request(method,...args)});
  const result=await w.write({},"page",[],remoteBatch,false,fresh(),async()=>{});
  assert.equal(result.assets[0].route,"external_link");
  assert.equal(api.result()[1].image.external.url,remoteBatch.assets[0].url);
});

test("an 80-block response loss is reconciled before the next batch without inserting again",async()=>{
  const api=server(),w=worker(api), state=fresh();
  const rows=Array.from({length:101},(_,i)=>p("stage "+i));
  const bytes=Buffer.byteLength(JSON.stringify({children:rows.slice(0,80),position}));
  const pad=13949-bytes;
  assert.ok(pad>=0);
  rows[0].paragraph.rich_text[0].text.content+="x".repeat(Math.floor(pad/2));
  rows[1].paragraph.rich_text[0].text.content+="x".repeat(Math.ceil(pad/2));
  api.lose();
  const result=await w.write({},"page",[],w.prepare(bundle(rows)),false,state,async()=>{},"fixture");
  assert.equal(result.batches[0].reconciliation,"confirmed");
  assert.equal(result.batches[0].bytes,13949);
  assert.deepEqual(api.requests.map(r=>r.count),[80,21]);
  assert.deepEqual(api.result(),rows);
});

test("a missing response never replays the same patch when verification is inconclusive",async()=>{
  const api=server(),w=worker(api),state=fresh(),batch=w.prepare(bundle([p("test")]));
  api.drop();
  await assert.rejects(w.write({},"page",[],batch,false,state,async()=>{}),/중복/);
  await assert.rejects(worker(api).write({},"page",[],batch,false,clone(state),async()=>{}),/중복/);
  assert.equal(api.requests.length,0);
});

for (const committed of [79,80]) test("a short successful mixed batch confirms "+committed+" existing blocks and pastes through section 16",async()=>{
  const api=server();
  const request=api.request;
  const uploadRequests=[];
  api.request=async(method,path,body)=>{
    if (method==="POST") {
      uploadRequests.push(path);
      if (path==="/file_uploads") return {id:"upload-"+uploadRequests.length};
      if (path.endsWith("/send")) return {status:"uploaded"};
      assert.fail("Unexpected creation: "+path);
    }
    return request(method,path,body);
  };
  const w=worker(api),state=fresh();
  const generated=[];
  w.notionHybridBuildHtml=async(visual,dark,options)=>{
    generated.push([visual.widget.kind,options.compactCharts]);
    return "<!doctype html>";
  };
  const verificationRows=[{id:"T01",label:"Check chart",state:"PASS"}];
  const assets=[{kind:"progress",tasks:[{label:"CAD Geometry",checked:true}]},{kind:"validation",rows:verificationRows}]
    .map(widget=>({type:"visual",visual:{width:200,height:200,markup:"<svg></svg>",widget}}));
  const rows=Array.from({length:102},(_,i)=>p("row "+i));
  rows[55]={nhc_asset:0};
  rows[101]=p("16. END OF TEST");
  rows[100]={nhc_asset:1};
  api.shorten(committed,79);
  const result=await w.write({},"page",[],w.prepare({...bundle(rows),assets}),false,state,async()=>{},"fixture");
  assert.equal(result.phase,"done");
  assert.equal(result.batches[0].confirmedBlocks,committed);
  assert.equal(result.batches[0].responseBlocks,79);
  assert.deepEqual(api.requests.map(r=>r.attempted),[80,102-committed]);
  assert.deepEqual(generated,[["progress",true],["validation",true]]);
  assert.deepEqual(api.result().map(item=>item.type==="embed" ? item.embed.file_upload.id : item.paragraph.rich_text[0].text.content),
    rows.map((item,i)=>i===55 ? "upload-1" : i===100 ? "upload-3" : item.paragraph.rich_text[0].text.content));
});

test("a paginated append response cannot authorize replaying its unconfirmed suffix",async()=>{
  const api=server(),w=worker(api),state=fresh(),batch=w.prepare(bundle([p("a"),p("b")]));
  api.shorten(1,1,true);
  await assert.rejects(w.write({},"page",[],batch,false,state,async()=>{}),/중복/);
  assert.equal(api.requests.length,1);
});

test("storage failure after the remote response recovers the saved pre-request journal",async()=>{
  const api=server(),w=worker(api),state=fresh(),rows=[p("Keep once")],batch=w.prepare(bundle(rows));
  let snapshot;
  await assert.rejects(w.write({},"page",[],batch,false,state,async()=>{
    if(state.journal?.state==="prepared")snapshot=clone(state);
    if(state.journal?.state==="responded")throw Error("Disk write failed");
  }),/Disk write failed/);
  await worker(api).write({},"page",[],batch,false,snapshot,async()=>{});
  assert.equal(api.requests.length,1);
  assert.deepEqual(api.result(),rows);
});
