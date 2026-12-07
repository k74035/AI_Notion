import { mixedAnswer, mockChat, controlAnswer, stressAnswer, stressCases } from "./stress-fixtures.mjs";
import { crc32, deflateRawSync } from "node:zlib";
import { spawn } from "node:child_process";
import { readFile, writeFile, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const extension = process.env.NHC_BASELINE_EXTENSION || resolve(import.meta.dirname, "..", "extension");
const chrome = process.argv[2];
if (!chrome) throw new Error("Usage: node tests/chrome.mjs /path/to/chrome-for-testing");
const profile = await mkdtemp(join(tmpdir(), "nhc-cft-"));

const processHandle = spawn(chrome, [
  "--headless=new", ...(process.env.NHC_TEST_NO_SANDBOX === "1" ? ["--no-sandbox"] : []), "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
  "--remote-debugging-port=0", "--user-data-dir=" + profile, "--disable-extensions-except=" + extension,
  "--load-extension=" + extension, "about:blank"
], { windowsHide: true, stdio: ["ignore", "ignore", "inherit"] });

function workbookFixture() {
  const files = {
    "xl/workbook.xml": '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Category</t></is></c><c r="B1" t="inlineStr"><is><t>Value</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Alpha</t></is></c><c r="B2"><v>17.125</v></c></row></sheetData></worksheet>'
  };
  const directory = [];
  const records = [];
  let offset = 0;
  for (const [name, xml] of Object.entries(files)) {
    const filename = Buffer.from(name);
    const raw = Buffer.from(xml);
    const body = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    local.subarray(4, 30).copy(central, 6);
    central.writeUInt32LE(offset, 42);
    records.push(local, filename, body);
    directory.push(central, filename);
    offset += local.length + filename.length + body.length;
  }
  const footer = Buffer.alloc(22);
  footer.writeUInt32LE(0x06054b50, 0);
  footer.writeUInt16LE(Object.keys(files).length, 8);
  footer.writeUInt16LE(Object.keys(files).length, 10);
  footer.writeUInt32LE(directory.reduce((total, part) => total + part.length, 0), 12);
  footer.writeUInt32LE(offset, 16);
  return Buffer.concat([...records, ...directory, footer]).toString("base64");
}

async function until(label, check) {
  const deadline = Date.now() + (label.includes("stress") ? 120000 : 20000);
  let last = "";
  while (Date.now() < deadline) {
    try { const value = await check(); if (value) return value; } catch (error) { last = error.message; }
    await pause(100);
  }
  throw new Error(label + ": " + last);
}

let socket;
try {
  const url = await until("Chrome DevTools is unavailable", async () => {
    const port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/)[0];
    const result = await fetch("http://127.0.0.1:" + port + "/json/version", { signal: AbortSignal.timeout(700) });
    return (await result.json()).webSocketDebuggerUrl;
  });
  socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once:true });
    socket.addEventListener("error", reject, { once:true });
  });
  let number = 0;
  const waiting = new Map(), contexts = new Map(), listener = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id) waiting.get(message.id)?.(message);
    else {
      if (message.method === "Runtime.executionContextCreated") {
        const list = contexts.get(message.sessionId) || [];
        list.push(message.params.context);
        contexts.set(message.sessionId, list);
      }
      if (message.method === "Runtime.executionContextsCleared") contexts.set(message.sessionId, []);
      listener.get(message.sessionId)?.(message);
    }
  });
  async function call(method, params = {}, sessionId) {
    const id = ++number;
    const result = new Promise((resolve) => waiting.set(id, resolve));
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? {sessionId}: {}) }));
    try {
      const reply = await Promise.race([result, pause(6000, null, { ref: false })]);
      if (!reply || reply.error) throw new Error(method + " " + (reply?.error?.message || "timeout"));
      return reply.result;
    } finally { waiting.delete(id); }
  }
  async function page(url, html = null, library = null) {
    const { targetId } = await call("Target.createTarget", {url:"about:blank"});
    const { sessionId } = await call("Target.attachToTarget", {targetId, flatten:true});
    await call("Runtime.enable", {}, sessionId);
    if (html) {
      listener.set(sessionId, (message) => {
        if (message.method !== "Fetch.requestPaused") return;
        const {requestId, request} = message.params;
        if (request.url === url) void call("Fetch.fulfillRequest", {
          requestId, responseCode: 200, responseHeaders: [{name:"Content-Type", value:"text/html; charset=utf-8"}],
          body: Buffer.from(html, "utf8").toString("base64")
        }, sessionId);
        else if (library && request.url === "https://chatgpt.com/test-plotly.js") void call("Fetch.fulfillRequest", {
          requestId, responseCode: 200, responseHeaders: [{name:"Content-Type", value:"application/javascript"}],
          body: Buffer.from(library).toString("base64")
        }, sessionId);
        else void call("Fetch.failRequest", {requestId, errorReason:"BlockedByClient"}, sessionId);
      });
      await call("Fetch.enable", {patterns:[{urlPattern:"*"}]}, sessionId);
    }
    const nav = await call("Page.navigate", {url}, sessionId);
    if (nav.errorText) throw new Error("Page navigation failed: " + nav.errorText + " " + url);
    return sessionId;
  }
  async function evalWorld(session, expression, contextId) {
    const result = await call("Runtime.evaluate", {expression, awaitPromise:true, returnByValue:true, userGesture:true, ...(contextId ? {contextId}:{})}, session);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  const ownWorld = (session, test) => until("extension isolated world not found", async () => {
    for (const context of (contexts.get(session) || []).filter((entry) => !entry.auxData?.isDefault)) {
      try { if (await evalWorld(session, test, context.id)) return context.id; } catch {}
    }
    return null;
  });
  const requests = [], patches = [], testToken = "ntn_test_".padEnd(650, "Q");
  const pageId = "01234567-89ab-cdef-0123-456789abcdef";
  const anchor = "11111111-2222-4333-8444-555555555555";
  const uploadId = (n) => "12345678-1234-1234-1234-" + String(n).padStart(12, "0");
  const uploads = [];
  let rejectNextHtml = false;
  let rejectEmbedAppend = false;
  let rejectSendOnce = false;
  let rateLimitOnce = false;
  let appendFailure = null;
  let appendFailureAfter = Infinity;
  let dropAppend = false;
  let nested = false;
  const listId = "12345678-2222-4333-8444-555555555555";
  const targetParents = [];
  const knownBlocks = new Map();
  const siblingBlocks = new Map([[pageId,[{id:anchor},{id:listId}]], [listId,[{id:anchor}]]]);
  let mockId=0;
  const updatedBlocks = [];
  const externalUploads = new Set();
  async function answerMock(fetchRequest, worker, respond) {
    const { requestId, request } = fetchRequest;
    const path = new URL(request.url).pathname;
    const auth = Object.entries(request.headers || {}).find(([name]) => name.toLowerCase() === "authorization")?.[1];
    let data, status = 200;
    requests.push({ path, method: request.method, headers: request.headers, body: request.postData });
    if (auth !== "Bearer " + testToken) [status, data] = [401, { code: "unauthorized" }];
    else if (path === "/v1/users/me") data = { object: "user" };
    else if (path === "/v1/pages/" + pageId) data = { object: "page", id: pageId };
    else if (path === "/v1/blocks/" + anchor) data = { parent: nested ? { type: "block_id", block_id: listId } : { type: "page_id", page_id: pageId } };
    else if (path === "/v1/blocks/" + listId) data = { type: "bulleted_list_item", parent: { type: "page_id", page_id: pageId } };
    else if (path === "/v1/file_uploads" && request.method === "POST") {
      const file = JSON.parse(request.postData);
      uploads.push(file);
      if (file.mode==="external_url") {
        if (file.external_url.includes("external-four")) [status,data]=[400,{code:"validation_error"}];
        else { const id=uploadId(uploads.length);externalUploads.add(id);data={id,status:"pending"}; }
      } else if (file.content_type === "text/html" && rejectNextHtml) {
        rejectNextHtml = false;
        [status, data] = [415, { code: "unsupported_media_type" }];
      } else data = { id: uploadId(uploads.length) };
    }
    else if (/^\/v1\/file_uploads\/[0-9a-f-]+\/send$/.test(path) && request.method === "POST") {
      if (rateLimitOnce) { rateLimitOnce = false; [status,data] = [429,{code:"rate_limited"}]; }
      else if (rejectSendOnce) { rejectSendOnce = false; [status,data] = [415,{code:"unsupported_media_type"}]; }
      else data = { status: "uploaded" };
    }
    else if (request.method==="GET" && externalUploads.has(path.split("/").at(-1))) data={id:path.split("/").at(-1),status:"uploaded"};
    else if (request.method === "GET" && path.endsWith("/children")) {
      const parent = path.split("/")[3];
      const siblings = siblingBlocks.get(parent) || [];
      const params = new URL(request.url).searchParams;
      const cursor = Number(params.get("start_cursor")) || 0;
      const limit = Number(params.get("page_size")) || 100;
      data = { results:siblings.slice(cursor,cursor+limit), has_more:cursor+limit<siblings.length, next_cursor:String(cursor+limit) };
    }
    else if (request.method === "GET" && knownBlocks.has(path)) data = knownBlocks.get(path);
    else if (request.method === "PATCH" && knownBlocks.has(path)) {
      const body = JSON.parse(request.postData);
      updatedBlocks.push(body);
      const known = knownBlocks.get(path);
      data = { ...known, embed: body.embed, last_edited_time: "2026-12-05T08:01:00.000Z" };
      knownBlocks.set(path, data);
    }
    else if (request.method === "PATCH" && path.endsWith("/children") && siblingBlocks.has(path.split("/")[3])) {
      const entry = JSON.parse(request.postData);
      if (dropAppend) {
        dropAppend = false;
        if (respond) return respond({networkError:true});
        await call("Fetch.failRequest", { requestId, errorReason: "ConnectionReset" }, worker);
        return;
      }
      if (appendFailure && patches.length >= appendFailureAfter) {
        status = appendFailure;
        appendFailure = null;
        data = { code: "injected_test_failure" };
      } else if (rejectEmbedAppend) {
        rejectEmbedAppend = false;
        [status, data] = [400, {code: "validation_error", message: "body.children[4].embed.file_upload is unsupported"}];
      } else {
        targetParents.push(path.split("/")[3]);
        patches.push(entry);
        const parent = path.split("/")[3];
        function materialize(child,owner) {
          const id = "fedcba98-4321-4abc-8def-" + String(++mockId).padStart(12,"0");
          const value = { ...child[child.type] };
          const descendants = value.children || [];
          delete value.children;
          const result = { ...child, [child.type]:value,id,parent:{type:"block_id",block_id:owner},
            created_time:new Date().toISOString(),has_children:descendants.length>0,last_edited_time:"2026-12-05T08:00:00.000Z" };
          siblingBlocks.set(id,descendants.map(node=>materialize(node,id)));
          knownBlocks.set("/v1/blocks/" + id, result);
          return result;
        }
        const results=entry.children.map(child=>materialize(child,parent));
        const list=siblingBlocks.get(parent);
        const offset=entry.position?.type==="after_block"?list.findIndex(node=>node.id===entry.position.after_block.id)+1:
          entry.position?.type==="start"?0:list.length;
        list.splice(offset,0,...results);
        entry.lastId=results.at(-1)?.id;
        data={results};
      }
    } else [status, data] = [404, { code: "object_not_found" }];
    if (respond) return respond({status,data});
    await call("Fetch.fulfillRequest", { requestId, responseCode: status, responseHeaders: [
      { name: "Content-Type", value: "application/json" }, ...(status === 429 ? [{name:"Retry-After",value:"0"}] : [])
    ], body: Buffer.from(JSON.stringify(data)).toString("base64") }, worker);
  }
  const extensionSession = await until("MV3 service worker not registered", async () => {
    const {targetInfos} = await call("Target.getTargets");
    for (const entry of targetInfos.filter((item) => item.type === "service_worker" && item.url.startsWith("chrome-extension://"))) {
      const worker = await call("Target.attachToTarget", { targetId: entry.targetId, flatten: true });
      const name = await evalWorld(worker.sessionId, "chrome.runtime.getManifest().name");
      if (name === "ChatGPT to Notion Hybrid Copy") {
        return { id: new URL(entry.url).hostname, session: worker.sessionId };
      }
      await call("Target.detachFromTarget", {sessionId:worker.sessionId});
    }
    return null;
  });
  const {id} = extensionSession;
  let worker = extensionSession.session;
  listener.set(worker, (message) => {
    if (message.method === "Fetch.requestPaused") void answerMock(message.params, worker).catch(console.error);
  });
  await call("Fetch.enable", {patterns:[{urlPattern:"https://api.notion.com/*"}]}, worker);
  await evalWorld(worker, "(async()=>{const original=globalThis.fetch; globalThis.uploadedHTML=[]; globalThis.fetch=async (url, init)=>{const file=init?.body instanceof FormData && init.body.get('file'); if(file?.type === 'text/html') globalThis.uploadedHTML.push(await file.text()); return original(url,init);}; return true;})()");
  const optionUrl = "chrome-extension://" + id + "/options.html";
  const opt = await page(optionUrl);
  await until("options did not load", () => evalWorld(opt, "document.querySelector('#direct-connect')?.disabled === false"));
  await evalWorld(opt, "document.querySelector('#token').value='ntn_wrong_token_12345'; document.querySelector('#direct-setup').requestSubmit(); true");
  await until("invalid PAT was not rejected", async () => (await evalWorld(opt, "document.querySelector('#direct-status')?.textContent || ''")).includes("만료"));
  await evalWorld(opt, "document.querySelector('#token').value=" + JSON.stringify("\u200B" + testToken.slice(0, 20) + "\u200E" + testToken.slice(20) + "\u2060") + "; document.querySelector('#direct-setup').requestSubmit(); true");
  try {
    await until("direct connection did not succeed", async () => (await evalWorld(opt, "document.querySelector('#direct-status')?.textContent || ''")) === "Chrome에서 연결되었습니다.");
  } catch (error) {
    throw new Error(error.message + " — " + await evalWorld(opt, "document.querySelector('#direct-status')?.textContent || ''"));
  }
  const secondOptions = await page(optionUrl);
  await until("direct connection did not persist", async () => (await evalWorld(secondOptions, "document.querySelector('#direct-status')?.textContent || ''")) === "Chrome에서 연결되었습니다.");
  const storedEncrypted = await evalWorld(worker, "(async()=>{const stored=await readDirectData('credential'); return stored.key.extractable === false && stored.secret instanceof ArrayBuffer && !stored.token;})()");
  if (!storedEncrypted || requests.length !== 2 || requests.some((item) => item.path !== "/v1/users/me")) throw new Error("Connection storage or network boundary failed.");
  async function classify(variant, slider) {
    const session = await page("https://chatgpt.com/c/mixed-" + variant + "-" + slider, mixedAnswer(variant,slider));
    const world = await ownWorld(session, "typeof nhcImageExtractor !== 'undefined'");
    await call("Page.bringToFront",{},session);
    const run = expression => evalWorld(session,expression,world);
    await run(`(()=>{
      const render=notionHybridPreview.readVisualAssets;
      notionHybridPreview.readVisualAssets=(node,...args)=>{
        if(node.hasAttribute("data-fixture-broken")) throw Error("fixture_asset_failure");
        return render(node,...args);
      };
      const send=chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage=(message,...args)=>message.type==="CAPTURE_VISIBLE"?Promise.resolve({ok:false,error:"fixture_capture_failed"}):send(message,...args);
      navigator.clipboard.writeText=async json=>{globalThis.fixtureReport=JSON.parse(json)};
    })()`);
    const action = "document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
    await until("N button missing from mixed fixture",()=>run("Boolean("+action+")"));
    await run(action+".dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));true");
    const panel="document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]')";
    await until("mixed preview missing",async()=>{
      const state=await run("["+panel+"?.querySelector('iframe')?.srcdoc?.length,"+panel+"?.querySelector('[role=status]')?.textContent]");
      if(!state[0]) throw Error(state[1]||"waiting");
      return true;
    });
    await run("[..."+panel+".querySelectorAll('button')].find(b=>b.textContent==='진단 복사').click();true");
    const report=await run("fixtureReport");
    const blocks=await evalWorld(worker,"readDirectData("+JSON.stringify("draft:"+report.packageId)+").then(b=>b.children)");
    const media=report.diagnostics;
    if(process.env.NHC_BASELINE_EXTENSION) {
      if(report.nativeBlocks!==1 || report.codeBlocks!==0 || report.mediaBytes!==0 || media.length!==1 || media[0].fallbackReason!=="multiple_frames" || media[0].errorCode!=="rasterization_failed") throw Error("Baseline mismatch: "+JSON.stringify(report));
      console.log("BASELINE: 1 placeholder, 0 code, 0 bytes; multiple_frames then rasterization_failed.");
    } else {
      const kinds=blocks.map(b=>b.type||"asset");
      const code=blocks.find(b=>b.type==="code")?.code;
      const text=b=>b[b.type]?.rich_text?.map(v=>v.text.content).join("");
      if(kinds.join()!=="heading_2,paragraph,asset,paragraph,asset,asset,asset,asset,asset,asset,paragraph,asset,code,table,paragraph"
        || text(blocks[1])!=="Introduction" || text(blocks[3])!=="Middle" || text(blocks.at(-1))!=="END OF TEST"
        || code?.language!=="python" || code.rich_text.map(t=>t.text.content).join("")!=="if ready:\n\n    send()"
        || blocks.at(-2).table.children[0].table_row.cells[0][0].text.content!=="Cell value"
        || report.nativeBlocks!==6 || report.codeBlocks!==1 || media.filter(d=>d.source==="original_image").length!==4
        || media.filter(d=>d.status==="failed").length!==1 || media.length!==9 || !report.integrity?.ok)
        throw Error("Mixed package mismatch: "+JSON.stringify({kinds,report,code}));
      if(!media.every(d=>d.sanitizedSelector && d.selectedTag && d.classificationReason && d.descendantBlockCounts)) throw Error("Missing boundary diagnostics");
      console.log("PASS mixed "+variant+" slider="+slider+": 6 native, 4 images, 5 visuals including 1 isolated failure; END OF TEST preserved.");
    }
    if (variant === "rows" && !process.env.NHC_BASELINE_EXTENSION) {
      await run(`(() => {
        const build = globalThis.notionHybridBlocks;
        globalThis.notionHybridBlocks = (...args) => {
          const packet = build(...args);
          const media = packet.children.filter(item => Object.hasOwn(item, "nhc_asset"));
          [media[0].nhc_asset, media.at(-1).nhc_asset] = [media.at(-1).nhc_asset, media[0].nhc_asset];
          return packet;
        };
      })()`);
      const button = label => "[..."+panel+".querySelectorAll('button')].find(b=>b.textContent==="+JSON.stringify(label)+")";
      await run(button("미리보기 갱신")+".click();true");
      await until("Media reordering was not blocked", () => run(panel+".querySelector('[role=status]').textContent.includes('media_order')"));
      if (!await run(button("Notion에 복사")+".disabled")) throw Error("Invalid package still copyable");
      await run(button("진단 복사")+".click();true");
      const invalid = await run("fixtureReport");
      if (invalid.integrity.ok || invalid.integrity.reason !== "media_order" || await evalWorld(worker,"readDirectData("+JSON.stringify("draft:"+invalid.packageId)+").then(Boolean)")) throw Error("Integrity guard exposed invalid draft");
      console.log("PASS: reordered media blocked before staging, with a diagnostic and copy disabled.");
    }
    await run("[..."+panel+".querySelectorAll('button')].find(b=>b.textContent==='닫기').click();true");
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},session)).targetInfo.targetId});
  }
  async function newVisuals() {
    const steps=["압축기 설계 요구조건 확인","압축기의 전체 규모 결정","각 단의 평균반경 설계","반경별 속도삼각형 설계","반경별 공력조건 개선","전체 설계 재검토 및 수정"];
    const arrow='<svg width="22" height="20"><path d="M11 1v16m-6-6 6 6 6-6" fill="none" stroke="#898989"/></svg>';
    const row=(title,i)=>'<div style="display:flex;gap:16px;align-items:start;border:1px solid gray;border-radius:12px;padding:10px"><span>0'+(i+1)+'</span><div><strong>'+title+'</strong><p>단계 설명 '+(i+1)+'</p><small>p. '+(20+i)+'</small></div></div>';
    const line='<div data-testid="line-chart" aria-label="정체온도" style="width:420px"><svg width="400" height="160"><polyline points="20,114 160,90 350,32" fill="none" stroke="#437be3" stroke-width="4"/></svg>'
      +'<ul class="sr-only"><li>입구: 주 계열 295.15 K, 대조 294.8 K</li><li>1단계: 주 계열 325.4 K, 대조 310.2 K</li><li>2단계: 주 계열 385.6 K, 대조 370.3 K</li></ul></div>';
    const controls='<form style="width:420px;padding:14px;border:1px solid gray;border-radius:12px" data-testid="calculator-widget">'
      +'<div>q = 0.5*ρ*V^2</div><p>입력값</p><label>Fluid (ρ) <input type="number" aria-label="ρ" value="1.225"></label>'
      +'<label>V<input aria-label="V" type="range" min="20" max="40" step="20" value="20"></label>'
      +'<output>q = 245 Pa</output><button type="button">초기화</button></form>';
    const quadratic='<div data-testid="quadratic-widget" style="width:420px;padding:10px;border:1px solid #555;border-radius:10px">'
      +'<span>f(x) = a * x²</span><label>a<input aria-label="a" type="range" min="2" max="3" value="2"></label>'
      +'<svg width="400" height="170"><path stroke="#2f64bd" fill="none" d="M55 40 L71 58 L88 75 L105 90 L122 103 L140 114 L168 132 L200 144 L230 132 L260 114 L280 102 L310 76 L345 40"/>'
      +[-2,-1,0,1,2].map((v,i)=>'<text x="'+(55+i*72.5)+'" y="165">'+v+'</text>').join("")
      +[0,3,6,9,12].map((v,i)=>'<text x="15" y="'+(144-i*26)+'">'+v+'</text>').join("")
      +'</svg><output>f(2) = 8</output><button type="button">초기화</button></div>';
    const numericPlot='<div data-testid="numeric-chart-widget" style="width:420px;padding:10px;border:1px solid #555;border-radius:10px">'
      +'<div>함수 계수 <output>2.4</output><label>a<input aria-label="a" type="range" min="0" max="3" step=".1" value="2.4"></label></div>'
      +'<span class="katex"><span class="katex-mathml"><math><semantics><mtext>f(x) = 2.4x²</mtext><annotation encoding="application/x-tex">f\\left(x\\right) = 2.4x^{2}</annotation></semantics></math></span>'
      +'<span class="katex-html">f(x) = 2.4x²</span></span>'
      +'<svg width="400" height="170"><g transform="translate(5 2)">'
      +'<polyline fill="none" stroke="#3366cc" points="'+Array.from({length:41},(_,i)=>{const x=-2+i/10;return (50+72.5*(x+2))+","+(144-2.4*x*x*(26/3));}).join(" ")+'"/>'
      +[-2,-1,0,1,2].map((v,i)=>'<text x="'+(50+i*72.5)+'" y="165">'+v+'</text>').join("")
      +[0,3,6,9,12].map((v,i)=>'<text x="10" y="'+(144-i*26)+'">'+v+'</text>').join("")
      +'</g></svg><output>f(2) = 9.6</output><button type="button">초기화</button></div>';
    const chartX=[42,215.25,388.5,561.75,735];
    const observedChart=[["SQP","#1f4e94",[137.755,221.833,308.123,341.312,358.791]],
      ["Adam","#3a843f",[181.11,248.21,299.1,333.2,353.1]]];
    const convergence='<div data-d-component="chart" aria-label="차트 차트" style="width:752px"><svg aria-label="차트 차트" width="752" height="432">'
      +chartX.map((x,i)=>'<text x="'+x+'" y="369.0125" text-anchor="middle"><tspan>'+(i*10)+'</tspan></text>').join("")
      +[359.0125,270.5094,182.00625,93.503125,10.4953].map((y,i)=>'<text x="20" y="'+y+'" text-anchor="end"><tspan>'+(i*4)+'</tspan></text>').join("")
      +observedChart.map(([,color,ys])=>'<path fill="none" stroke="'+color+'" d="'+chartX.map((x,i)=>(i?"L":"M")+x+","+ys[i]).join("")+'"/>'
        +chartX.map((x,i)=>'<circle cx="'+x+'" cy="'+ys[i]+'" r="4" stroke="white" fill="'+color+'"/>').join("")).join("")
      +'</svg>'+observedChart.map(([name,color])=>'<button><div style="width:10px;height:10px;background-color:'+color+'"></div><span>'+name+'</span></button>').join("")+'</div>';
    const canvasWidget='<div data-testid="canvas-quadratic-widget" style="width:420px;padding:10px;border:1px solid #555;border-radius:10px">'
      +'<p><strong>함수 계수 a</strong></p><p>2.4</p><div><span role="slider" aria-label="Slider" aria-valuemin="0.5" aria-valuemax="3" aria-valuenow="2.4" style="display:block;width:390px;height:14px"></span></div>'
      +'<div><span><span><span>f</span><span>(</span><span>x</span><span>)</span><span>=</span></span><span><span>2.4</span><span><span>x</span><span><span><span style="font-size:10px;position:relative;top:-7px">2</span></span></span></span></span></span></div>'
      +'<canvas width="400" height="230"></canvas><p>f(2) = 9.60</p><button disabled>초기화</button></div>';
    let archived="";
    if (process.env.NHC_LIVE_PLOT) {
      const file = await readFile(process.env.NHC_LIVE_PLOT, "utf8");
      archived="<script>(()=>{const saved=new DOMParser().parseFromString("+JSON.stringify(file)+",'text/html');"
        +"const root=saved.querySelector('foreignObject').firstElementChild.firstElementChild;"
        +"const target=document.querySelector('[data-testid=canvas-quadratic-widget]');target.replaceChildren(root);target.style.width='760px';})()</script>";
    }
    const html=mockChat('<p>앞 문장</p><div class="flowchart" style="display:flex;flex-direction:column;gap:8px;width:420px">'
      +steps.map(row).join(arrow)+'<p>반복 설계</p></div>'+line+controls+quadratic+numericPlot+convergence+canvasWidget+'<p>END OF TEST</p>')+archived;
    const source=await page("https://chatgpt.com/c/new-editable-visuals",html);
    const world=await ownWorld(source,"Boolean(globalThis.nhcCards)");
    const run=code=>evalWorld(source,code,world);
    const palette=await run("(()=>{const e=document.createElement('div');document.body.append(e);e.style.background='rgb(10 20 30)';const a=notionHybridPreview.captureTheme(e);e.style.background='rgba(9,9,9,.1)';document.body.style.background='white';const b=notionHybridPreview.captureTheme(e);e.style.background='oklch(.35 .12 280)';const c=notionHybridPreview.captureTheme(e);const d=notionHybridPreview.captureTheme(e);e.remove();return [a.dark,b.dark,c.dark,c===d,a.background,b.background];})()");
    if(JSON.stringify(palette)!=='[true,false,true,true,"rgb(10, 20, 30)","rgb(255, 255, 255)"]')throw Error("Theme cache mismatch "+JSON.stringify(palette));
    const action="document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
    const panel="document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]')";
    await until("No N for V0.5.0 fixture",()=>run("Boolean("+action+")"));
    await run("navigator.clipboard.writeText=async text=>globalThis.newVisualReport=JSON.parse(text);"+action+".dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));true");
    await until("V0.5.0 preview missing",async()=>{
      const state=await run("["+panel+"?.querySelector('iframe')?.srcdoc,"+panel+"?.querySelector('[role=status]')?.textContent]");
      if(!state[0]?.includes("END OF TEST")) throw Error(state[1]||"waiting");
      return true;
    });
    await run("[..."+panel+".querySelectorAll('button')].find(b=>b.textContent==='진단 복사').click();true");
    const report=await run("newVisualReport");
    const payload=await evalWorld(worker,"(async()=>{const id="+JSON.stringify(report.packageId)+";const draft=await readDirectData('draft:'+id);const data=await Promise.all(draft.assets.map((_,i)=>readDirectData(directAssetKey(id,i))));return {assets:await Promise.all(data.map(async item=>({html:await notionHybridBuildHtml(item.visual,false),card:item.visual.card?.original.length,series:item.visual.seriesCharts?.[0]?.series.length,model:!!item.visual.model,chart:item.visual.seriesCharts?.[0],saved:item.visual.model?.limits?await notionHybridBuildHtml({...item.visual,model:{...item.visual.model,currentValues:{a:3}}},false):null}))),types:draft.children.map(b=>b.type||'asset')};})()");
    if(payload.types.join()!=="paragraph,asset,asset,asset,table,asset,asset,asset,asset,paragraph" || payload.assets[0].card!==6||payload.assets[1].series!==2||!payload.assets[2].model||!payload.assets[3].model)
      throw Error("New models missing "+JSON.stringify({types:payload.types,assets:payload.assets.map(({html,saved,...rest})=>rest),diag:report.diagnostics.map(({sequence,status,message,runtime})=>({sequence,status,message,runtime}))}));
    const host=await page("https://app.notion.com/sandbox-probes","<!doctype html><iframe sandbox='allow-scripts' width='600' height='650'></iframe>");
    const frames=new Set([host]);
    const prior=listener.get(host);
    listener.set(host,message=>{
      prior?.(message);
      if(message.method==="Target.attachedToTarget"){
        frames.add(message.params.sessionId);void call("Runtime.enable",{},message.params.sessionId).catch(()=>{});
      }
    });
    await call("Target.setAutoAttach",{autoAttach:true,waitForDebuggerOnStart:false,flatten:true},host);
    async function frame(file,ready){
      await evalWorld(host,"document.querySelector('iframe').srcdoc="+JSON.stringify(file)+";true");
      return until("sandbox runtime missing "+ready,async()=>{
        for(const session of frames)for(const ctx of contexts.get(session)||[]){
          if(await evalWorld(session,"window!==top && ("+ready+")",ctx.id).catch(()=>false))return expression=>evalWorld(session,expression,ctx.id);
        }
        return null;
      });
    }
    const cards=await frame(payload.assets[0].html,"document.querySelector('[data-nhc-card-group]')?.dataset.runtimeReady==='true'");
    const edits=await cards("(()=>{document.querySelector('.nhc-card-actions button').click();const field=document.querySelector('.nhc-card-actions textarea');field.value='변경된 제목';field.dispatchEvent(new Event('input'));document.querySelector('.nhc-card-actions > div > button').click();return [document.querySelectorAll('[data-nhc-card-row]').length,document.querySelectorAll('[data-nhc-card-link]').length,document.querySelector('[data-nhc-card-row]').textContent.includes('변경된 제목'),document.body.textContent.includes('반복 설계')];})()");
    if(JSON.stringify(edits)!=='[7,6,true,true]')throw Error("Flowchart edit failed "+JSON.stringify(edits));
    const chart=await frame(payload.assets[1].html,"document.querySelector('.nhc-series')?.dataset.runtimeReady==='true'");
    const result=await chart("(()=>{const point=[...document.querySelectorAll('[data-nhc-tooltip]')].find(p=>p.getAttribute('data-nhc-tooltip').includes('325.4 K'));point.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:80,clientY:80}));const tip=document.querySelector('[role=tooltip]');const text=tip.textContent;const input=document.querySelector('.nhc-series input');input.value='329.125';input.dispatchEvent(new Event('change'));document.querySelector('.nhc-series button').click();return [text,tip.hidden,document.querySelectorAll('[data-nhc-tooltip]').length,document.querySelector('button').getAttribute('aria-pressed')];})()");
    if(!result[0].includes("1단계 · 325.4 K")||result[1]||result[2]!==3||result[3]!=="false")throw Error("Hover or legend failed "+JSON.stringify(result));
    const compactFiles=await evalWorld(worker,`(async()=>{
      const id=${JSON.stringify(report.packageId)};
      const line=(await readDirectData(directAssetKey(id,1))).visual;
      const measured={...line,seriesCharts:line.seriesCharts.map(spec=>({...spec,source:{accuracy:"coordinate"}}))};
      const pie={
        htmlMarkup:'<div data-nhc-chart-slot="pie-test"></div>',
        theme:{dark:true},
        seriesCharts:[{visualId:"pie-test",type:"pie",hole:.5,series:[{
          name:"계열 1",rows:[["Pressure Drag",42,"%"],["Friction Drag",58,"%"]],colors:["#4c80e5","#84b156"]
        }]}]
      };
      return Promise.all([measured,pie].map(visual=>notionHybridBuildHtml(visual,false,{compactCharts:true})));
    })()`);
    for (const [i,file] of compactFiles.entries()) {
      const compactView=await frame(file,"document.querySelector('[data-nhc-compact-charts] .nhc-series')?.dataset.runtimeReady==='true'");
      const compactResult=await compactView(`(()=>{
        const chart=document.querySelector('.nhc-series');
        const point=chart.querySelector('[data-nhc-tooltip]');
        point.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:80,clientY:80}));
        const tip=document.querySelector('[role=tooltip]');
        return {tip:tip.hidden?"":tip.textContent,text:chart.textContent,controls:chart.querySelectorAll("details,button,input").length};
      })()`);
      if (compactResult.controls || /원본 SVG|데이터 편집|계열 1/.test(compactResult.text)
        || (i===0 ? !compactResult.tip.includes("≈ 295.15 K")
          : !compactResult.tip.includes("Pressure Drag · 42%") || !compactResult.text.includes("● Friction Drag")))
        throw Error("Compact chart presentation "+JSON.stringify(compactResult));
    }
    console.log("PASS: pasted chart presentation keeps number tooltips and pie labels with no editor controls or coordinate notice.");
    const functionPlot=await frame(payload.assets[2].html,"Boolean(document.querySelector('#nhc-visual-model'))");
    const values=await functionPlot("(()=>{const control=document.querySelector('input[type=range]');const o=document.querySelector('output');const initial=o.textContent;control.value=40;control.dispatchEvent(new Event('input'));const after=o.textContent;document.querySelector('[data-nhc-reset]').click();return [initial,after,o.textContent];})()");
    if(JSON.stringify(values)!=='["q = 245 Pa","q = 980 Pa","q = 245 Pa"]')throw Error("Dynamic pressure mismatch "+JSON.stringify(values));
    const plot=await frame(payload.assets[3].html,"Boolean(document.querySelector('path[data-nhc-key]'))");
    const changed=await plot("(()=>{const path=document.querySelector('path[data-nhc-key]'),before=path.getAttribute('d');const slider=document.querySelector('input');slider.value=3;slider.dispatchEvent(new Event('input'));return [document.querySelector('output').textContent, before!==path.getAttribute('d'),document.querySelector('span[data-nhc-key]').textContent];})()");
    if(JSON.stringify(changed)!=='["f(2) = 12",true,"f(x) = 3 * x²"]')throw Error("Quadratic curve did not update "+JSON.stringify(changed));
    const numeric=await frame(payload.assets[4].html,"document.querySelector('main')?.dataset.nhcRuntimeReady==='true'");
    const dynamic=await numeric("(()=>{const pl=document.querySelector('polyline'), before=pl.getAttribute('points');const input=document.querySelector('input');input.value=3;input.dispatchEvent(new Event('input'));return [document.querySelector('[data-nhc-key=quadratic-formula]').textContent,document.querySelector('[data-nhc-key=quadratic-value]').textContent,pl.getAttribute('points')!==before,input.disabled,document.querySelector('foreignObject')===null,document.querySelector('[data-nhc-key=quadratic-coefficient]').textContent];})()");
    if(JSON.stringify(dynamic)!=='["f(x) = 3.0x²","f(2) = 12.0",true,false,true,"3.0"]')throw Error("Numeric KaTeX plot frozen "+JSON.stringify(dynamic));
    const snapshot = await run("(()=>{const d=new DOMParser().parseFromString("+JSON.stringify(payload.assets[4].saved)+",'text/html');return [d.querySelector('input[type=range]').value,d.querySelector('[data-nhc-key=quadratic-formula]').textContent,d.querySelector('[data-nhc-key=quadratic-value]').textContent]})()");
    if(JSON.stringify(snapshot)!=='["3","f(x) = 3.0x²","f(2) = 12.0"]')throw Error("Saved graph snapshot was stale "+JSON.stringify(snapshot));
    const measured=payload.assets[5].chart;
    if(measured?.source?.accuracy!=="coordinate" || measured.series.map(s=>s.name).join()!=="SQP,Adam")
      throw Error("SVG convergence points were not reconstructed "+JSON.stringify(measured));
    let fittedHtml=payload.assets[5].html;
    if(process.env.NHC_ARCHIVED_CHART){
      const archived=await readFile(process.env.NHC_ARCHIVED_CHART,"utf8");
      const markup=archived.match(/<main class="nhc-visual">([\s\S]*?)<\/main>/)[1];
      const seriesCharts=JSON.parse(archived.match(/id="nhc-series-charts" type="application\/json">([^<]+)</)[1]);
      fittedHtml=await evalWorld(worker,"notionHybridBuildHtml("+JSON.stringify({htmlMarkup:markup,seriesCharts,theme:{dark:true}})+",true)");
    }
    await evalWorld(host,"document.querySelector('iframe').width='285';true");
    const fitted=await frame(fittedHtml,"document.querySelector('.nhc-series')?.dataset.runtimeReady==='true' && innerWidth===285");
    const fit=await fitted(`(()=>{
      const plot=document.querySelector('.nhc-series svg');
      const right=Math.max(...[...plot.querySelectorAll('text,[data-nhc-tooltip]')].map(mark=>mark.getBoundingClientRect().right));
      return [document.documentElement.scrollWidth,plot.getBoundingClientRect().right,right,innerWidth,plot.getBoundingClientRect().width];
    })()`);
    if(fit.slice(0,3).some(value=>value>fit[3]+1) || fit[4]<fit[3]*0.8){
      const layout=await fitted(`(()=>{
        let node=document.querySelector('.nhc-series svg');const a=[];
        while(node){const css=getComputedStyle(node),box=node.getBoundingClientRect();a.push([node.localName, node.className.baseVal||node.className,box.width,box.left,css.display,css.position,css.flex,css.gridTemplateColumns,css.padding]);node=node.parentElement;}
        const b=[...document.querySelectorAll('main :not(svg *)')].filter(node=>node.getBoundingClientRect().right>innerWidth+2).slice(0,16).map(node=>[node.localName,node.className,node.getBoundingClientRect().width,node.textContent.trim().slice(0,28)]);
        return {a,b};
      })()`);
      throw Error("Narrow Notion chart clipped "+fit+" "+JSON.stringify(layout));
    }
    await evalWorld(host,"document.querySelector('iframe').width='600';true");
    console.log("PASS: both axes and the last chart marks fit a 285 px Notion frame without horizontal scrolling.");
    const recovered=await frame(payload.assets[6].html,"document.querySelector('main')?.dataset.nhcRuntimeReady==='true'");
    const state=await recovered("(()=>{const slider=document.querySelector('input[type=range]'),curve=document.querySelector('[data-nhc-key=quadratic-curve]');const before=curve.getAttribute('d');const initial=slider.value;slider.value=3;slider.dispatchEvent(new Event('input'));return [initial,curve.getAttribute('d')!==before,document.querySelector('[data-nhc-key=quadratic-value]').textContent,Boolean(document.querySelector('canvas,img'))];})()");
    if(JSON.stringify(state)!=='["2.4",true,"f(2) = 12.00",false]')throw Error("ARIA Canvas plot stayed frozen "+JSON.stringify(state));
    const inlinePage="02b10e00-1111-4222-8333-4b7c5f620000";
    const blockId="02b10e00-1111-4222-8333-4b7c5f620001";
    const stored={id:blockId,type:"embed",parent:{type:"page_id",page_id:inlinePage},last_edited_time:"2026-12-05T08:00:00.000Z"};
    knownBlocks.set("/v1/blocks/"+blockId,stored);
    await evalWorld(worker,"(async()=>{const id="+JSON.stringify(report.packageId)+";const asset=await readDirectData(directAssetKey(id,6));asset.title='Interactive Plot';await rememberCharts("+JSON.stringify(inlinePage)+",{children:[{nhc_asset:0}],assets:[asset]},[{type:'embed'}],["+JSON.stringify(stored)+"],false)})()");
    const inline=await page("https://app.notion.com/Test-"+inlinePage.replaceAll("-",""), "<!doctype html><main>Notion</main><div data-block-id='"+blockId+"'><iframe sandbox srcdoc='<p>HTML block with scripts disabled</p>'></iframe></div>");
    const inlineWorld=await ownWorld(inline,"typeof nhcRefreshInlineCharts==='function'");
    await until("Notion chart launcher missing",()=>evalWorld(inline,"Boolean(document.querySelector('#nhc-page-charts'))",inlineWorld));
    const {root:topNode}=await call("DOM.getDocument",{depth:1,pierce:true},inline);
    const {nodeId}=await call("DOM.querySelector",{nodeId:topNode.nodeId,selector:"#nhc-page-charts"},inline);
    const {node:panelNode}=await call("DOM.describeNode",{nodeId,depth:2,pierce:true},inline);
    const {object}=await call("DOM.resolveNode",{backendNodeId:panelNode.shadowRoots[0].backendNodeId,executionContextId:inlineWorld},inline);
    const inside=async function(fn){
      const result=await call("Runtime.callFunctionOn",{objectId:object.objectId,functionDeclaration:fn.toString(),returnByValue:true},inline);
      if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
      return result.result.value;
    };
    await until("The plot block is missing its own editor button",()=>evalWorld(inline,"Boolean(document.querySelector('[data-block-id] > button[data-notion-hybrid-control]'))"));
    await evalWorld(inline,"document.querySelector('[data-block-id] > button[data-notion-hybrid-control]').click();true");
    await until("Notion chart did not start with a script-blocked HTML frame",()=>inside(function(){
      const status=this.querySelector("[role=status]").textContent;
      if(status && !status.includes("불러오는"))throw Error(status);
      return Boolean(this.querySelector('main[data-nhc-runtime-ready=true] input[type=range]'));
    }));
    const edited=await inside(function(){
      const input=this.querySelector('input[type=range]');
      input.value=3;input.dispatchEvent(new Event("input"));
      return this.querySelector("[data-nhc-key=quadratic-value]").textContent;
    });
    if(edited!=="f(2) = 12.00")throw Error("Notion page editor did not recalculate the chart");
    if(process.env.NHC_NEW_ONLY){
      const before=updatedBlocks.length;
      await inside(function(){[...this.querySelectorAll("button")].find(node=>node.textContent==="Notion에 저장").click();});
      await until("Notion chart value save failed",()=>inside(function(){return this.querySelector("[role=status]").textContent.includes("저장했습니다");}));
      if(updatedBlocks.length!==before+1 || !knownBlocks.get("/v1/blocks/"+blockId).embed?.file_upload?.id)throw Error("Chart did not update the existing Notion block");
    }
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},inline)).targetInfo.targetId});
    console.log("PASS: the Notion page chart editor updates the computed SVG with scripts disabled in the HTML frame.");
    const checkboxPage=await page("https://app.notion.com/checklist-fixture","<!doctype html><main class=notion-page-content><div data-block-id=title><div contenteditable=true>Checklist</div></div>"
      +[true,true,false].map((state,i)=>'<div data-block-id=task-'+i+'><div role="checkbox" tabindex="0" aria-checked="'+state+'" onclick="this.setAttribute('+"'aria-checked',this.getAttribute('aria-checked')!=='true'"+')"></div><div contenteditable="true">Task</div></div>').join("")
      +'<div data-block-id=p><div><div contenteditable="true">진행률: 67%</div></div></div><div data-block-id=unrelated><div contenteditable="true">진행률: 80%</div></div></main>');
    const progressText=value=>evalWorld(checkboxPage,"document.querySelector('.nhc-checklist-value')?.textContent==="+JSON.stringify(value));
    await until("No live checklist progress",()=>progressText("진행률: 67%"));
    await evalWorld(checkboxPage,"document.querySelectorAll('[role=checkbox]')[2].click(); true");
    await until("All three completed boxes did not reach 100%",()=>progressText("진행률: 100%"));
    await evalWorld(checkboxPage,"document.querySelectorAll('[role=checkbox]')[1].click(); true");
    await until("Unchecking did not restore 67%",()=>progressText("진행률: 67%"));
    if(await evalWorld(checkboxPage,"document.querySelectorAll('.nhc-checklist-value').length")!==1)throw Error("An unrelated progress paragraph was rewritten");
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},checkboxPage)).targetInfo.targetId});
    console.log("PASS: consecutive native checklist rows update 67% → 100% → 67%, leaving unrelated text alone.");
    const apiPage="02b10e00-1111-4222-8333-4b7c5f630000";
    const groupIds=[1,2,3,4].map(i=>apiPage.slice(0,-1)+i);
    const rows=groupIds.slice(0,3).map((id,i)=>({id,type:"to_do",to_do:{checked:i<2}}));
    rows.push({id:groupIds[3],type:"paragraph",paragraph:{rich_text:[{plain_text:"진행률: 67%"}]}});
    siblingBlocks.set(apiPage,rows);
    const apiView=await page("https://app.notion.com/Checklist-"+apiPage.replaceAll("-",""),
      "<!doctype html><main><section>"+groupIds.slice(0,3).map(id=>'<div data-block-id="'+id+'"><button role="checkbox">Task</button></div>').join("")
      +'</section><section><div data-block-id="'+groupIds[3]+'"><div data-content-editable-leaf="true">진행률: 67%</div></div></section></main>');
    const apiProgress=value=>evalWorld(apiView,"document.querySelector('.nhc-checklist-value')?.textContent==="+JSON.stringify(value));
    await until("Progress fallback did not link API block IDs through separate editor groups",()=>apiProgress("진행률: 67%"));
    rows[2].to_do.checked=true;
    await evalWorld(apiView,"document.querySelectorAll('[role=checkbox]')[2].click();true");
    await until("Progress API fallback did not observe the newly checked item",()=>apiProgress("진행률: 100%"));
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},apiView)).targetInfo.targetId});
    while(requests.some(entry=>entry.path.includes(apiPage)))requests.splice(requests.findIndex(entry=>entry.path.includes(apiPage)),1);
    siblingBlocks.delete(apiPage);
    console.log("PASS: Notion checklist progress falls back to API state when the visible rows expose no checked state or share no parent.");
    const probe=await readFile(join(import.meta.dirname,"notion-probes","04-echarts-hover.html"),"utf8");
    await frame(probe,"document.querySelector('output')?.textContent==='ECharts 초기화 완료' && !!document.querySelector('#chart svg')");
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},host)).targetInfo.targetId});
    await run("[..."+panel+".querySelectorAll('button')].find(b=>b.textContent==='닫기').click();true");
    await until("New visualization test draft was retained",()=>evalWorld(worker,"readDirectData("+JSON.stringify("draft:"+report.packageId)+").then(d=>!d)"));
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},source)).targetInfo.targetId});
    console.log("PASS: numeric KaTeX slider with computed SVG, theme cache, six-step SVG-connected cards and edits, two series with exact K tooltip and legend, formula and graph updates f(2) 8→12, SVG convergence coordinates and Canvas ARIA slider reconstruction, dynamic pressure 245→980 Pa, and ECharts probe initialization in a scripted sandbox.");
  }

  async function fullAnswerComponents(){
    const knob=(label,value,min,max)=>'<label>'+label+'<span role="slider" aria-label="Slider" aria-valuenow="'+value+'" aria-valuemin="'+min+'" aria-valuemax="'+max+'" style="display:block;width:200px;height:16px"></span></label>';
    const aero='<div style="width:500px"><h3>Interactive Aerodynamic Calculator</h3>'
      +knob("유속 (Velocity)",20,0,50)+knob("받음각 (Angle of Attack)",5,-10,20)+knob("날개 면적 (Wing Area)",.5,.1,2)
      +'<fieldset><legend>공기 밀도</legend><label><button role="radio" aria-checked="true"></button>1.225 kg/m³ — 기준 조건</label>'
      +'<label><button role="radio" aria-checked="false"></button>1.000 kg/m³ — 저밀도 조건</label><label><button role="radio" aria-checked="false"></button>0.800 kg/m³</label></fieldset>'
      +[["Lift Force","67.17 N"],["Drag Force","2.70 N"],["Lift Coefficient","0.5483"],["Lift-to-Drag Ratio","24.89"]].map(([name,val])=>'<div><span>'+name+'</span><strong>'+val+'</strong></div>').join("")+'<button>Reset Parameters</button></div>';
    const splitKnob=(label,value)=>'<div><label>'+label+'</label><span role="slider" aria-label="Slider" aria-valuenow="'+value+'" style="display:block;width:200px;height:16px"></span></div>';
    const objective='<h3>5.2 Interactive Plot — 최적화 함수</h3><div><button aria-pressed="true">Quadratic</button><button aria-pressed="false">Nonlinear</button></div>'
      +splitKnob("Design Variable (x)",1.7)+'<canvas width="440" height="170"></canvas>'
      +'<div><span>Current position</span><output>x = 1.7</output></div><div><span>Objective value</span><output>2.89000</output></div><p>Objective explanation remains.</p>';
    const configuration='<div style="width:500px"><h3>CFD Configuration</h3><label>Project Name<input value="Airfoil_Optimization"></label>'
      +'<label>Turbulence Model<select><option>k-ω SST</option><option>Spalart–Allmaras</option></select></label><div>Mesh Resolution</div>'
      +["Coarse","Medium","Fine"].map((x,i)=>'<button role="radio" aria-label="'+x+'" aria-checked="'+(i===1)+'">'+x+'</button>').join("")
      +'<label>Maximum Iterations<input type="number" value="1000"></label><label>Simulation Notes<textarea>Baseline CFD simulation\nRe = 200000</textarea></label>'
      +'<h4>Current Configuration</h4><p>Project: Airfoil_Optimization</p><button>Copy Configuration</button></div>';
    const validation='<div style="width:620px"><div>검증 진행률: 0.0%</div>'
      +Array.from({length:28},(_,i)=>'<div><span>T'+String(i+1).padStart(2,"0")+'</span><span>검증 항목 '+(i+1)+'</span><select><option>—</option><option>PASS</option><option>FAIL</option></select></div>').join("")
      +'<button>Copy Test Results (JSON)</button><button>Reset Test Results</button></div>';
    const cards='<div style="display:grid;width:650px;gap:10px;grid-template-columns:repeat(4,1fr)">'
      +["Lift-to-Drag Ratio","Computation Time","Global Hit Rate","KKT Residual"].map((name,index)=>'<section style="border-radius:12px;padding:10px"><span>'+name+'</span><h1>'+["55.00","15.00 s","65%","2.3E-4"][index]+'</h1><p>Source detail</p></section>').join("")+'</div>';
    const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMImPYcAAMHAc7HHWonAAAAAElFTkSuQmCC';
    const image=(i,layout="")=>'<figure style="margin:0;'+layout+'"><img style="display:block;width:120px;height:65px;object-fit:cover" src="'+png+'"><figcaption>Gallery '+i+'</figcaption></figure>';
    const gallery='<div style="width:440px;display:grid;grid-template-columns:1fr 2fr;gap:8px">'+image(1)+image(2)+image(3,"grid-column:1/-1")+'</div>'
      +'<div style="width:240px;display:flex;overflow-x:auto;gap:6px">'+[4,5,6,7].map(i=>image(i,"flex:0 0 120px")).join("")+'</div>';
    const wave='<h3>5.3 Original UI — HTML/Canvas 기반 시각화</h3>'+splitKnob("Frequency",3)
      +'<p>3 Hz</p><div><span>Interactive Wave Plot을(를) 생성하고 있습니다</span>'
      +'<iframe sandbox width="420" height="180"></iframe></div><p>Wave explanation remains.</p>';
    const markdown='<h3>6.1 일반 Markdown 체크박스</h3><ul><li><input type="checkbox" checked>연구 주제 선정</li>'
      +'<li><input type="checkbox">결과 분석</li></ul>';
    const progress='<div style="width:460px"><h3>Project Progress</h3><p>2 / 5 Tasks Completed</p>'
      +["CAD Geometry","Mesh Generation","CFD Simulation","Optimization","Final Report"].map((name,i)=>
        '<div><button role="checkbox" aria-checked="'+(i<2)+'" aria-label="'+name+'"></button>'+name+'</div>').join("")+'</div>';
    const mixed='<div style="width:440px;border:1px solid;border-radius:12px;padding:8px"><h3>Airfoil Optimization Report</h3>'+image(8)
      +'<p>Baseline L/D</p><p>52.33</p><div class="katex-display"><span class="katex"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span></div>'
      +'<table><thead><tr><th>Parameter</th><th>Value</th></tr></thead><tbody><tr><td>Velocity</td><td>20</td></tr></tbody></table>'
      +'<svg width="385" height="160" viewBox="0 0 385 160"><path d="M10 90L350 20" stroke="blue" fill="none"/></svg></div>';
    const tab=await page("https://chatgpt.com/c/full-answer-widgets",mockChat("<h2>Simulation</h2>"+aero+objective+wave+"<h2>Cards</h2>"+cards
      +"<h2>Gallery</h2>"+gallery+"<h2>Fields</h2>"+configuration+markdown+"<h3>6.2 Interactive Checkbox</h3>"+progress+validation
      +'<h2>Mixed</h2>'+mixed+'<p>Sources <a data-testid="citation" href="https://example.org/source"><img src="https://example.org/unreadable.png" style="width:16px;height:16px" alt="source icon">SciXplorer+2</a></p><p>END OF TEST</p>'));
    const sourceWorld=await ownWorld(tab,"Boolean(nhcWidgetSource)");
    const run=code=>evalWorld(tab,code,sourceWorld);
    const pointer="document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
    const panel="document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]')";
    await until("Full answer copy button missing",()=>run("Boolean("+pointer+")"));
    const detected=await run("[...nhcWidgetSource.find(document.querySelector('article .markdown'),new Map()).values()].map(item=>item.kind).sort()");
    if(detected.join()!=="aero,configuration,objective,progress,progress,validation,wave")throw Error("Detected component kinds "+detected.join());
    await run("navigator.clipboard.writeText=async text=>globalThis.componentReport=JSON.parse(text);"+pointer+".dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));true");
    await until("Full answer preview missing",async()=>{
      const view=await run("["+panel+"?.querySelector('iframe')?.srcdoc,"+panel+"?.querySelector('[role=status]')?.textContent]");
      if(!view[0]?.includes("END OF TEST"))throw Error(view[1]||"waiting");
      return true;
    });
    await run("[..."+panel+".querySelectorAll('button')].find(node=>node.textContent==='진단 복사').click();true");
    const report=await run("componentReport");
    if(!report.integrity.ok || report.imageLayouts.map(layout=>layout.rows.map(row=>row.length).join()).join(";")!=="2,1;3,1")throw Error("Ragged gallery layout "+JSON.stringify(report.imageLayouts));
    const payload=await evalWorld(worker,"(async()=>{const id="+JSON.stringify(report.packageId)+";const draft=await readDirectData('draft:'+id);"
      +"const blobs=await Promise.all(draft.assets.map((_,i)=>readDirectData(directAssetKey(id,i))));"
      +"return {files:await Promise.all(blobs.filter(item=>item?.visual?.widget||item?.visual?.card).map(async item=>[item.visual.widget?.showProgress===false?'checklist':item.visual.widget?.kind||'cards',await notionHybridBuildHtml(item.visual,false)])),children:draft.children};})()");
    if(payload.children.filter(block=>block.type==="column_list").length!==2 || !JSON.stringify(payload.children).includes("Gallery 7"))throw Error("Gallery or last card missing");
    const grouped=payload.children.find(block=>block.type==="callout");
    const prose=JSON.stringify(payload.children);
    if (!prose.includes("Objective explanation remains.") || !prose.includes("Wave explanation remains.")
      || prose.includes("생성하고 있습니다") || prose.includes("2.89000") || prose.includes("연구 주제 선정"))
      throw Error("Split component source escaped into native blocks");
    if(!grouped?.callout.children.some(block=>block.type==="table")||!grouped.callout.children.some(block=>block.type==="equation")
      ||grouped.callout.children.filter(block=>Object.hasOwn(block,"nhc_asset")).length!==2
      || report.diagnostics.some(entry=>entry.status==="failed") || !JSON.stringify(payload.children).includes("SciXplorer+2"))
      throw Error("Mixed card did not preserve native contents, or the citation icon became a failed image: "+JSON.stringify({grouped,diagnostics:report.diagnostics.filter(e=>e.status==="failed")}));
    const files=new Map(payload.files);
    if(!files.get("cards")?.includes("repeat(auto-fit") || !files.get("cards")?.includes("55.00"))throw Error("KPI deck wasn't preserved "+JSON.stringify({files:[...files.keys()],diagnostics:report.diagnostics.map(({name,runtime,status})=>[name,runtime,status]),cardStyle:files.get("cards")?.match(/data-nhc-card-group[^>]{1,700}/)?.[0]}));
    const preview=await page("https://app.notion.com/full-answer-widget-test","<!doctype html><iframe sandbox='allow-scripts' width='360' height='850'></iframe>");
    const frames=new Set([preview]);
    const prior=listener.get(preview);
    listener.set(preview,message=>{prior?.(message);if(message.method==="Target.attachedToTarget"){
      frames.add(message.params.sessionId);void call("Runtime.enable",{},message.params.sessionId).catch(()=>{});
    }});
    await call("Target.setAutoAttach",{autoAttach:true,waitForDebuggerOnStart:false,flatten:true},preview);
    async function frame(kind){
      await evalWorld(preview,"document.querySelector('iframe').srcdoc="+JSON.stringify(files.get(kind))+";true");
      return until("Full answer widget "+kind+" did not start",async()=>{
        for(const t of frames)for(const ctx of contexts.get(t)||[]){
          if(await evalWorld(t,"window!==top&&!!document.querySelector('[data-nhc-widget][data-runtime-ready]')&&document.querySelector('[data-nhc-widget]').getAttribute('aria-label')==="+JSON.stringify(({aero:"Interactive Aerodynamic Calculator",objective:"Interactive Plot",wave:"Interactive Wave Plot",configuration:"CFD Configuration",progress:"Project Progress",validation:"최종 검증표",checklist:"체크리스트"})[kind]),ctx.id).catch(()=>false))
            return code=>evalWorld(t,code,ctx.id);
        }
        return null;
      });
    }
    const lift=await frame("aero");
    const liftValue=await lift("(()=>{const range=document.querySelector('input[type=range]');range.value=40;range.dispatchEvent(new Event('input'));return document.querySelectorAll('.nhc-widget-grid section output')[0].value})()");
    if(liftValue!=="268.67 N")throw Error("Lift output "+liftValue);
    const curve=await frame("objective");
    if(await curve("document.querySelector('input[type=range]').value")!=="1.7")throw Error("Objective state mismatch");
    const value=await curve("(()=>{const field=document.querySelector('input[type=range]');const dot=document.querySelector('circle');const old=dot.getAttribute('cx');field.value=3;field.dispatchEvent(new Event('input'));return [dot.getAttribute('cx')!==old,document.querySelector('[data-nhc-widget]').textContent.includes('9.00000')];})()");
    if(!value.every(Boolean))throw Error("Objective indicator failed");
    const waveView=await frame("wave");
    const waveChange=await waveView("(()=>{const s=document.querySelector('input[type=range]'),line=document.querySelector('polyline');const initial=s.value,before=line.getAttribute('points');s.value='4';s.dispatchEvent(new Event('input'));return [initial,before!==line.getAttribute('points'),document.querySelector('svg').getAttribute('aria-label')]})()");
    if(JSON.stringify(waveChange)!=='["3",true,"4 Hz 사인파, 0~1초"]')throw Error("Wave widget did not redraw "+waveChange);
    const projectProgress=await frame("progress");
    const counts=await projectProgress("(()=>{const p=document.querySelector('progress'),a=p.value;document.querySelectorAll('button')[0].click();const b=p.value;document.querySelectorAll('button')[1].click();return [a,b,p.value]})()");
    if (JSON.stringify(counts)!=="[2,5,0]") throw Error("HTML checklist progress and bulk actions "+counts);
    const plainChecks=await frame("checklist");
    const states=await plainChecks("[...document.querySelectorAll('input[type=checkbox]')].map(input=>input.checked)");
    if (JSON.stringify(states)!=="[true,false]") throw Error("Markdown checklist state "+states);
    const setup=await frame("configuration");
    const fields=await setup("(()=>{const s=document.querySelector('select');s.selectedIndex=1;s.dispatchEvent(new Event('change'));document.querySelector('input[type=radio]:last-of-type').click();const name=document.querySelector('input[type=text]');name.value='Changed';name.dispatchEvent(new Event('input'));return document.querySelector('pre').textContent})()");
    if(!fields.includes("Project: Changed")||!fields.includes("Solver: Spalart–Allmaras"))throw Error("CFD summary stayed static");
    const checklist=await frame("validation");
    const result=await checklist("(()=>{const s=document.querySelector('select');s.value='PASS';s.dispatchEvent(new Event('change'));const p=document.querySelector('progress');const before=p.value;[...document.querySelectorAll('button')].find(b=>b.textContent==='Reset Test Results').click();return [document.querySelectorAll('tbody tr').length,before,p.value,s.value]})()");
    if(JSON.stringify(result)!=='[28,1,0,"pending"]')throw Error("Final test dashboard update failed "+result);
    const inlinePage="02b10e00-1111-4222-8333-4b7c5f620010";
    const blockId="02b10e00-1111-4222-8333-4b7c5f620011";
    const stored={id:blockId,type:"embed",parent:{type:"page_id",page_id:inlinePage},last_edited_time:"2026-12-05T08:00:00.000Z"};
    knownBlocks.set("/v1/blocks/"+blockId,stored);
    await evalWorld(worker,`(async()=>{
      const id=${JSON.stringify(report.packageId)};
      const draft=await readDirectData('draft:'+id);
      const data=await Promise.all(draft.assets.map((_,i)=>readDirectData(directAssetKey(id,i))));
      const asset=data.find(item=>item?.visual?.widget?.kind==='configuration');
      return rememberCharts(${JSON.stringify(inlinePage)},{children:[{nhc_asset:0}],assets:[asset]},[{type:'embed'}],${JSON.stringify([stored])},false);
    })()`);
    const inline=await page("https://app.notion.com/Test-"+inlinePage.replaceAll("-",""),"<!doctype html><main>Notion</main><div data-block-id='"+blockId+"'><iframe sandbox></iframe></div>");
    const inlineWorld=await ownWorld(inline,"typeof nhcRefreshInlineCharts==='function'");
    await until("Notion widget launcher missing",()=>evalWorld(inline,"document.querySelector('[data-block-id] > button[data-notion-hybrid-control]')?.textContent==='컴포넌트 조작'"));
    await evalWorld(inline,"document.querySelector('[data-block-id] > button').click();true");
    const {root}=await call("DOM.getDocument",{depth:1,pierce:true},inline);
    const {nodeId}=await call("DOM.querySelector",{nodeId:root.nodeId,selector:"#nhc-page-charts"},inline);
    const {node}=await call("DOM.describeNode",{nodeId,depth:2,pierce:true},inline);
    const {object}=await call("DOM.resolveNode",{backendNodeId:node.shadowRoots[0].backendNodeId,executionContextId:inlineWorld},inline);
    await until("Notion widget editor did not start with scripts blocked in the HTML frame",async()=>{
      const {result,exceptionDetails}=await call("Runtime.callFunctionOn",{objectId:object.objectId,returnByValue:true,functionDeclaration:`function(){
        const input=this.querySelector('[data-nhc-widget][data-runtime-ready=true] input[type=text]');
        if(!input || input.disabled || this.querySelector('#nhc-widget-pending'))return [false,this.querySelector('dialog').open,
          this.querySelector('header select').value,this.querySelector('[role=status]').textContent,
          Boolean(this.querySelector('#nhc-widget-model')),this.querySelector('[data-nhc-widget]')?.dataset.runtimeReady,
          Boolean(this.querySelector('#nhc-widget-pending')), input?.outerHTML,
          [...this.querySelectorAll('.nhc-widget input')].slice(0,5).map(field=>field.outerHTML)];
        input.value='Updated in Notion';input.dispatchEvent(new Event('input'));
        return [this.querySelector('.nhc-widget pre')?.textContent.includes('Updated in Notion')];
      }`},inline);
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text);
      if(!result.value[0])throw Error(JSON.stringify(result.value));
      return true;
    });
    await run("[..."+panel+".querySelectorAll('button')].find(node=>node.textContent==='닫기').click();true");
    await until("Full answer draft retained",()=>evalWorld(worker,"readDirectData("+JSON.stringify("draft:"+report.packageId)+").then(d=>!d)"));
    for(const t of [tab,preview,inline])await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},t)).targetInfo.targetId});
    console.log("PASS: full-answer lift and objective controls, CFD settings, 28-row live results, responsive KPI cards, ragged image rows and a carousel grouped by reading order.");
  }
  async function archivedChartTooltips(){
    const dir=process.env.NHC_ARCHIVED_ASSETS;
    if(!dir)return;
    const captures=await Promise.all([2,3,4,29].map(i=>readFile(resolve(dir,"v056-before-"+i+".html"),"utf8")));
    const body=captures.map(html=>{
      const main=html.split('<main class="nhc-visual">')[1].split("</main>")[0];
      return main.slice(main.indexOf(">",main.indexOf("<foreignObject"))+1,main.lastIndexOf("</foreignObject>"));
    }).join("");
    const tab=await page("https://chatgpt.com/c/archived-chart-toolips",mockChat(body));
    const world=await ownWorld(tab,"Boolean(notionHybridDataSources)");
    const data=await evalWorld(tab,`[...document.querySelectorAll('article section[aria-label]')].map(chart=>{
      const spec=notionHybridDataSources.buildChartSpec(chart);
      return spec && {type:spec.type,rows:spec.series.flatMap(s=>s.rows),tags:[...spec.tags?.values()||[]]};
    })`,world);
    if(data.map(item=>item?.type).join()!=="bar,scatter,pie"||data[0].rows[0][0]!=="AIO_SQP"
      ||data[0].rows[0][1]!==70||data[0].rows[0][2]!=="%"||data[1].rows.length!==7||data[2].tags.length!==4)
      throw Error("Saved SVG chart values were not recovered "+JSON.stringify(data));
    const html=await evalWorld(tab,`(()=>{const drawing=document.querySelector('article section[aria-label]');
      return notionHybridPreview.freezeVisual(drawing,notionHybridPreview.captureTheme(drawing)).htmlMarkup;
    })()`,world);
    if(!html?.includes("AIO_SQP · 70%"))throw Error("Archived bar markup has no hover label");
    const restored=await evalWorld(tab,`[...nhcWidgetSource.find(document.querySelector('article .markdown')).values()]
      .filter(item=>item.kind==='configuration').map(item=>[item.solver,item.iterations,item.meshes.find(choice=>choice.checked)?.label])`,world);
    if(JSON.stringify(restored)!=='[["k-ω SST",1000,"Medium"]]')throw Error("CFD fields from the real custom controls were not recognized "+JSON.stringify(restored));
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},tab)).targetInfo.targetId});
    console.log("PASS: measured values and category names recovered from three real archived Notion SVG charts.");
  }
  async function wrappedCompanionTables(){
    const body=Array.from({length:6},(_,i)=>'<h2>Section '+(i+1)+'</h2>'
      +'<table><thead><tr><th>Value</th></tr></thead><tbody><tr><td>'+i+'</td></tr></tbody></table>'
      +'<span class="inline-widget"><label><input aria-label="Coefficient '+(i+1)+'" type="range" value="'+(20+i)+'"></label></span>').join("")
      +'<p>END OF TEST</p>';
    const tab=await page("https://chatgpt.com/c/long-answer-table-companions",mockChat(body));
    const world=await ownWorld(tab,"typeof nhcImageExtractor==='object'");
    const run=code=>evalWorld(tab,code,world);
    const button="document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
    const preview="document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]')";
    await until("Copy button unavailable for long table fixture",()=>run("Boolean("+button+")"));
    await run("navigator.clipboard.writeText=async text=>globalThis.tableDiagnostic=JSON.parse(text);"
      +button+".dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));true");
    const report=await until("Long answer preparation did not terminate",async()=>{
      return run("("+preview+"?.querySelector('[role=status]')?.textContent && [..."+preview+".querySelectorAll('button')].find(node=>node.textContent==='진단 복사').click(),globalThis.tableDiagnostic)");
    });
    if(!report.integrity.ok || report.originalInventory.tables!==6 || report.preparedInventory.companionTables!==6)
      throw Error("Long table integrity: "+JSON.stringify([report.integrity,report.originalInventory,report.preparedInventory]));
    const packet=await until("Valid table draft was not staged",()=>evalWorld(worker,"readDirectData("+JSON.stringify("draft:"+report.packageId)+")"));
    const cells=packet.children.filter(block=>block.type==="table").map(block=>block.table.children[1].table_row.cells.flat().map(part=>part.text.content).join("|"));
    const expected=Array.from({length:6},(_,i)=>[String(i),"Coefficient "+(i+1)+"|"+(20+i)]).flat();
    if(JSON.stringify(cells)!==JSON.stringify(expected) || !JSON.stringify(packet.children.at(-1)).includes("END OF TEST"))
      throw Error("Existing table cells or companion order were lost "+JSON.stringify(cells));
    await run("[..."+preview+".querySelectorAll('button')].find(node=>node.textContent==='닫기').click();true");
    await until("Closing the long answer preview did not clear its temporary draft",()=>evalWorld(worker,
      "readDirectData("+JSON.stringify("draft:"+report.packageId)+").then(draft=>!draft)"));
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},tab)).targetInfo.targetId});
    console.log("PASS: six original tables and six table companions in inline wrappers are all staged in sequence, through the final paragraph.");
  }
  async function originalWidgetMarkup(){
    const fixture=name=>readFile(resolve(import.meta.dirname,"fixtures",name),"utf8");
    const source=await page("https://chatgpt.com/c/original-widgets",mockChat(await fixture("chatgpt-widgets.html")));
    const alternate=await page("https://chatgpt.com/c/nonlinear-original",mockChat(await fixture("chatgpt-nonlinear.html")));
    const world=await ownWorld(source,"Boolean(nhcWidgetSource)");
    const alternateWorld=await ownWorld(alternate,"Boolean(nhcWidgetSource)");
    const inspect=`[...nhcWidgetSource.find(document.querySelector('article .markdown'),new Map()).values()].map(spec=>
      [spec.kind,spec.mode,spec.range?.value,spec.canSwitch,spec.options,spec.rows?.length,spec.cards?.length])`;
    const detected=await evalWorld(source,inspect,world);
    for (const key of ["objective","wave","metrics","flex","bars","configuration"])
      if (!detected.some(row=>row[0]===key))throw Error("Original web markup declined "+key+": "+JSON.stringify(detected));
    const nonlinear=(await evalWorld(alternate,inspect,alternateWorld)).find(row=>row[0]==="objective");
    if (nonlinear?.slice(0,4).join()!=="objective,Nonlinear,1.7,true")throw Error("Default for copied Nonlinear source "+JSON.stringify(nonlinear));
    const run=code=>evalWorld(source,code,world);
    const panel="document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]')";
    const action="document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
    await until("Original page copy button missing",()=>run("Boolean("+action+")"));
    await run("navigator.clipboard.writeText=async value=>globalThis.archiveReport=JSON.parse(value);"+action+".dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));true");
    const report=await until("Original page preview did not finish",async()=>{
      return run("("+panel+"?.querySelector('iframe')?.srcdoc.includes('END OF ARCHIVED COMPONENTS') && [..."+panel+".querySelectorAll('button')].find(node=>node.textContent==='진단 복사')?.click(),globalThis.archiveReport)");
    });
    if(!report.integrity.ok || report.diagnostics.some(entry=>entry.status==="failed"))throw Error("Original page copy diagnostics "+JSON.stringify([report.integrity,report.diagnostics.map(({name,status,runtime,errorCode})=>[name,status,runtime,errorCode])]));
    const payload=await evalWorld(worker,`(async()=>{
      const id=${JSON.stringify(report.packageId)};
      const draft=await readDirectData("draft:"+id);
      const data=await Promise.all(draft.assets.map((_,i)=>readDirectData(directAssetKey(id,i))));
      const entries=[];
      for(const entry of data){
        const visual=entry?.visual;
        if(visual?.widget || visual?.seriesCharts?.length)entries.push([visual.widget?.kind||visual.seriesCharts[0].type,
          await notionHybridBuildHtml(visual,true,{compactCharts:true})]);
      }
      return {entries,children:draft.children};
    })()`);
    const callout=payload.children.find(block=>block.type==="callout");
    const mixed=callout?.callout.children;
    if (!mixed || !mixed.some(block=>block.type==="column_list") || !mixed.some(block=>block.type==="table")
      || !mixed.some(block=>block.type==="equation") || !JSON.stringify(mixed).includes('"color":"green"')
      || !JSON.stringify(mixed).includes("Completed") || !JSON.stringify(mixed).includes("55.00"))
      throw Error("Original report lost styled header, metrics, equation or table "+JSON.stringify(mixed));
    const host=await page("https://app.notion.com/original-widget-test","<!doctype html><style>body{margin:0;background:#191919}iframe{display:block;max-width:100%;border:0}</style><iframe sandbox='allow-scripts' width='720' height='510'></iframe>");
    await call("Emulation.setDeviceMetricsOverride",{width:800,height:640,deviceScaleFactor:1,mobile:false},host);
    const frames=new Set([host]);
    const prior=listener.get(host);
    listener.set(host,message=>{prior?.(message);if(message.method==="Target.attachedToTarget"){
      frames.add(message.params.sessionId);void call("Runtime.enable",{},message.params.sessionId).catch(()=>{});
    }});
    await call("Target.setAutoAttach",{autoAttach:true,waitForDebuggerOnStart:false,flatten:true},host);
    const entries=new Map(payload.entries);
    async function open(kind,width=720,file=entries.get(kind)) {
      if(!file)throw Error("No generated HTML "+kind);
      await evalWorld(host,`(()=>{const frame=document.querySelector('iframe');frame.width=${width};
        frame.srcdoc=${JSON.stringify(file.replace("<main ", '<main data-test-kind="'+kind+'" '))};return true;})()`);
      const query=await until("Original fixture HTML did not load "+kind,async()=>{
        for(const session of frames)for(const ctx of contexts.get(session)||[]){
          if(await evalWorld(session,`window!==top && innerWidth===${width} && document.readyState==="complete" &&
            document.querySelector('main[data-test-kind="${kind}"]') !== null`,ctx.id).catch(()=>false))
            return expr=>evalWorld(session,expr,ctx.id);
        }
      });
      if (process.env.NHC_LAYOUT_SCREENSHOTS && ["line","pie","configuration","progress","metrics","flex","objective"].includes(kind)) {
        const {data}=await call("Page.captureScreenshot",{format:"png",clip:{x:0,y:0,width,height:510,scale:1}},host);
        await writeFile(resolve(process.env.NHC_LAYOUT_SCREENSHOTS,kind+"-"+width+".png"),Buffer.from(data,"base64"));
      }
      return query;
    }
    const objective=await open("objective");
    const changes=await objective(`(()=>{
      const shape=document.querySelector("polyline"),before=shape.getAttribute("points");
      const outputs=()=>[...document.querySelectorAll('.nhc-widget-grid output')].map(item=>item.value);
      const initial=outputs();
      document.querySelector('input[value=Nonlinear]').click();
      const changed=outputs(), switched=shape.getAttribute("points")!==before;
      const x=document.querySelector("input[type=range]");x.value=2;x.dispatchEvent(new Event("input"));
      return [initial,changed,outputs(),switched];
    })()`);
    if (JSON.stringify(changes)!=='[["x = 1.7","2.89000"],["x = 1.7","1.20002"],["x = 2","0.83983"],true]')throw Error("Live objective reconstruction "+JSON.stringify(changes));
    const wave=await open("wave");
    const hz=await wave(`(()=>{const range=document.querySelector('input[type=range]'),curve=document.querySelector("polyline");
      const original=curve.getAttribute("points");range.stepUp();range.dispatchEvent(new Event("input"));
      return [range.value,curve.getAttribute("points")!==original,document.querySelector("svg").getAttribute("aria-label")];})()`);
    if(JSON.stringify(hz)!=='["4",true,"4 Hz 사인파, 0~1초"]')throw Error("Wave formula and slider state "+JSON.stringify(hz));
    const config=await open("configuration");
    const fields=await config(`(()=>{
      const solver=document.querySelector("select"),opts=[...solver.options].map(option=>option.textContent);
      solver.value="RNG k-ε";solver.dispatchEvent(new Event("change"));
      document.querySelector('input[value=Fine]').click();
      const summary=document.querySelector(".nhc-widget pre");
      return [opts,summary.textContent,summary.getBoundingClientRect().bottom,document.documentElement.scrollWidth];
    })()`);
    if(fields[0].join()!=="k-ω SST,RNG k-ε,Spalart–Allmaras,Transition SST" || !fields[1].includes("Mesh: Fine")
      || !fields[1].includes("Solver: RNG k-ε") || fields[2]>510 || fields[3]>720)throw Error("CFD layout or changes "+JSON.stringify(fields));
    const deck=await open("metrics");
    const kpi=await deck(`(()=>{const cards=[...document.querySelectorAll(".nhc-metrics section")];const b=cards.map(x=>x.getBoundingClientRect());
      return [cards.length,b[0].y===b[1].y,b[2].y>b[1].y,document.querySelector("main").getBoundingClientRect().y];})()`);
    if(kpi[0]!==4 || !kpi[1] || !kpi[2] || kpi[3]<40)throw Error("KPI card composition "+JSON.stringify(kpi));
    const narrow=await open("metrics",320);
    if(!await narrow(`(()=>{const b=[...document.querySelectorAll(".nhc-metrics section")].map(x=>x.getBoundingClientRect());
      return b[1].y>b[0].y && document.documentElement.scrollWidth<=innerWidth;})()`))throw Error("KPI narrow layout");
    const flex=await open("flex");
    if(JSON.stringify(await flex("[document.querySelectorAll('.nhc-layout-row').length,document.querySelectorAll('.nhc-layout-row svg').length]"))!=="[3,6]")
      throw Error("Horizontal flex row geometry or icons lost");
    const bars=await open("bars");
    if(JSON.stringify(await bars("[...document.querySelectorAll('meter')].map(item=>item.value)"))!=="[70,65,65,65]")
      throw Error("Horizontal progress bars lost their values");
    const checklist=await open("progress");
    const checked=await checklist(`(()=>{
      const widget=document.querySelector('[data-nhc-widget]');
      const progress=widget.querySelector("progress"),before=progress.value;
      widget.querySelector('input[type=checkbox]:not(:checked)').click();
      return [before,progress.value,widget.getBoundingClientRect().top,widget.getBoundingClientRect().bottom];
    })()`);
    if(checked[0]!==2 || checked[1]!==3 || checked[2]<8 || checked[3]>510)throw Error("Original checklist and frame "+JSON.stringify(checked));
    const chartFiles=payload.entries.filter(([name])=>name==="line" || name==="pie");
    if(chartFiles.length!==3)throw Error("Expected original 4.1, 4.4 and 4.5 charts");
    for(const [name,file] of chartFiles){
      if(!file.includes("data-nhc-source-legend"))throw Error("No original legend marker for "+name);
      const drawing=await open(name,720,file);
      const check=await drawing(`[document.querySelectorAll('[data-nhc-source-legend]').length,
        document.querySelectorAll('.nhc-series svg').length,document.querySelectorAll('.nhc-series [data-nhc-tooltip]').length,
        document.querySelector("main").getBoundingClientRect().y]`);
      if(check[0] || check[1]!==1 || check[2]<2 || check[3]<8)throw Error("Duplicate legend or chart spacing "+name+" "+JSON.stringify(check));
    }
    await run("[..."+panel+".querySelectorAll('button')].find(node=>node.textContent==='닫기').click();true");
    await until("Original markup draft retained",()=>evalWorld(worker,"readDirectData("+JSON.stringify("draft:"+report.packageId)+").then(data=>!data)"));
    for(const tab of [source,alternate,host])await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},tab)).targetInfo.targetId});
    console.log("PASS: captured ChatGPT web markup prepares both objective modes, the wave, four KPI cards, three icon rows, original ratio bars, CFD controls, stable mixed content and centered charts with one legend.");
  }
  if (!process.env.NHC_BASELINE_EXTENSION) {
    await newVisuals();
    await wrappedCompanionTables();
    await archivedChartTooltips();
    await fullAnswerComponents();
    await originalWidgetMarkup();
  }
  if (!process.env.NHC_NEW_ONLY) {
  await classify("cm",true);
  if(!process.env.NHC_BASELINE_EXTENSION) { await classify("cm",false); await classify("monaco",true); await classify("nested",false); await classify("rows",true); }
  if (!process.env.NHC_BASELINE_EXTENSION) await imageGalleryAndCapture();
  async function imageGalleryAndCapture() {
    const tinyPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMImPYcAAMHAc7HHWonAAAAAElFTkSuQmCC";
    const svg = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="50"><rect width="120" height="50" fill="teal"/></svg>');
    const images = [
      "data:image/png;base64," + tinyPng,
      "data:image/jpeg;base64," + tinyPng,
      "data:image/svg+xml," + svg,
      "data:image/png;base64," + tinyPng
    ];
    const gallery = images.map((src, i) =>
      '<div><button aria-label="Open image"><img width="120" height="56" src="' + src + '"></button><p>Caption ' + i + '</p></div>').join("");
    const frame = '<iframe sandbox width="180" height="56" srcdoc="<p>Frame rendered by Chrome</p>"></iframe>';
    const html = mockChat('<div class="user-message"><p>Private prompt</p><img src="' + images[0] + '"></div>'
      + '<h2>Response only</h2><p>Before</p><div style="display:grid;grid-template-columns:repeat(2,1fr)">' + gallery
      + '</div>' + frame + frame + '<p>END OF TEST</p>')
      .replace('</div></div><button data-testid="copy-turn-action-button">Copy</button>', '</div><button data-testid="copy-turn-action-button">Copy</button></div>');
    const url = "https://chatgpt.com/c/image-gallery";
    const session = await page(url, html);
    const world = await ownWorld(session, "typeof nhcImageExtractor?.readRendered === 'function'");
    const run = expression => evalWorld(session,expression,world);
    await call("Page.bringToFront", {}, session);
    await until("SVG fixture did not load", () => run("document.querySelectorAll('img')[3].naturalWidth === 120"));
    await run(`(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      globalThis.captureRequests = 0;
      chrome.runtime.sendMessage = (message, ...args) => {
        if (message.type === "CAPTURE_VISIBLE") ++captureRequests;
        return send(message, ...args);
      };
      navigator.clipboard.writeText = async json => { globalThis.galleryReport = JSON.parse(json); };
    })()`);
    const action = "document.querySelector('[data-testid=copy-turn-action-button]')?.nextElementSibling?.shadowRoot?.querySelector('button')";
    await until("Gallery N button missing", () => run("Boolean(" + action + ")"));
    await run(action + ".click();true");
    await until("Missing partial copy confirmation",()=>run("Boolean(document.querySelector('dialog[data-nhc-approve]'))"));
    await run("document.querySelector('dialog[data-nhc-approve] button:last-child').click();true");
    await until("Permission failure did not finish ordinary copy", () => run("document.querySelector('#__notion_hybrid_copy_toast')?.textContent.includes('복사 완료')"));
    if (await run("Boolean(document.querySelector('[data-nhc-approve]')) || captureRequests !== 0")) {
      throw Error("Ordinary copy requested approval or repeated a denied screenshot");
    }
    await run("captureRequests=0;document.querySelector('#__notion_hybrid_copy_toast')?.remove();" + action + ".dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));true");
    const panel = "document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]')";
    await until("Actual capture restriction did not lead to the correct preview", async () => {
      const text = await run(panel + "?.querySelector('[role=status]')?.textContent");
      if (!text?.includes("원본 화면 데이터 없음 2개")) throw Error(text || "waiting");
      return true;
    });
    const button = label => "[..."+panel+".querySelectorAll('button')].find(b=>b.textContent==="+JSON.stringify(label)+")";
    await run(button("진단 복사") + ".click();true");
    const report = await run("galleryReport");
    if (await run("captureRequests") !== 0
      || report.diagnostics.map(d => d.source || d.errorCode).join() !== "original_image,original_image,decoded_image,original_image,original_visual_unavailable,original_visual_unavailable") {
      throw Error("Unexpected media preparation: " + JSON.stringify(report.diagnostics));
    }
    const packed = await evalWorld(worker, "readDirectData(" + JSON.stringify("draft:" + report.packageId) + ").then(d=>d.children)");
    if (packed.map(b => b.type || "asset").join() !== "heading_2,paragraph,column_list,column_list,paragraph,paragraph,paragraph"
      || JSON.stringify(packed).includes("Private prompt")) throw Error("Images, captions or response boundary were lost");
    // Supply a genuine CDP image for the separate toolbar capture action.
    await run(panel + ".style.visibility='hidden';true");
    const screenshot = (await call("Page.captureScreenshot", { format:"png" }, session)).data;
    await run(panel + ".style.visibility='';true");
    const retry = "(async()=>{const tabs=await chrome.tabs.query({active:true,lastFocusedWindow:true});const tab=tabs[0];"
      + "if(!tab)throw Error('No fixture tab');globalThis.saveCapture=chrome.tabs.captureVisibleTab;"
      + "chrome.tabs.captureVisibleTab=async()=>"+JSON.stringify("data:image/png;base64," + screenshot)+";"
      + "await chrome.tabs.sendMessage(tab.id,{type:'COPY_HYBRID'});return true;})()";
    try {
      await evalWorld(worker,retry);
      await until("Capture retry did not copy", () => run("document.querySelector('#__notion_hybrid_copy_toast')?.textContent.includes('복사 완료')"));
      if (await run("captureRequests") !== 2) throw Error("Only the two failed frames should be recaptured");
      const staged = await evalWorld(worker,"readDirectData('stage').then(s=>s.batch.children)");
      if (JSON.stringify(staged).match(/"nhc_asset"/g)?.length !== 6 || JSON.stringify(staged).includes("Private prompt")
        || !JSON.stringify(staged.at(-1)).includes("END OF TEST")) throw Error("Retry dropped content or included the prompt");
    } finally {
      await evalWorld(worker,"if(globalThis.saveCapture) chrome.tabs.captureVisibleTab=globalThis.saveCapture;true");
    }
    console.log("PASS: partial gallery copy required confirmation and preserved separate rows as columns; Shift+N still exposes the separate optional two-frame capture retry.");
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},session)).targetInfo.targetId});
  }
  if (!process.env.NHC_BASELINE_EXTENSION && process.env.NHC_CLASSIFY_ONLY) await preserveVisualQuality();
  async function preserveVisualQuality(pasteFixture) {
    const vector = '<svg width="360" height="144" viewBox="0 0 360 144"><defs><pattern id="ticks" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 0h10" stroke="white"/></pattern></defs><rect width="360" height="144" fill="url(#ticks)"/><path d="M10 112L130 65L250 23" stroke="cyan"/><text x="22" y="120">Axis label</text></svg>';
    const bitmapSrc = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="40"><path fill="teal" d="M0 0h90v40H0z"/><rect x="10.2" width="0.16" height="40" fill="white"/></svg>');
    const wrap = content => '<div style="border:1px solid gray;border-radius:12px;padding:12px;width:400px">' + content + '</div>';
    const slider = (label, value) => '<div><div><label>' + label + '<input type="range" value="' + value + '"></label></div></div>';
    const checkbox = (label, checked) => '<div><label><input type="checkbox" ' + (checked ? "checked" : "") + '>' + label + '</label></div>';
    const html = mockChat('<p>Before</p><div data-testid="line-chart" style="width:360px">'
      + vector + '<ul class="sr-only"><li>0: SQP 1.2, Adam 1.3</li><li>10: SQP 0.6, Adam 0.9</li></ul><span style="position:fixed;width:1px;height:1px"></span></div><p>Chart caption</p>'
      + wrap('<strong>Slider panel</strong>' + slider("Velocity",35) + slider("Angle",7) + '<div><canvas width="360" height="55"></canvas></div>')
      + wrap('<strong>Task progress</strong><progress max="2" value="1"></progress>' + checkbox("First task",true) + checkbox("Second task",false))
      + wrap('<strong>Configuration</strong><div><label>Project <input type="text" value="Test project" oninput="fetch(\'/forbidden\')"></label></div>'
        + '<div><label>Solver <select><option>A</option><option selected>B</option></select></label></div>'
        + '<div><label>Notes <textarea>Source note</textarea></label></div>')
      + '<img width="270" height="120" src="' + bitmapSrc + '"><img width="100" height="40">'
      + '<p>PDF로 변환</p><p>END OF TEST</p>')
      .replace('<button data-testid="copy-turn-action-button">Copy</button>', '<button data-testid="copy-turn-action-button">Copy</button><a role="button" aria-label="PDF로 변환"><img width="300" height="300" src="' + bitmapSrc + '">PDF로 변환</a>')
      + '<script>const canvas=document.querySelector("canvas"); const ctx=canvas.getContext("2d");ctx.fillStyle="red";ctx.fillRect(20,10,240,25)</script>';
    const session = await page("https://chatgpt.com/c/quality",html);
    const world = await ownWorld(session,"typeof nhcImageExtractor?.readRendered === 'function'");
    const run = expression => evalWorld(session,expression,world);
    await call("Page.bringToFront",{},session);
    await until("Source SVG not loaded", () => run("document.querySelector('img').naturalWidth > 0"));
    await run(`globalThis.captureRequests=0;
      const realSend=chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage=(m,...args)=>{if(m.type==="CAPTURE_VISIBLE") captureRequests++;return realSend(m,...args)};
      navigator.clipboard.writeText=async txt=>{globalThis.quality=JSON.parse(txt)};true`);
    const action = "document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
    const panel = "document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]')";
    const button = name => "[..."+panel+".querySelectorAll('button')].find(b=>b.textContent==="+JSON.stringify(name)+")";
    await until("Quality copy button missing", () => run("Boolean("+action+")"));
    await run(action+".dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));true");
    await until("Quality preview not ready", async () => {
      const [src,status] = await run("["+panel+"?.querySelector('iframe')?.srcdoc,"+panel+"?.querySelector('[role=status]')?.textContent]");
      if (!src?.includes("END OF TEST")) throw Error(status || "waiting");
      return true;
    });
    await run(button("진단 복사")+".click();true");
    const report=await run("quality");
    if (await run("captureRequests") || report.diagnostics.map(d=>d.source).join() !== "interactive_html,interactive_html,original_html,decoded_image") {
      throw Error("Expected one vector, two whole cards and one decoded original: "+JSON.stringify(report.diagnostics));
    }
    const key=JSON.stringify(report.packageId);
    const data=await evalWorld(worker,`(async()=>{const id=${key}; const d=await readDirectData('draft:'+id);
      const a=await Promise.all(d.assets.map((_,i)=>readDirectData(directAssetKey(id,i)))); 
      const png=new DataView(await a[3].blob.slice(16,24).arrayBuffer());
      const image=await createImageBitmap(a[3].blob);
      const sample=new OffscreenCanvas(image.width,image.height).getContext('2d');
      sample.drawImage(image,0,0); image.close();
      const reds=[...sample.getImageData(90,180,8,1).data].filter((_,i)=>i%4===0);
      return {children:d.children, markup:a.slice(0,3).map(x=>x.visual.markup), formHtml:await notionHybridBuildHtml(a[2].visual,true), size:[png.getUint32(0),png.getUint32(4)], peak:Math.max(...reds)}})()`);
    const plain = b => b.paragraph?.rich_text.map(t=>t.text?.content || "").join("");
    const todos = data.children.filter(b=>b.type==="to_do").map(b=>[b.to_do.checked,b.to_do.rich_text[0].text.content]);
    const tables = data.children.filter(b=>b.type==="table").map(b=>b.table.children.map(row=>row.table_row.cells.map(cell=>cell.map(t=>t.text.content).join(""))));
    if (data.children.map(b=>b.type || "asset").join() !== "paragraph,asset,paragraph,asset,paragraph,to_do,to_do,asset,table,asset,paragraph,paragraph"
      || data.children.filter(b=>plain(b)==="PDF로 변환").length !== 1 || plain(data.children.at(-1)) !== "END OF TEST"
      || !data.markup[0].includes("<pattern") || !data.markup[0].includes("Axis label")
      || !data.markup[1].includes("Velocity") || !data.markup[1].includes("data:image/png") || !data.markup[1].includes('value="35"')
      || !data.markup[2].includes('value="Test project"') || /(?:oninput|<input[^>]*\sdisabled=|<select[^>]*\sdisabled=)/.test(data.markup[2])
      || JSON.stringify(todos) !== JSON.stringify([[true,"First task"],[false,"Second task"]])
      || JSON.stringify(tables) !== JSON.stringify([[["입력 항목","복사 시 값"],["Project","Test project"],["Solver","B"],["Notes","Source note"]]])
      || data.size.join() !== "810,360" || data.peak < 220) {
      throw Error("Source vector, whole widget, final paragraph or PNG pixels changed: "+JSON.stringify({size:data.size,peak:data.peak,children:data.children,report}));
    }
    const formWorks = await run("(async()=>{const frame=document.createElement('iframe');frame.sandbox='allow-same-origin';"
      + "const ready=new Promise(resolve=>frame.addEventListener('load',resolve,{once:true}));frame.srcdoc="
      + JSON.stringify(data.formHtml) + ";document.body.append(frame);await ready;"
      + "const d=frame.contentDocument;const text=d.querySelector('input');const select=d.querySelector('select');"
      + "const notes=d.querySelector('textarea');if(!text||!select||!notes||[text,select,notes].some(f=>f.disabled)||d.querySelector('form'))return false;"
      + "text.value='Edited';select.selectedIndex=0;notes.value='Changed';return [text.value,select.value,notes.value].join() === 'Edited,A,Changed';})()");
    if (!formWorks) throw Error("Local controls are not editable inside the standalone HTML sandbox");
    if (pasteFixture) {
      await run(button("Notion에 복사")+".click();true");
      await until("Structured fixture copy did not finish", () => run("document.querySelector('#__notion_hybrid_copy_toast')?.textContent.includes('복사 완료')"));
      await pasteFixture();
    } else {
      await run(button("닫기")+".click();true");
    }
    await call("Target.closeTarget",{targetId:(await call("Target.getTargetInfo",{},session)).targetInfo.targetId});
    console.log("PASS: interactive chart with embedded data, editable local HTML and Notion input values, native to-do blocks, and preserved SVG resolution.");
  }
  if(!process.env.NHC_CLASSIFY_ONLY) {
  const fixture = await readFile(join(import.meta.dirname, "fixtures", "answer.html"), "utf8");
  const library = process.argv[3] ? await readFile(resolve(process.argv[3]), "utf8") : null;
  const plot = library ? '<div data-testid="measurement-chart"><div id="runtime-chart"></div><button type="button" aria-label="View as table" aria-controls="linked-data">Chart options</button><div id="linked-data" hidden><table><tr><th>Category</th><th>Value</th></tr><tr><td>Group A</td><td>17.125</td></tr><tr><td>Group B</td><td>21.75</td></tr><tr><td>Group C</td><td>9</td></tr></table></div></div>'
    + '<script src="https://chatgpt.com/test-plotly.js"></script><script>'
    + 'Plotly.newPlot("runtime-chart",[{type:"bar",x:["Group A","Group B","Group C"],y:[17.125,21.75,9],marker:{color:"#bb783d"}}],'
    + '{width:420,height:260,paper_bgcolor:"#123341",plot_bgcolor:"#123341",font:{color:"#fff"},margin:{l:44,r:18,t:14,b:38}},'
    + '{displayModeBar:false});</script>' : "";
  const source = await page("https://chatgpt.com/c/copy-fixture", fixture.replace("<!-- TEST_PLOTLY -->", plot), library);
  const sourceWorld = await ownWorld(source, "typeof globalThis.notionHybridBlocks === 'function'");
  const cells = await evalWorld(source, "(async()=>{const bytes=Uint8Array.from(atob(" + JSON.stringify(workbookFixture())
    + "),c=>c.charCodeAt(0));return (await globalThis.notionHybridDataSources.fromFile(new File([bytes],'results.xlsx'))).rows;})()", sourceWorld);
  if (JSON.stringify(cells) !== JSON.stringify([["Alpha",17.125]])) throw new Error("XLSX final values did not parse correctly.");
  console.log("PASS: an XLSX workbook container decoded its actual text and decimal cells in Chrome.");
  const transferChecks = await evalWorld(source, "(async()=>{"
    + "const body=document.createElement('div'); body.innerHTML='<h2>Before<img alt=\"\" src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8wAA\">After</h2><table><tr><td>A<img src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8wAA\"></td></tr></table>';"
    + "const bundle=globalThis.notionHybridBlocks(body);"
    + "return bundle.children.length===4 && bundle.children[0].type==='heading_2' && bundle.children[1].nhc_asset===0 && bundle.children[2].table.children[0].table_row.cells[0][1].text.content==='[그림 1]' && bundle.children[3].nhc_asset===1;})()", sourceWorld);
  if (!transferChecks) throw new Error("Native heading or table with inline images was not preserved.");
  await call("Page.bringToFront", {}, source);
  await until("N button missing", () => evalWorld(source, "!!document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')", sourceWorld));
  const clickN = () => evalWorld(source, "document.querySelector('article > button').nextElementSibling.shadowRoot.querySelector('button').click(); true", sourceWorld);
  const copyText = () => evalWorld(source, "document.querySelector('#__notion_hybrid_copy_toast')?.textContent || ''", sourceWorld);
  if (library) await until("Plotly did not render", () => evalWorld(source, 'document.querySelectorAll("g.barlayer .point path").length === 3'));
  await clickN();
  await until("N did not finish copying", async () => (await copyText()).includes("복사 완료"));
  if (requests.length !== 2) throw new Error("Clicking N sent content to Notion.");
  await call("Browser.grantPermissions", { origin: "https://chatgpt.com", permissions: ["clipboardReadWrite"] });
  const clipboard = await evalWorld(source, "navigator.clipboard.readText()");
  if (!/^\u2062\u2062[\u200b\u200c]{128}\u2062$/.test(clipboard) || /(?:\u2063\u2063|\u2064\u2064)[\u200b\u200c]{128}[\u2063\u2064]$/.test(clipboard)) throw new Error("Only the new marker should be present.");

  const notion = await page("https://app.notion.com/Test-0123456789abcdef0123456789abcdef", '<!doctype html><main class="notion-page-content"><h1 contenteditable="true" data-block-id="01234567-89ab-cdef-0123-456789abcdef" id="title">Title</h1><div data-block-id="01234567-89ab-cdef-0123-456789abcdef" contenteditable="true" id="editor"><p data-block-id="' + anchor + '" id="row">Notion cursor</p></div></main>');
  const notionWorld = await ownWorld(notion, "typeof globalThis.notionHybridMarker?.identify === 'function'");
  const paste = async (title = false) => {
    await call("Page.bringToFront", {}, notion);
    await evalWorld(notion, title ? 'document.querySelector("#title").focus(); document.getSelection().collapse(document.querySelector("#title").firstChild, 2); true' : 'document.querySelector("#editor").focus(); document.getSelection().collapse(document.querySelector("#row").firstChild, 4); true');
    const key = { windowsVirtualKeyCode: 86, nativeVirtualKeyCode: 86, key: "v", code: "KeyV", modifiers: 2 };
    await call("Input.dispatchKeyEvent", { type: "keyDown", ...key, commands: ["Paste"] }, notion);
    await call("Input.dispatchKeyEvent", { type: "keyUp", ...key }, notion);
  };
  await evalWorld(notion, 'window.addEventListener("paste", (event) => { globalThis.observePaste = { trusted: event.isTrusted, target: event.target.id, markerHtml: event.clipboardData?.getData("text/html").includes("nhc-v41d-"), markerText: event.clipboardData?.getData("text/plain").includes("\\u2062\\u2062") }; }, true); true', notionWorld);
  await paste(true);
  await until("missing title guidance", async () => (await evalWorld(notion, "document.querySelector('#nhc-web-status')?.textContent || ''", notionWorld)).includes("본문에 커서"));
  if (patches.length) throw new Error("Title paste caused a write.");
  await paste();
  const succeeded = async () => {
    const status = await evalWorld(notion, "document.querySelector('#nhc-web-status')?.textContent || ''", notionWorld);
    if (status.includes("추가했습니다")) return true;
    if (status && !/추가하고|파일 \d+\/\d+ 처리/.test(status)) throw new Error(status);
    return false;
  };
  try {
    await until("Native clipboard paste did not complete", succeeded);
  } catch (error) {
    console.error("Native input", await evalWorld(notion, "globalThis.observePaste", notionWorld));
    throw error;
  }
  if (patches.length !== 1) throw new Error("Unexpected write count: " + patches.length);
  const payload = patches[0];
  if (JSON.stringify(payload.position) !== JSON.stringify({type:"after_block",after_block:{id:anchor}})) throw new Error("Wrong insertion anchor.");
  if (payload.children.map(({type}) => type).join() !== "paragraph,image,equation,embed,embed," + (library ? "embed," : "") + "table,paragraph") throw new Error("Block order changed: " + JSON.stringify(payload.children.map((item) => item.type + (item.type === "paragraph" ? ":" + item.paragraph.rich_text[0]?.text?.content : ""))) + " / " + JSON.stringify(uploads));
  if (payload.children[1].image.file_upload.id !== uploadId(1) || payload.children[2].equation.expression !== "\\frac{a}{b}" || payload.children[library ? 6 : 5].table.children[0].table_row.cells[0][0].type !== "equation") throw new Error("Image or equation lost.");
  if (payload.children[3].embed.file_upload.id !== uploadId(2) || payload.children[4].embed.file_upload.id !== uploadId(3)
    || uploads.map((file) => file.content_type).join() !== "image/png,text/html,text/html" + (library ? ",text/html" : "")) throw new Error("Visuals did not upload as original HTML blocks.");
  const htmlFiles = await evalWorld(worker, "globalThis.uploadedHTML");
  if (htmlFiles.length !== (library ? 3 : 2) || /originalBusinessLogicFixture|sourceButtonFixture|ntn_test_/.test(htmlFiles.join(""))) {
    throw new Error("Unexpected original script or credential in uploaded HTML.");
  }
  if (!htmlFiles[0].includes("script-src 'sha256-") || htmlFiles[1].includes("<script")) throw new Error("Unexpected script policy.");
  if (!htmlFiles[1].includes("border-radius: 11px") || !htmlFiles[1].includes("β₂ = 62.69°")
    || payload.children[4].embed.caption) throw new Error("Visual card frame or caption handling was lost.");
  if (library && !htmlFiles[2].includes("x: Group A · y: 17.125")) throw new Error("Exact values from the rendered Plotly graph were lost.");
  const chartRoot = await page("https://app.notion.com/saved-chart-test", '<!doctype html><iframe sandbox="allow-scripts"></iframe>');
  const frames = new Set([chartRoot]);
  const originalListener = listener.get(chartRoot);
  listener.set(chartRoot, (message) => {
    originalListener?.(message);
    if (message.method !== "Target.attachedToTarget" || message.params.targetInfo.type !== "iframe") return;
    frames.add(message.params.sessionId);
    void call("Runtime.enable", {}, message.params.sessionId).catch(console.error);
  });
  await call("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, chartRoot);
  async function openChart(html, expected) {
    const expectedId = JSON.parse(html.match(/id="nhc-data-chart" type="application\/json">([^<]+)<\/script>/)[1]).visualId;
    await evalWorld(chartRoot, "document.querySelector('iframe').srcdoc=" + JSON.stringify(html) + "; true");
    return until("Chart view is missing its editable original SVG", async () => {
      for (const session of frames) {
        for (const ctx of contexts.get(session) || []) {
          try {
            const result = await evalWorld(session, 'window !== window.top && [document.querySelector("details.nhc-data-details input[type=number]")?.value, JSON.parse(document.querySelector("#nhc-data-chart")?.textContent || "{}").visualId]', ctx.id);
            if (Array.isArray(result) && typeof result[0] === "string" && Number(result[0]) === expected && result[1] === expectedId) return { session, id: ctx.id };
          } catch {}
        }
      }
      return null;
    });
  }

  const nativeMarkup = '<div id="native-fixture" style="width:330px;height:195px">'
    + '<button aria-label="View as table" aria-controls="native-data">Table</button>'
    + '<table id="native-data" hidden><tr><th>Category</th><th>Value</th></tr><tr><td>Alpha</td><td>-2</td></tr><tr><td>Beta</td><td>4</td></tr></table>'
    + '<svg width="320" height="175" viewBox="0 0 320 175"><rect x="30" y="120" width="40" height="10" fill="#3672aa">'
    + '<title>Alpha: -2</title></rect><rect x="100" y="100" width="40" height="20" fill="#9c663a"><title>Beta: 4</title></rect></svg></div>';
  const nativeSvg = await evalWorld(source, "(async()=>{const shell=document.createElement('aside');"
    + "shell.innerHTML=" + JSON.stringify(nativeMarkup) + "; document.body.append(shell);"
    + "const node=shell.firstElementChild;const api=globalThis.notionHybridPreview;"
    + "const assets=await api.readVisualAssets(node,()=>{throw new Error('unexpected image')});"
    + "try{return api.freezeVisual(node,api.captureTheme(node),assets);}finally{shell.remove();}})()", sourceWorld);
  if (nativeSvg?.chart?.source?.type !== "chart_table" || !nativeSvg.chart.capabilities.dataEditing) {
    throw new Error("A matching accessible table could not bind to ordinary SVG.");
  }
  const nativeHtml = await evalWorld(worker, "globalThis.notionHybridBuildHtml(" + JSON.stringify(nativeSvg) + ")");
  const nativeFrame = await openChart(nativeHtml, -2);
  await evalWorld(nativeFrame.session, 'const number = document.querySelector("details input[type=number]"); number.value="-3";number.dispatchEvent(new Event("change"));true', nativeFrame.id);
  if (await evalWorld(nativeFrame.session, 'document.querySelector("rect[data-nhc-chart-node]").getAttribute("height")', nativeFrame.id) !== "15") {
    throw new Error("Ordinary SVG should update the exact negative bar geometry.");
  }
  console.log("PASS: accessible chart table + original SVG supports edits without Plotly or an extension-specific model.");
  if (library) {
    const serialized = htmlFiles[2].match(/id="nhc-data-chart" type="application\/json">([^<]+)<\/script>/)?.[1];
    if (!serialized) throw new Error("No editable chart dataset was attached.");
    const captured = JSON.parse(serialized);
    if (!captured.capabilities.dataEditing || captured.source.type !== "chart_table") {
      throw new Error("The linked table or bar binding did not validate: " + JSON.stringify(captured));
    }
    const bar = await openChart(htmlFiles[2], 17.125);
    const barPath = () => evalWorld(bar.session, 'document.querySelector("[data-nhc-chart-node]").getAttribute("d")', bar.id);
    const before = await barPath();
    await evalWorld(bar.session, 'const field = document.querySelector("details.nhc-data-details input[type=number]"); field.value="18"; field.dispatchEvent(new Event("change")); true', bar.id);
    const exportOk = await evalWorld(bar.session, `(async()=>{
      const out=[];
      const original=HTMLAnchorElement.prototype.click;
      const create=URL.createObjectURL.bind(URL);
      URL.createObjectURL=blob=>{out.push(blob.text());return create(blob)};
      HTMLAnchorElement.prototype.click=function(){};
      try {
        const buttons=[...document.querySelectorAll("details button")];
        for(const label of ["CSV 저장","JSON 저장"])buttons.find(b=>b.textContent===label).click();
        const [csv,json]=await Promise.all(out);
        return csv.includes(",") && JSON.parse(json).rows.length>0;
      } finally { HTMLAnchorElement.prototype.click=original; URL.createObjectURL=create; }
    })()`,bar.id);
    if(!exportOk) throw Error("Chart export content missing.");
    if (captured.edits[0] !== "category") throw new Error("Existing categorical tick labels did not bind.");
    await evalWorld(bar.session, 'const category = document.querySelector("details input[type=text]"); category.value="North";category.dispatchEvent(new Event("change"));true', bar.id);
    if (await evalWorld(bar.session, 'Array.from(document.querySelectorAll("svg text")).some(n=>n.textContent==="North")', bar.id) !== true) {
      throw new Error("Editing a category did not update its original tick label.");
    }
    const after = await barPath();
    if (before === after) throw new Error("Changing the table did not update the original bar geometry.");
    await evalWorld(bar.session, 'document.querySelector("details.nhc-data-details button").click(); true', bar.id);
    if (await barPath() !== before) throw new Error("Reset did not restore the original bar geometry.");

    const savedId = await until("Saved chart record is missing", () => evalWorld(worker,
      "readDirectData('editable-charts').then(data=>Object.values(data||{}).find(entry=>entry.visual.chart?.visualId===" + JSON.stringify(captured.visualId) + ")?.id)"));
    const editor = await page(optionUrl);
    await until("Saved chart is not listed", () => evalWorld(editor, "[...document.querySelector('#saved-chart').options].some(option=>option.value===" + JSON.stringify(savedId) + ")"));
    await evalWorld(editor, "const select = document.querySelector('#saved-chart'); select.value = " + JSON.stringify(savedId) + "; select.dispatchEvent(new Event('change')); true");
    await until("Saved chart fields unavailable", () => evalWorld(editor, 'document.querySelector("#saved-charts input[type=number]")?.value === "17.125"'));
    await evalWorld(editor, 'document.querySelector("#saved-charts input[type=number]").value = "18"; document.querySelector("#saved-charts form").requestSubmit(); true');
    await until("Notion existing block update failed", async () => {
      const feedback = await evalWorld(editor, 'document.querySelector("#saved-charts [role=status]").textContent');
      if (/저장했습니다/.test(feedback)) return true;
      if (feedback && !/저장하고/.test(feedback)) throw new Error(feedback);
      return false;
    });
    if (updatedBlocks.length !== 1 || !updatedBlocks[0].embed?.file_upload?.id) throw new Error("Persistence did not patch the existing HTML block exactly once.");
    const savedHtml = (await evalWorld(worker, 'globalThis.uploadedHTML')).at(-1);
    const reopened = await openChart(savedHtml, 18);
    const restored = await evalWorld(reopened.session, 'document.querySelector("[data-nhc-chart-node]").getAttribute("d")', reopened.id);
    if (restored !== after) throw new Error("Reopened HTML did not restore the saved geometry.");
    console.log("PASS: a real Plotly SVG kept its original shape and axis, edited from the chart table, then was saved to the same block and reopened.");
  }
  if (library) {
    const traces = {
      line: {type:"scatter",mode:"lines",x:[0,2,4,6],y:[1,-2,5,3],line:{simplify:false}},
      markers: {type:"scatter",mode:"markers",x:[0,2,4,6],y:[1,-2,5,3]},
      circle: {type:"pie",labels:["Alpha","Beta","Gamma"],values:[20,50,30],textinfo:"none",sort:false},
      ring: {type:"pie",labels:["Alpha","Beta","Gamma"],values:[20,50,30],hole:.45,textinfo:"none",sort:false}
    };
    const ids = Object.keys(traces);
    const fixture = '<!doctype html><body style="background:white">'
      + ids.map((id) => '<div id="' + id + '"></div>').join("")
      + '<script src="https://chatgpt.com/test-plotly.js"></script><script>'
      + 'Promise.all(Object.entries(' + JSON.stringify(traces) + ').map(([key,trace])=>Plotly.newPlot(key,[trace],'
      + '{width:440,height:250,margin:{l:44,r:18,t:14,b:35},showlegend:false},{displayModeBar:false}))).then(()=>window.plotsReady=true)</script>';
    const source = await page("https://chatgpt.com/c/verified-chart-types", fixture, library);
    await until("Plotly comparison charts did not render", () => evalWorld(source, "window.plotsReady === true"));
    const world = await ownWorld(source, "typeof globalThis.notionHybridPreview?.freezeVisual === 'function'");
    for (const id of ids) {
      const visual = await evalWorld(source, "(async()=>{"
        + "const node=document.getElementById(" + JSON.stringify(id) + "); const api=globalThis.notionHybridPreview;"
        + "const assets=await api.readVisualAssets(node,()=>{throw new Error('unexpected image')});"
        + "return api.freezeVisual(node,api.captureTheme(node),assets);})()", world);
      const supported = visual?.chart?.capabilities?.dataEditing;
      if (!supported) throw new Error("Editing geometry was not verified for " + id + ": " + JSON.stringify(visual?.chart));
      const html = await evalWorld(worker, "globalThis.notionHybridBuildHtml(" + JSON.stringify(visual) + ",false)");
      const index = visual.chart.edits[0] === true ? 0 : 1;
      const embedded = await openChart(html, visual.chart.rows[0][index]);
      const geometry = 'Array.from(document.querySelectorAll("[data-nhc-chart-node]"), n => n.getAttribute("d") + n.getAttribute("transform")).join("|")';
      const before = await evalWorld(embedded.session, geometry, embedded.id);
      const edit = id === "circle" || id === "ring" ? 25 : .5;
      await evalWorld(embedded.session, 'const input = document.querySelector("details.nhc-data-details input[type=number]"); input.value=' + edit + '; input.dispatchEvent(new Event("change")); true', embedded.id);
      if (await evalWorld(embedded.session, geometry, embedded.id) === before) throw new Error("Original geometry did not update for " + id);
    }
    console.log("PASS: original line, scatter, pie and donut SVGs generated by Plotly support verified geometry updates.");
  }
  const sandbox = await page("https://app.notion.com/fixture-sandbox", '<!doctype html><iframe sandbox="allow-scripts" width="460" height="500"></iframe>');
  const embeddedSessions = new Set([sandbox]);
  const beforeAttach = listener.get(sandbox);
  listener.set(sandbox, (message) => {
    beforeAttach?.(message);
    if (message.method === "Target.attachedToTarget" && message.params.targetInfo.type === "iframe") {
      const child = message.params.sessionId;
      embeddedSessions.add(child);
      void call("Runtime.enable", {}, child).catch(console.error);
    }
  });
  await call("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sandbox);
  await evalWorld(sandbox, "document.querySelector('iframe').srcdoc=" + JSON.stringify(htmlFiles[0]) + "; true");
  const frame = await until("Interactive HTML did not run in a sandboxed iframe", async () => {
    for (const session of embeddedSessions) {
      for (const ctx of contexts.get(session) || []) {
        try {
          if (ctx.auxData?.isDefault && await evalWorld(session, 'window !== window.top && document.querySelector("input[data-nhc-var]:not(:disabled)") !== null', ctx.id)) {
            return { session, id: ctx.id };
          }
        } catch {}
      }
    }
    return null;
  });
  const states = () => evalWorld(frame.session, "(() => {\n    const get = (key) => document.querySelector('[data-nhc-key=\"' + key + '\"]');\n    const bar = get('bar');\n    return { fill: getComputedStyle(bar).fill, theme: getComputedStyle(document.documentElement).backgroundColor,\n      bar:bar.getAttribute('width'), tip:bar.querySelector('title').textContent, product:get('product').textContent,\n      point:get('point').getAttribute('cx'), path:get('wave').getAttribute('d'), injected:Boolean(get('unsafe').querySelector('img')) };\n  })()", frame.id);
  const initial = await states();
  if (initial.fill !== "rgb(118, 214, 166)" || initial.theme !== "rgb(17, 24, 39)"
    || initial.bar !== "140" || initial.tip !== "Hit rate: 70" || initial.product !== "210%" || initial.point !== "70") {
    throw new Error("Original style or rendered data was changed during cloning: " + JSON.stringify(initial));
  }
  await evalWorld(frame.session, 'const slider = document.querySelector("input[data-nhc-var]"); slider.value = "4"; slider.dispatchEvent(new Event("input")); true', frame.id);
  const adjusted = await states();
  if (adjusted.product !== "280%" || adjusted.path === initial.path) throw new Error("Changing amplitude did not update the original shapes.");
  await evalWorld(frame.session, 'const cell = document.querySelector("td[data-nhc-var]"); cell.textContent = "82"; cell.dispatchEvent(new Event("blur")); true', frame.id);
  const edited = await states();
  if (edited.bar !== "164" || edited.point !== "82" || edited.tip !== "Hit rate: 82" || edited.product !== "328%" || edited.injected) {
    throw new Error("Shared dataset, tooltip, or output escaping failed: " + JSON.stringify(edited));
  }
  await evalWorld(frame.session, 'document.querySelector("[data-nhc-reset]").click(); true', frame.id);
  await evalWorld(frame.session, 'const bad = document.querySelector("td[data-nhc-var]"); bad.textContent = "invalid"; bad.dispatchEvent(new Event("blur")); true', frame.id);
  if (await evalWorld(frame.session, 'document.querySelector("td[data-nhc-var]").textContent', frame.id) !== "70") throw new Error("Invalid table input did not revert.");
  const reset = await states();
  if (JSON.stringify(reset) !== JSON.stringify(initial)) throw new Error("Reset did not restore the captured state.");
  await paste();
  await until("duplicate copy not detected", async () => (await evalWorld(notion, "document.querySelector('#nhc-web-status')?.textContent || ''", notionWorld)).includes("이미 붙여넣은"));
  if (patches.length !== 1) throw new Error("Duplicate append occurred.");
  await call("Page.bringToFront", {}, source);
  await clickN();
  await until("Second N did not finish copying", async () => (await copyText()).includes("복사 완료"));
  nested = true;
  await evalWorld(notion, "document.body.style.backgroundColor = '#191919'; true");
  rejectNextHtml = true;
  await paste();
  await until("Fallback after HTML rejection did not finish", async () => {
    const status = await evalWorld(notion, "document.querySelector('#nhc-web-status')?.textContent || ''", notionWorld);
    return status.includes("추가했습니다") && status.includes("이미지로 대체된 시각화 1개");
  });
  if (patches.length !== 2 || targetParents[1] !== listId
    || patches[1].position.after_block.id !== anchor || patches[1].children[3].type !== "image" || patches[1].children[4].type !== "embed") {
    throw new Error("Fallback should replace only the rejected HTML and preserve the nested insertion position.");
  }
  const fallbackHtml = await evalWorld(worker, "globalThis.uploadedHTML");
  if (!fallbackHtml.at(-1).includes("--nhc-ambient:transparent")) throw new Error("Matching dark themes should share the surrounding background.");
  await call("Page.bringToFront", {}, source);
  await clickN();
  await until("Third N did not finish copying", async () => (await copyText()).includes("복사 완료"));
  rejectEmbedAppend = true;
  await paste();
  await until("Fallback after embed validation rejection did not finish", async () => {
    const status = await evalWorld(notion, "document.querySelector('#nhc-web-status')?.textContent || ''", notionWorld);
    return status.includes("추가했습니다") && status.includes("이미지로 대체된 시각화 1개");
  });
  if (patches.length !== 3 || patches[2].children[3].type !== "embed" || patches[2].children[4].type !== "image") {
    throw new Error("Only the named invalid Embed should be replaced, and no duplicate append should occur.");
  }
  console.log("PASS: a rejected HTML visual falls back to PNG in its original position.");
  console.log("PASS: Notion HTML mock kept the dark theme, SVG, exact values, hover text, slider, table edits, shared outputs, and reset.");
  console.log("PASS: genuine Chrome clipboard and Ctrl+V triggered one ordered image, display math, and table with inline math append at the caret.");
  await runV042Scenarios();
  async function runV042Scenarios() {
    const open = async (html, tag) => {
      const session = await page("https://chatgpt.com/c/v042-" + tag, html);
      const world = await ownWorld(session, "typeof globalThis.nhcImageExtractor?.read === 'function'");
      await call("Page.bringToFront", {}, session);
      const action = "document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
      await until("N button missing from " + tag, () => evalWorld(session, "Boolean(" + action + ")", world));
      const click = (shift = false) => evalWorld(session,
        action + ".dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:" + shift + "})); true", world);
      const copied = async () => until("Copy did not complete: " + tag, async () => {
        const result = await evalWorld(session, "document.querySelector('#__notion_hybrid_copy_toast')?.textContent || ''", world);
        if (result.includes("복사 완료")) return result;
        if (result && !/^(?:이미지 읽기|시각화 준비) ·/.test(result)) throw new Error(result);
        return false;
      });
      return { session, world, click, copied };
    };
    const single = await open(mockChat('<p>Before</p><figure style="width:320px;height:90px"><mark>Measured</mark><svg width="100" height="40"><rect width="80" height="30"/></svg></figure>'), "single-visual");
    await evalWorld(single.session,"globalThis.notionHybridVisualModel.readModel = () => {throw Error('model_unavailable')}; true",single.world);
    await single.click();
    await single.copied();
    const singlePacket = await evalWorld(worker,"(async()=>{const s=await readDirectData('stage');const a=await readDirectData(s.batch.assets[0].key);return [s.batch.children.map(b=>b.type||'asset'),a.visual.markup.includes('Measured'),a.visual.markup.includes('<rect'),s.batch.warnings.snapshot]})()");
    if (JSON.stringify(singlePacket) !== '[["paragraph","asset"],true,true,0]') throw Error("Single static visual not preserved.");
    await paste();
    await until("Single visual paste missing",succeeded);
    console.log("PASS: one paragraph and one original visual survived model extraction failure, without PNG.");
    const editor = await open(controlAnswer(), "controls");
    const previewSessions = new Set([editor.session]);
    const previousListener = listener.get(editor.session);
    listener.set(editor.session, (message) => {
      previousListener?.(message);
      if (message.method !== "Target.attachedToTarget" || message.params.targetInfo.type !== "iframe") return;
      previewSessions.add(message.params.sessionId);
      void call("Runtime.enable", {}, message.params.sessionId).catch(console.error);
    });
    await call("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, editor.session);
    await editor.click(true);
    const previewInfo = () => evalWorld(editor.session,
      "(()=>{const panel=document.querySelector('section[aria-label=\"Notion 복사 미리보기\"]');return [panel?.querySelector('[role=status]')?.textContent,panel?.querySelector('iframe')?.srcdoc]})()", editor.world);
    const [initialStatus, preview] = await until("V0.4.3 preview did not finish", async () => {
      const data = await previewInfo();
      return data[1]?.includes("Before") && data;
    });
    if (!initialStatus.includes("image_format") || !preview.includes("Grid card A") || !preview.includes("code-language=\"python\"")) {
      throw new Error("Preview diagnostics, grid or Python missing: " + initialStatus);
    }
    await until("Preview did not receive original image bytes", async () => {
      for (const session of previewSessions) {
        for (const ctx of contexts.get(session) || []) {
          const works = await evalWorld(session, "window !== window.top && [...document.querySelectorAll('img[data-nhc-image]')].some(node=>node.naturalWidth>0 && node.src.startsWith('blob:'))", ctx.id).catch(() => false);
          if (works) return true;
        }
      }
      return false;
    });
    await evalWorld(editor.session, "document.querySelector('#failed-one').src=window.validFixtureImage; document.querySelector('pre code').textContent='Edited after preview'; true");
    await evalWorld(editor.session, "Array.from(document.querySelectorAll('section[aria-label=\"Notion 복사 미리보기\"] button')).find(b=>b.textContent==='실패 항목 재시도').click(); true", editor.world);
    await until("Failed image retry did not finish", async () => {
      const [status, html] = await previewInfo();
      return html?.includes("again") && status.includes("3번") && !status.includes("2번 (image_");
    });
    const draftId = await evalWorld(worker,"(async()=>{const keys=await localData('readonly',store=>store.getAllKeys(IDBKeyRange.bound('draft:','draft:\\uffff')));if(keys.length!==1)throw Error('Draft count '+keys.length);return keys[0].slice(6)})()");
    const requestsBeforeCopy = requests.length;
    const patchedBefore = patches.length;
    const filesBefore = (await evalWorld(worker, "globalThis.uploadedHTML.length"));
    await editor.click();
    await until("Copy omitted failed item without consent",()=>evalWorld(editor.session,"Boolean(document.querySelector('dialog[data-nhc-approve]'))",editor.world));
    await evalWorld(editor.session,"document.querySelector('dialog[data-nhc-approve] button:last-child').click();true",editor.world);
    await editor.copied();
    if (await evalWorld(editor.session,"Boolean(document.querySelector('[data-nhc-approve]'))",editor.world)) throw Error("Copy asked for approval on a partial result.");
    if (requests.length !== requestsBeforeCopy) throw new Error("Preview copy started a remote write.");
    const persisted = await evalWorld(worker, "(async()=>{const s=await readDirectData('stage');return {assets:s.batch.assets,types:s.batch.children.map(b=>b.type||'asset')}})()");
    if (await evalWorld(worker,"readDirectData(\x27stage\x27).then(s=>s.key)") !== draftId) throw Error("Preview and staged package IDs differ.");
    if (persisted.types.filter((type) => type === "asset").length <= persisted.assets.length) throw new Error("Duplicates in the same package were not deduplicated.");
    rejectSendOnce = true;
    rateLimitOnce = true;
    await paste();
    await until("Paste did not request consent for failed upload",()=>evalWorld(notion,"Boolean(document.querySelector('[data-nhc-approve]'))",notionWorld));
    await evalWorld(notion,"document.querySelector('[data-nhc-approve]:last-child').click();true",notionWorld);
    await until("Partial paste did not finish", async () => {
      return patches.length > patchedBefore && await succeeded();
    });
    if (await evalWorld(notion,"Boolean(document.querySelector('[data-nhc-approve]'))",notionWorld)) throw Error("Paste asked for approval on a partial result.");
    const result = patches[patchedBefore].children;
    const classes = result.map((block) => block.type).join();
    if (!classes.startsWith("paragraph,paragraph,paragraph,paragraph,image,to_do,to_do,code,code") || classes.split("embed").length !== 5) {
      throw new Error("Partial copy changed order: " + JSON.stringify(result.map((item) => [item.type,item.paragraph?.rich_text[0]?.text?.content])));
    }
    const codes = result.filter((block) => block.type === "code").map(({code}) => [code.language, code.rich_text.map((entry)=>entry.text.content).join("")]);
    const expected = [["python",'if True:\n    print("yes")\n\n    print("again")\n'],["javascript","const two = 2;\n  const four = 4;\n"]];
    if (JSON.stringify(codes) !== JSON.stringify(expected) || !result[5].to_do.checked || result[6].to_do.checked
      || result[6].to_do.children[0].type !== "bulleted_list_item") throw new Error("Language, exact code or checklists were lost: " + JSON.stringify(codes));
    const html = (await evalWorld(worker, "globalThis.uploadedHTML.slice(" + filesBefore + ")"));
    const grid = html.find((file) => file.includes("Grid card A"));
    const range = html.find((file) => file.includes("aria-valuenow=\"37\""));
    const checklist = html.find((file) => file.includes("Verified tasks"));
    const custom = html.find((file) => file.includes("Custom settings"));
    if (!/(?:grid-template(?:-columns)?|grid):/.test(grid || "") || !grid.includes("gap: 13px") || !grid.includes("border-radius: 12px")
      || !range?.includes("::-webkit-slider-thumb") || !range.includes("::-webkit-slider-runnable-track")
      || !range.includes('min="2" max="18" step="2"') || !custom?.includes('role="checkbox" aria-checked="mixed"')) {
      throw new Error("Measured grid, range track/thumb, or custom checkbox not preserved: " + JSON.stringify({
        grid: grid?.match(/[^;"]*(?:grid-template-columns|gap|border-radius):[^;"]+/g)?.slice(0,6),
        range: range?.match(/<input[^>]*>|::-webkit-slider-[^{]+/g)?.map((part)=>part.split('style=')[0]),
        custom: custom?.match(/<span[^>]*aria-checked[^>]*>/g)?.map((part)=>part.split('style=')[0]),
        htmlCount: html.length
      }));
    }
    async function checkFrame(source, selector) {
      await evalWorld(sandbox, "document.querySelector('iframe').srcdoc=" + JSON.stringify(source) + "; true");
      return until("Copied control did not load in sandbox", async () => {
        for (const session of embeddedSessions) {
          for (const ctx of contexts.get(session) || []) {
            const found = await evalWorld(session, "window !== window.top && Boolean(document.querySelector(" + JSON.stringify(selector) + "))", ctx.id).catch(() => false);
            if (found) return { session, id: ctx.id };
          }
        }
        return null;
      });
    }
    const gridFrame = await checkFrame(grid, 'main.nhc-visual b');
    const actualGrid = await evalWorld(gridFrame.session, "(()=>{const card=[...document.querySelectorAll('div')].find(b=>b.textContent.startsWith('Grid card A')&&getComputedStyle(b).display==='grid');return [getComputedStyle(card).gridTemplateColumns,getComputedStyle(card).gap,card.getBoundingClientRect().width]})()", gridFrame.id);
    if (actualGrid[0].split(" ").length !== 2 || actualGrid[1] !== "13px" || Math.abs(actualGrid[2] - 414) > 1) {
      throw new Error("Grid geometry differs in sandbox: " + JSON.stringify(actualGrid));
    }
    const rangeFrame = await checkFrame(range, "[data-nhc-slider]");
    const nativeRange = await evalWorld(rangeFrame.session, "(()=>{const input=document.querySelector('[data-nhc-slider]');const before=input.value;input.stepUp();return [before,input.value,input.disabled]})()", rangeFrame.id);
    if (JSON.stringify(nativeRange) !== '["8","10",false]') throw new Error("Native slider range or movement changed.");
    const taskFrame = await checkFrame(checklist, '[data-nhc-check-progress]');
    const step = (expression) => evalWorld(taskFrame.session, expression, taskFrame.id);
    const taskState = () => step("[document.querySelector('progress').value,...Array.from(document.querySelectorAll('output'),node=>node.textContent),document.querySelectorAll('input')[2].indeterminate]");
    if (JSON.stringify(await taskState()) !== '[1,"1/21","4.8%",true]') throw new Error("Initial task state changed.");
    await step("document.querySelectorAll('input')[1].click(); true");
    if (JSON.stringify(await taskState()) !== '[2,"2/21","9.5%",true]') throw new Error("Checked count/percentage/progress did not update.");
    await step("document.querySelector('[data-nhc-check-reset]').click(); true");
    if (JSON.stringify(await taskState()) !== '[1,"1/21","4.8%",true]') throw new Error("Task reset failed.");
    const customFrame = await checkFrame(custom, "[data-nhc-custom]");
    const customState = await evalWorld(customFrame.session, "(()=>{const box=document.querySelector('[data-nhc-custom]');box.click();return [box.getAttribute('aria-checked'),getComputedStyle(box,'::before').backgroundColor]})()", customFrame.id);
    if (JSON.stringify(customState) !== '["true","rgb(47, 155, 102)"]') throw new Error("Custom checkbox visual state did not update.");
    console.log("PASS: V0.4.4 preview retry, immutable copy, currentSrc, blob/data PNG, dedup, two code languages, to-do, grid, sliders, task progress and 429/415 partial transfer.");

    if (!process.env.NHC_STRESS) return;
    await evalWorld(worker, "(()=>{const real=DirectNotion.prototype.request; DirectNotion.prototype.request=function(...args){this.lastRequest=0;return real.apply(this,args)}; return true})()");
    const negative = await open(stressAnswer(2, 0).html, "image-limits");
    await evalWorld(negative.session, "(()=>{const img=document.querySelector('[data-fixture]');img.src='/fixture-large.png';const fetchReal=globalThis.fetch;globalThis.fetch=async (url,init)=>String(url).endsWith('/fixture-large.png')?new Response(new Uint8Array(1),{headers:{'Content-Type':'image/png','Content-Length':'22020096'}}):fetchReal(url,init);return true})()", negative.world);
    await negative.click();
    await until("Oversize image partial approval missing",()=>evalWorld(negative.session,"Boolean(document.querySelector('dialog[data-nhc-approve]'))",negative.world));
    await evalWorld(negative.session,"document.querySelector('dialog[data-nhc-approve] button:last-child').click();true",negative.world);
    const negativeStatus = await negative.copied();
    if (!negativeStatus.includes("준비 실패 1개")) throw new Error("Oversize image was not isolated.");
    const negativeCount = patches.length;
    await paste();
    await until("oversize image should leave remaining content", async () => patches.length > negativeCount && await succeeded());
    if (!patches[negativeCount].children.some((node) => node.type === "image") ||
      !patches[negativeCount].children.some((node) => node.paragraph?.rich_text[0]?.text?.content.includes("[이미지 1 준비 실패]"))) {
      throw new Error("Oversize input removed a valid block or lost its placeholder.");
    }
    console.log("PASS: an image with a declared length above 20 MiB leaves a placeholder and other content still inserts.");
    const cases = [...stressCases, [3, 0, true]];
    for (const [index, [images, visuals, large]] of cases.entries()) {
      const label = index < 10 ? "T" + String(index + 1).padStart(2, "0") : "large";
      const sample = stressAnswer(images, visuals, large);
      const target = await open(sample.html, label);
      const beforeUploads = uploads.length;
      const beforePatches = patches.length;
      const beforeHeap = (await call("Runtime.getHeapUsage", {}, target.session)).usedSize;
      const baselineWorker = (await call("Runtime.getHeapUsage", {}, worker)).usedSize;
      let sourceHeap = beforeHeap;
      let workerHeap = baselineWorker;
      let sampling = Promise.resolve();
      const timer = setInterval(() => {
        sampling = Promise.all([call("Runtime.getHeapUsage", {}, target.session), call("Runtime.getHeapUsage", {}, worker)])
          .then(([s,w]) => { sourceHeap = Math.max(sourceHeap, s.usedSize); workerHeap = Math.max(workerHeap, w.usedSize); }).catch(() => {});
      }, 120);
      let started = performance.now();
      let prepared;
      let stored;
      try {
        await target.click();
        await target.copied();
        prepared = Math.round(performance.now() - started);
        stored = await evalWorld(worker, "(async()=>{const stage=await readDirectData('stage');const packet=await readDirectData('packet:'+stage.key);return {mediaBytes:packet.size,assets:packet.count,children:stage.batch.children.length}})()");
        await paste();
        await until("stress " + label + " did not insert", async () => patches.length > beforePatches && await succeeded());
      } finally {
        clearInterval(timer);
        await sampling;
      }
      const added = patches.slice(beforePatches);
      const actual = added.flatMap(({children}) => children);
      const types = actual.map(({type}) => type);
      const markers = actual.filter((entry) => entry.type === "paragraph").map((entry) => entry.paragraph.rich_text[0].text.content);
      const result = { label, images, visuals, extracted: stored.assets, uploads: uploads.length - beforeUploads,
        inserted: actual.length, batches: added.length, mediaBytes: stored.mediaBytes, prepareMs:prepared,
        totalMs:Math.round(performance.now() - started), sourcePeakJsHeap:sourceHeap, workerPeakJsHeap:workerHeap,
        orderCorrect: JSON.stringify(types) === JSON.stringify(sample.expected), duplicateBlocks:actual.length - sample.expected.length };
      if (large && stored.mediaBytes < 3 * 256 * 1024) throw new Error("Large image fixture did not require multiple asset chunks.");
      if (!result.orderCorrect || markers.join("|") !== ["Start",...Array.from({length: sample.mediaCount},(_,i)=>"Item "+(i+1)),"End"].join("|")
        || result.uploads !== sample.mediaCount || stored.assets !== sample.mediaCount || stored.children !== actual.length) {
        throw new Error("Stress order, duplicates or assets failed: " + JSON.stringify(result));
      }
      if (added.length > 1 && added[1].position.after_block.id !== added[0].lastId) {
        throw new Error("Split batch did not continue after the last confirmed block.");
      }
      const inserted = patches.length;
      await paste();
      await until("stress duplicate paste feedback", async () => (await evalWorld(notion, "document.querySelector('#nhc-web-status')?.textContent || ''", notionWorld)).includes("이미 붙여넣은"));
      if (patches.length !== inserted) throw new Error("A second Ctrl+V duplicated " + label);
      console.log("STRESS " + JSON.stringify(result));
      await evalWorld(worker, "globalThis.uploadedHTML.length=0; true");
      const {targetInfo} = await call("Target.getTargetInfo", {}, target.session);
      await call("Target.closeTarget", {targetId:targetInfo.targetId});
    }

    const target = await open(stressAnswer(50, 1).html, "resume");
    const before = patches.length;
    const beforeFiles = uploads.length;
    await target.click();
    await target.copied();
    appendFailure = 403;
    appendFailureAfter = before + 1;
    await paste();
    await until("resume should report a confirmed prefix", async () => (await evalWorld(notion,"document.querySelector('#nhc-web-status')?.textContent || ''",notionWorld)).includes("80개 삽입 후 중단"));
    let workerVersion;
    const observeWorker = listener.get(opt);
    listener.set(opt, message => {
      observeWorker?.(message);
      if (message.method !== "ServiceWorker.workerVersionUpdated") return;
      const version = message.params.versions.find(v => v.scriptURL === "chrome-extension://" + id + "/background.js");
      if (version) workerVersion = version;
    });
    await call("ServiceWorker.enable",{},opt);
    await until("worker version not reported",()=>workerVersion?.runningStatus === "running");
    await call("Fetch.disable",{},worker);
    await call("Target.detachFromTarget",{sessionId:worker});
    listener.delete(worker);
    await call("ServiceWorker.stopWorker",{versionId:workerVersion.versionId},opt);
    await until("worker not stopped",()=>workerVersion?.runningStatus === "stopped");
    if (!await evalWorld(opt,"chrome.runtime.sendMessage({type:'NHC_SETTINGS_STATUS'}).then(r=>r.connected ?? r.direct)")) throw Error("Worker failed to reopen credential.");
    const restarted = await until("restarted worker missing",async()=> (await call("Target.getTargets")).targetInfos.find(t=>t.type==="service_worker" && t.url==="chrome-extension://"+id+"/background.js"));
    worker=(await call("Target.attachToTarget",{targetId:restarted.targetId,flatten:true})).sessionId;
    // Network interception IDs expire when Chrome restarts a worker.
    // Bind the same fixture server directly to fetch in the replacement worker.
    await call("Runtime.enable",{},worker);
    await call("Runtime.addBinding",{name:"nhcFixtureRequest"},worker);
    listener.set(worker,m=>{
      if(m.method!=="Runtime.bindingCalled" || m.params.name!=="nhcFixtureRequest") return;
      const {requestId,request}=JSON.parse(m.params.payload);
      void answerMock({requestId,request},worker,reply=>call("Runtime.evaluate",{
        expression:"nhcFixtureReply("+JSON.stringify(requestId)+","+JSON.stringify(reply)+")"
      },worker)).catch(console.error);
    });
    await evalWorld(worker,`(()=>{
      const pending=new Map();let number=0;
      globalThis.nhcFixtureReply=(id,reply)=>{const callback=pending.get(id);pending.delete(id);callback(reply)};
      globalThis.fetch=async(url,init)=>{
        if(new URL(url).origin==="https://images.openai.com")return new Response(null,{status:404});
        const requestId=String(++number);
        const request={url:String(url),method:init.method,headers:init.headers,postData:typeof init.body==="string"?init.body:null};
        const reply=await new Promise(resolve=>{pending.set(requestId,resolve);nhcFixtureRequest(JSON.stringify({requestId,request}))});
        if(reply.networkError)throw TypeError("Simulated connection loss");
        return Response.json(reply.data,{status:reply.status});
      };return true;
    })()`);
    await evalWorld(worker,"(()=>{const real=DirectNotion.prototype.request;DirectNotion.prototype.request=function(...args){this.lastRequest=0;return real.apply(this,args)};return true})()");
    await paste();
    try {
      await until("resume missing remaining blocks", async () => patches.length === before+2 && await succeeded());
    } catch(error) {
      const snapshot=await evalWorld(worker,"(async()=>{const s=await readDirectData('stage');const jobs=await currentDirectJobs();const j=jobs[s?.key];return [!!s,j?.phase,j?.message,j?.checkpoint?.inserted,j?.checkpoint?.pending]})()");
      throw Error(error.message+" "+JSON.stringify({actual:patches.length-before,snapshot}));
    }
    console.log("PASS: Chrome stopped and restarted the MV3 worker; the paste resumed from block 81.");
    if (uploads.length !== beforeFiles + 51 || patches.slice(before).map((p)=>p.children.length).join() !== "80,24") {
      throw new Error("Resume duplicated uploads or blocks.");
    }
    await target.click();
    await target.copied();
    appendFailure = 503;
    appendFailureAfter = patches.length;
    await paste();
    await until("ambiguous append message missing", async () => (await evalWorld(notion,"document.querySelector('#nhc-web-status')?.textContent || ''",notionWorld)).includes("전송 결과를 확인"));
    const count = requests.filter((r)=>r.method==="PATCH").length;
    await paste();
    await until("ambiguous append repeated", async () => (await evalWorld(notion,"document.querySelector('#nhc-web-status')?.textContent || ''",notionWorld)).includes("전송 결과를 확인"));
    if (requests.filter((r)=>r.method==="PATCH").length !== count) throw new Error("An ambiguous append was repeated.");
    const packetKeys = "localData('readonly',s=>s.getAllKeys(IDBKeyRange.bound('packet:','packet:\\uffff')))";
    const existingPackets = await evalWorld(worker,packetKeys);
    await evalWorld(worker, "(()=>{const save=stageDirectAsset;stageDirectAsset=async (...args)=>{stageDirectAsset=save;throw new Error('IndexedDB test failure')};return true})()");
    await target.click();
    await until("Stage write failure not displayed", async () => (await evalWorld(target.session, "document.querySelector('#__notion_hybrid_copy_toast')?.textContent || ''",target.world)).includes("IndexedDB test failure"));
    if ((await evalWorld(worker,packetKeys)).some(key => !existingPackets.includes(key))) {
      throw new Error("Interrupted staging did not discard its temporary packet.");
    }
    await target.click();
    await target.copied();
    dropAppend = true;
    await paste();
    await until("dropped append message missing", async () => (await evalWorld(notion,"document.querySelector('#nhc-web-status')?.textContent || ''",notionWorld)).includes("전송 결과를 확인"));
    if (patches.length !== before+2) throw new Error("Dropped request caused duplicate changes.");
    console.log("PASS: confirmed 403 resumes without repeats; 503 and a dropped connection remain uncertain; failed staging discards the temporary packet.");
  }

  await preserveVisualQuality(async () => {
    const start = patches.length;
    const beforeUploads = uploads.length;
    rejectNextHtml = true;
    await paste();
    await until("Structured Notion paste did not finish after rejected HTML", async () => patches.length > start && await succeeded());
    const blockTypes = patches[start].children.map(block=>block.type).join();
    if (blockTypes !== "paragraph,image,paragraph,embed,paragraph,to_do,to_do,embed,table,image,paragraph,paragraph"
      || uploads.slice(beforeUploads).filter(asset=>asset.content_type==="image/png").length !== 2) {
      throw Error("HTML rejection must preserve a static chart substitute and native values and checklists: " + blockTypes);
    }
    console.log("PASS: Ctrl+V inserted native checkboxes and data tables after an HTML rejection with a last-resort chart PNG.");
  });

  await evalWorld(worker,"(()=>{const pass=fetch;globalThis.fetch=(url,init)=>new URL(url).origin==='https://images.openai.com'?Promise.resolve(new Response(null,{status:404})):pass(url,init);return true;})()");
  const remoteImages = [
    "https://th.bing.com/th?id=OIP.gW1jYbacP9Ih2r&pid=Api",
    "https://images.openai.com/static-rsc-4/example-thumbnail.png?purpose=thumbnail",
    "https://assets.example.com/external-three.jpg",
    "https://assets.example.com/external-four.webp"
  ];
  const externalFixture = mockChat('<h2>External media</h2><div style="width:420px;display:grid;grid-template-columns:1fr 1fr;gap:8px">'
    +remoteImages.map((url,i)=>'<div><div class="group/search-image" data-d-component="image" style="position:relative"><img width="195" height="118" alt="Quick Start" referrerpolicy="no-referrer" style="object-fit:cover" src="'+url+'"><div data-d-image-loading><button aria-label="Open image" style="position:absolute;inset:0"><svg width="16" height="16"><path d="M1 1h9v9"/></svg></button></div></div><p>Caption '+(i+1)+'</p></div>').join("")
    +'</div><p><a id="pdf-attachment" download="report.pdf">보고서 PDF</a></p>'
    +'<p><a href="https://assets.example.com/airfoil.csv" download="airfoil.csv">공개 CSV</a></p><p>END OF TEST</p>')
    +'<script>document.getElementById("pdf-attachment").href=URL.createObjectURL(new Blob(["%PDF-1.4\\nfixture"],{type:"application/pdf"}));</script>';
  const remoteTab = await page("https://chatgpt.com/c/external-media",externalFixture);
  const remoteWorld = await ownWorld(remoteTab,"Boolean(globalThis.nhcMediaSource)");
  const execute = expression => evalWorld(remoteTab,expression,remoteWorld);
  await call("Page.bringToFront",{},remoteTab);
  await execute("globalThis.captureCount=0;const send=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=(message,...args)=>{if(message.type==='CAPTURE_VISIBLE')captureCount++;return send(message,...args)};true");
  const remoteAction="document.querySelector('article > button')?.nextElementSibling?.shadowRoot?.querySelector('button')";
  await until("External material N missing",()=>execute("Boolean("+remoteAction+")"));
  await execute(remoteAction+".click();true");
  await until("External material copy didn't finish",async()=>{
    const [status,dialog]=await execute("[document.querySelector('#__notion_hybrid_copy_toast')?.textContent,document.querySelector('dialog')?.textContent]");
    if(dialog)throw Error(dialog);
    return status?.includes("복사 완료");
  });
  if(await execute("captureCount")!==0)throw Error("External files requested capture");
  const addedFrom=patches.length, filesFrom=uploads.length;
  await paste();
  await until("External attachments not inserted",async()=>patches.length>addedFrom && await succeeded());
  const inserted=patches.slice(addedFrom).flatMap(entry=>entry.children);
  const columns=inserted.filter(node=>node.type==="column_list").flatMap(node=>node.column_list.children);
  const files=inserted.filter(node=>node.type==="file");
  if(columns.length!==4 || columns.map(col=>col.column.children[0]?.image?.type).join()!=="file_upload,file_upload,file_upload,external"
    || files.length!==2 || files.some(file=>file.file.type!=="file_upload")
    || !uploads.slice(filesFrom).some(entry=>entry.filename==="report.pdf"&&entry.content_type==="application/pdf")
    || uploads.slice(filesFrom).filter(entry=>entry.mode==="external_url").length!==5)
    throw Error("Missing external images or files: "+JSON.stringify({columns,files,uploads:uploads.slice(filesFrom)}));
  console.log("PASS 0.5.2: four cross-origin search images preserved in two rows, three imports and one external image, plus an uploaded PDF and public CSV, without a tab-capture request.");
  const decoderPng="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMImPYcAAMHAc7HHWonAAAAAElFTkSuQmCC";
  await evalWorld(worker,"(()=>{const fetchBytes=fetch;globalThis.proxyRead=[];globalThis.fetch=async (url,init)=>{const req=new URL(url);if(req.origin!=='https://images.openai.com')return fetchBytes(url,init);globalThis.proxyRead.push([Boolean(req.searchParams.get('sig')),init.credentials,init.redirect,init.referrerPolicy]);const bytes=Uint8Array.from(atob("+JSON.stringify(decoderPng)+"),c=>c.charCodeAt(0));return new Response(new Blob([bytes,req.pathname.at(-1)]),{headers:{'Content-Type':'image/png'}});};return true;})()");
  const signedImages=remoteImages.map((_,i)=>"https://images.openai.com/static-rsc-4/live-image-"+i+"?sig=opaqueTestSignature&purpose=thumbnail");
  const signedFixture=remoteImages.reduce((html,url,i)=>html.replace(url,signedImages[i]),externalFixture);
  const proxyTab=await page("https://chatgpt.com/c/signed-search-images",signedFixture);
  const proxyWorld=await ownWorld(proxyTab,"Boolean(globalThis.nhcMediaSource)");
  const proxy=source=>evalWorld(proxyTab,source,proxyWorld);
  await call("Page.bringToFront",{},proxyTab);
  await proxy("globalThis.captureCount=0;const send=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=(message,...args)=>{if(message.type==='CAPTURE_VISIBLE')captureCount++;return send(message,...args)};true");
  await until("Signed gallery N is missing",()=>proxy("Boolean("+remoteAction+")"));
  await proxy(remoteAction+".click();true");
  await until("Proxy-backed signed gallery did not copy",async()=>{
    const [status,dialog]=await proxy("[document.querySelector('#__notion_hybrid_copy_toast')?.textContent,document.querySelector('dialog')?.textContent]");
    if(dialog)throw Error(dialog);
    return status?.includes("복사 완료");
  });
  const fetches=await evalWorld(worker,"globalThis.proxyRead");
  if(await proxy("captureCount")!==0 || fetches.length!==4 || !fetches.every(read=>read.join()==="true,omit,error,no-referrer"))
    throw Error("Proxy read or capture isolation failed");
  const proxyFrom=patches.length,requestsFrom=requests.length;
  const oldBlocks=new Set(knownBlocks.keys());
  await paste();
  await until("Signed images were not inserted",async()=>patches.length>proxyFrom && await succeeded());
  const received=[...knownBlocks].filter(([path,block])=>block.type==="column"&&!oldBlocks.has(path))
    .map(([,column])=>siblingBlocks.get(column.id));
  if(received.length!==4 || received.some((children,i)=>children[0]?.image?.type!=="file_upload"
    || !JSON.stringify(children.slice(1)).includes("Caption "+(i+1)))
    || requests.slice(requestsFrom).some(item=>String(item.body).includes("opaqueTestSignature")))
    throw Error("Signed image result: "+JSON.stringify({received,types:patches.slice(proxyFrom).flatMap(x=>x.children).map(x=>x.type),signedInPayload:requests.slice(requestsFrom).some(item=>String(item.body).includes("opaqueTestSignature"))}));
  console.log("PASS: four signed CDN images use direct browser reads and upload the bytes plus captions, with zero visible-tab captures.");
  const patchesBeforeDetached = patches.length;
  await evalWorld(notion, 'window.nhcOldPageRan = false; window.addEventListener("paste", () => { window.nhcOldPageRan = true; }, {once: true}); true');
  await evalWorld(notion, "globalThis.notionHybridRuntimeReady = () => false; true", notionWorld);
  await paste();
  const staleBlocked = !await evalWorld(notion, "window.nhcOldPageRan");
  if (staleBlocked || patches.length !== patchesBeforeDetached) throw new Error("A detached extension intercepted the page paste or created a write.");
  console.log("PASS: the current copy marker cannot be claimed by the legacy handler, and a detached handler leaves paste alone.");
  if (library) console.log("PASS: exact tooltip values were read from the real Plotly 4.x chart with no extension-specific model.");
  }
  }
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ id: 999999, method: "Browser.close" }));
    await pause(250);
    socket.close();
  }
  if (processHandle.exitCode === null) processHandle.kill();
  const path = await realpath(profile);
  if (/^nhc-cft-[a-z0-9]{6}$/i.test(relative(await realpath(tmpdir()), path))) {
    await rm(path, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {});
  }
}



