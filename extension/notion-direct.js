const DIRECT_ORIGIN = "https://api.notion.com";
const DIRECT_VERSION = "2026-12-01";
const DIRECT_LIFETIME = 45 * 60 * 1000;
const DIRECT_CLEANUP = "nhc-expire-staged-copy";
const DIRECT_ASSET_TYPES = { png: "png", jpeg: "jpg", gif: "gif", webp: "webp", avif: "avif", bmp: "bmp" };
const DIRECT_BLOCK_TYPES = new Set([
  "paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item",
  "equation", "code", "quote", "divider", "table", "table_row", "image", "file", "to_do", "toggle", "callout", "column_list", "column"
]);

let directDatabase;
let directMutations = Promise.resolve();
let directRunning = null;

function localData(mode, operation) {
  directDatabase ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("notion-hybrid-copy", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("data");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Chrome에서 Notion 연결 저장소를 열 수 없습니다."));
  }).catch((error) => {
    directDatabase = undefined;
    throw error;
  });
  return directDatabase.then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction("data", mode);
    const request = operation(transaction.objectStore("data"));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onabort = () => reject(transaction.error || new Error("Chrome에서 Notion 설정을 저장할 수 없습니다."));
  }));
}

function readDirectData(name) {
  return localData("readonly", (store) => store.get(name));
}

function writeDirectData(name, value) {
  return localData("readwrite", (store) => value === undefined ? store.delete(name) : store.put(value, name));
}

function changeDirectData(action) {
  const result = directMutations.then(action);
  directMutations = result.catch(() => {});
  return result;
}

async function hasDirectConnection() {
  return Boolean(await readDirectData("credential"));
}

async function readPageProgress(page, ids) {
  const credential = await readDirectData("credential");
  if (!credential) return [];
  const clear = await crypto.subtle.decrypt({ name:"AES-GCM", iv:credential.iv },credential.key,credential.secret);
  const notion = new DirectNotion(new TextDecoder().decode(clear));
  const needed = new Set(ids);
  const groups = [];
  let previous = [];
  let cursor;
  for(let batch=0;batch<10 && needed.size;batch++){
    const query=new URLSearchParams({page_size:"100"});
    if(cursor)query.set("start_cursor",cursor);
    const response=await notion.request("GET","/blocks/"+page+"/children?"+query);
    for(const block of response.results || []){
      const id=notionHybridMarker.normalize(block.id);
      if(block.type==="to_do" && id && block.to_do && !block.archived && !block.in_trash){
        if(previous.length<200)previous.push({id,checked:block.to_do.checked === true});
        continue;
      }
      if(needed.delete(id) && block.type==="paragraph" && previous.length>=2 && previous.length<200){
        const label=(block.paragraph?.rich_text || []).map(part=>part.plain_text ?? part.text?.content ?? "").join("").trim();
        if(/^(?:진행률|progress)\s*:\s*\d{1,3}(?:\.\d{1,2})?\s*%$/i.test(label))groups.push({id,tasks:previous});
      }
      previous=[];
    }
    if(!response.has_more || !response.next_cursor || response.next_cursor===cursor)break;
    cursor=response.next_cursor;
  }
  return groups;
}

async function connectDirect(value) {
  // Bearer credentials use visible characters. Clipboard formatting can add
  // zero-width characters around or inside the value without showing them.
  const token = typeof value === "string"
    ? value.replace(/\p{Cf}/gu, "").trim().replace(/^Bearer[ \t]+/i, "") : "";
  if (!token) throw new Error("Notion에서 복사한 개인 액세스 토큰을 입력하세요.");
  if (!/^[\x21-\x7e]+$/.test(token)) {
    throw new Error("입력값에 토큰 외 문자가 있습니다. Notion의 토큰 복사 버튼으로 다시 복사하세요.");
  }
  const connected = await new DirectNotion(token).request("GET", "/users/me");
  const actor = notionHybridMarker.normalize(connected.id);
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const secret = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  await changeDirectData(() => localData("readwrite", (store) => {
    store.delete("stage");
    store.put({ key, iv, secret, actor }, "credential");
  }));
}

async function disconnectDirect() {
  await chrome.storage.local.remove("nhcStageMarker");
  await changeDirectData(() => localData("readwrite", (store) => {
    store.delete("credential");
    store.delete("stage");
  }));
}

class DirectNotionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class DirectNotion {
  constructor(token) {
    this.token = token;
    this.lastRequest = 0;
  }

  async request(method, path, body, attempt = 0) {
    const delay = 400 - (Date.now() - this.lastRequest);
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    this.lastRequest = Date.now();
    const headers = { Authorization: "Bearer " + this.token, "Notion-Version": DIRECT_VERSION };
    const multipart = body instanceof FormData;
    if (body !== undefined && !multipart) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(DIRECT_ORIGIN + "/v1" + path, {
        method, headers,
        body: body === undefined || multipart ? body : JSON.stringify(body),
        credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(24000)
      });
    } catch (cause) {
      const error = new DirectNotionError(0, "Notion에 접속하지 못했습니다. 인터넷 연결을 확인하세요.");
      error.transport = cause.name === "TimeoutError" ? "timeout" : "network";
      throw error;
    }
    if (attempt < 2 && (response.status === 429 || method === "GET" && response.status >= 500)) {
      const retry = response.headers.get("Retry-After");
      const seconds = retry && /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) : retry ? (Date.parse(retry) - Date.now()) / 1000 : 0;
      if (!retry || !Number.isFinite(seconds) || seconds <= 24) {
        await response.body?.cancel().catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, Math.max(500 * 2 ** attempt, Number.isFinite(seconds) ? seconds * 1000 : 0)));
        return this.request(method, path, body, attempt + 1);
      }
    }
    if (!response.ok) {
      const messages = {
        401: "Notion 토큰이 올바르지 않거나 만료되었습니다. 확장 프로그램 설정에서 토큰을 확인하세요.",
        403: "Notion API 권한과 이 페이지의 편집 권한을 확인하세요.",
        404: "Notion에서 이 페이지를 찾을 수 없습니다. 토큰의 워크스페이스와 페이지 접근 권한을 확인하세요.",
        429: "Notion 요청이 일시적으로 많습니다. 잠시 뒤 다시 붙여넣으세요."
      };
      const failure = new DirectNotionError(response.status, messages[response.status] || "Notion 요청에 실패했습니다 (" + response.status + ").");
      const detail = await response.json().catch(() => null);
      if (/^[a-z_]{1,64}$/.test(detail?.code || "")) failure.apiCode = detail.code;
      if (method === "PATCH" && response.status === 400) {
        const match = detail?.code === "validation_error" && typeof detail.message === "string"
          && /\bbody\.children\[(\d{1,2})\]\.embed(?:\.file_upload|\b)/.exec(detail.message);
        if (match) failure.rejectedEmbedIndex = Number(match[1]);
      }
      throw failure;
    }
    try {
      return await response.json();
    } catch {
      const error = new DirectNotionError(0, "Notion의 응답을 읽을 수 없습니다.");
      error.transport = "invalid_response";
      error.responseReceived = true;
      throw error;
    }
  }

  async upload(asset, index) {
    const html = asset.type === "html";
    const extension = html ? "html" : DIRECT_ASSET_TYPES[asset.kind];
    const mime = html ? "text/html" : asset.type === "file" ? asset.mime : "image/" + asset.kind;
    const filename = asset.type === "file" ? asset.filename : "visual-" + (index + 1) + "." + extension;
    const upload = await this.request("POST", "/file_uploads", {
      mode: "single_part", filename, content_type: mime
    });
    const id = notionHybridMarker.normalize(upload.id);
    if (!id) throw new Error("Notion이 시각화 파일의 업로드 번호를 반환하지 않았습니다.");
    const multipart = new FormData();
    multipart.append("file", asset.data instanceof Blob ? asset.data : new Blob([asset.data], { type: mime }), filename);
    const path = "/file_uploads/" + id;
    let sent;
    try {
      sent = await this.request("POST", path + "/send", multipart);
    } catch (error) {
      if (![0, 408, 409].includes(error.status) && error.status < 500) throw error;
      sent = await this.request("GET", path).catch(() => null);
      if (sent?.status !== "uploaded") throw error;
    }
    if (sent.status !== "uploaded") throw new Error("Notion이 시각화 파일 업로드 완료를 확인하지 않았습니다.");
    const type = html ? "embed" : asset.type;
    const file = { type: "file_upload", file_upload: { id } };

    return { object: "block", type, [type]: file };
  }
  async importMedia(asset, previous, keep) {
    const id = previous?.id;
    let upload = id ? previous : await this.request("POST","/file_uploads",{
      mode:"external_url",external_url:asset.url,filename:asset.filename
    });
    const uploadId = notionHybridMarker.normalize(upload.id);
    if (!uploadId) throw new DirectNotionError(422,"외부 파일 업로드 번호를 확인하지 못했습니다.");
    await keep({id:uploadId,status:upload.status});
    for (let i=0;upload.status==="pending" && i<5;i++) {
      await new Promise(resolve=>setTimeout(resolve,Math.min(2000,300*2**i)));
      upload = await this.request("GET","/file_uploads/"+uploadId);
    }
    if(upload.status!=="uploaded")throw new DirectNotionError(422,"Notion으로 외부 원본을 가져오지 못했습니다.");
    return {object:"block",type:asset.mediaType,[asset.mediaType]:{
      type:"file_upload",file_upload:{id:uploadId},...(asset.mediaType==="file"?{name:asset.filename}:{})
    }};
  }
}

function directImage(source, title) {
  const match = typeof source === "string" && /^data:image\/([a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(source);
  if (!match) throw new Error("지원하지 않는 이미지 형식입니다.");
  const kind = match[1] === "jpg" ? "jpeg" : match[1];
  if (!Object.hasOwn(DIRECT_ASSET_TYPES, kind) || match[2].length > Math.ceil(20 * 1024 * 1024 / 3) * 4) {
    throw new Error("이미지 형식 또는 파일 크기가 Notion의 업로드 기준을 넘습니다.");
  }
  const bytes = atob(match[2]);
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error("이미지의 파일 크기를 확인하세요.");
  return { type: "image", kind, title, data: Uint8Array.from(bytes, (byte) => byte.charCodeAt(0)) };
}

function validDirectVisual(visual) {
  return typeof visual?.markup === "string" && visual.markup.startsWith("<svg")
    && Number.isFinite(visual.width) && visual.width >= 1 && visual.width <= 4000
    && Number.isFinite(visual.height) && visual.height >= 1 && visual.height <= 5000
    && new TextEncoder().encode(JSON.stringify(visual)).length <= 5_300_000
    && JSON.stringify(visual.model || {}).length <= 230_000;
}

function prepareDirectCopy(bundle) {
  if (bundle?.format !== "nhc-native-v1" || !Array.isArray(bundle.assets) || bundle.assets.length > 2000) {
    throw new Error("복사 데이터 형식이 올바르지 않거나 시각화가 너무 많습니다.");
  }

  const assets = bundle.assets.map((asset) => {
    const title = Array.from(String(asset?.title || "")).slice(0, 160).join("");
    if (asset?.type === "stored-image" && typeof asset.mime === "string" && asset.mime.startsWith("image/")
      && Object.hasOwn(DIRECT_ASSET_TYPES, asset.mime.slice(6)) && Number.isInteger(asset.size) && asset.size > 0 && asset.size <= DIRECT_FILE_BYTES) {
      return { type: "image", kind: asset.mime.slice(6), stored: true, size: asset.size };
    }
    if (asset?.type === "stored-file") {
      const name = globalThis.nhcMediaSource.fileMetadata(asset.filename);
      if (!name || asset.mime !== name.mime || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > DIRECT_FILE_BYTES)
        throw new Error("첨부 파일의 형식이나 크기를 확인할 수 없습니다.");
      return {type:"file",...name, size:asset.size, stored:true};
    }
    if (asset?.type === "remote-media") {
      const media = asset.mediaType === "image" ? globalThis.nhcMediaSource.publicImage(asset.url)
        : asset.mediaType === "file" ? globalThis.nhcMediaSource.publicFile(asset.url,asset.filename) : null;
      if (!media) throw new Error("공개 첨부 주소를 확인하지 못했습니다.");
      return {type:"remote",...media};
    }
    if (asset?.type === "stored-visual") return { type: "html", title, stored: true };
    if (asset?.type === "image") {
      const image = directImage(asset.source, title);
      return image;
    }
    const visual = asset?.visual;
    if (asset?.type !== "visual" || !validDirectVisual(visual)) throw new Error("원본 UI 파일의 형식을 확인할 수 없습니다.");
    return { type: "html", title, visual };
  });
  let count = 0;
  function checkBlocks(blocks, depth) {
    if (!Array.isArray(blocks) || !blocks.length || depth > 64) {
      throw new Error("본문 목록이 비어 있거나 중첩이 64단계를 넘습니다.");
    }
    for (const item of blocks) {
      ++count;
      if (!item || typeof item !== "object") throw new Error("잘못된 Notion 블록입니다.");
      if (Object.hasOwn(item, "nhc_asset")) {
        if (!Number.isInteger(item.nhc_asset) || !assets[item.nhc_asset]) throw new Error("본문에 연결된 이미지가 없습니다.");
        continue;
      }
      const value = item[item.type];
      if (item.object !== "block" || !DIRECT_BLOCK_TYPES.has(item.type) || !value || typeof value !== "object") {
        throw new Error("지원하지 않는 Notion 블록입니다.");
      }
      const entries = item.type === "table_row" ? value.cells : [value.rich_text ?? []];
      if (!Array.isArray(entries) || entries.some((entry) => !Array.isArray(entry) || entry.length > 100)) {
        throw new Error("한 블록에 서식이 너무 많습니다.");
      }
      if (item.type === "equation" && (!value.expression || value.expression.length > 1000)
        || entries.some(rich => rich.some(r => r.type === "equation" && (!r.equation?.expression || r.equation.expression.length > 1000)
          || r.type === "text" && r.text?.content?.length > 2000))) throw new Error("수식 또는 텍스트 한 항목의 길이 제한을 초과했습니다.");
      if (item.type === "table" && (!value.children?.length || value.children.some(row => row.type !== "table_row" || row.table_row?.cells?.length !== value.table_width)))
        throw new Error("표의 열 수와 행 구조가 일치하지 않습니다.");
      if (Object.hasOwn(value, "children")) checkBlocks(value.children, depth + 1);
    }
  }

  const children = normalizeDirectBlocks(bundle.children);
  checkBlocks(children, 1);
  if (count > 100000) {
    throw new Error("이 확장 프로그램은 한 답변에서 최대 100,000개 블록을 처리합니다.");
  }
  const warnings = Object.fromEntries(["snapshot", "limitedInteraction", "missingFont", "preparationFailed"].map((name) => {
    const number = bundle.warnings?.[name];
    return [name, Number.isInteger(number) && number >= 0 && number <= 5000 ? number : 0];
  }));
  const preparation = Array.isArray(bundle.diagnostics) ? bundle.diagnostics.slice(0,2000).map(entry =>
    Object.fromEntries(Object.entries(entry).filter(([key,value])=>["contentId","status","stage","errorCode","source","runtime","assetIndex"].includes(key)
      && (Number.isSafeInteger(value) || typeof value==="string" && /^[\w-]{1,60}$/.test(value))))) : [];
  return { children, assets, warnings, preparation, packageVersion:bundle.packageVersion === "0.5.8" ? bundle.packageVersion : undefined, autoPartial: bundle.autoPartial === true };
}

function fillDirectAssets(children, uploaded) {
  return children.map((item) => {
    if (Object.hasOwn(item, "nhc_asset")) return uploaded[item.nhc_asset];
    const block = item[item.type];
    return block.children ? { ...item, [item.type]: { ...block, children: fillDirectAssets(block.children, uploaded) } } : item;
  });
}

async function directPosition(notion, page, anchors) {
  const writable = new Set(["paragraph", "callout", "quote", "bulleted_list_item", "numbered_list_item", "to_do", "toggle", "column"]);
  for (const anchor of anchors) {
    if (anchor === page) continue;
    let current = anchor;
    const ancestry = [];
    for (let depth = 0; depth < 8; depth++) {
      let found;
      try {
        found = await notion.request("GET", "/blocks/" + current);
      } catch (error) {
        if (error.status === 404) break;
        throw error;
      }
      const object = found.parent;
      if (!object || found.in_trash || found.archived) break;
      const parentId = notionHybridMarker.normalize(object[object.type]);
      ancestry.push({ id: current, found });
      if (parentId === page && ["block_id", "page_id"].includes(object.type)) {
        // Once membership is verified, select the nearest legal parent. A table
        // row accepts only cells, so in that case insert next to the entire table.
        for (let i = 1; i < ancestry.length; i++) {
          const parent = ancestry[i];
          const kind = parent.found.type;
          if (writable.has(kind) || /^heading_[123]$/.test(kind) && parent.found[kind]?.is_toggleable) {
            return { parent: parent.id, position: { type: "after_block", after_block: { id: ancestry[i - 1].id } } };
          }
        }
        return { parent: page, position: { type: "after_block", after_block: { id: current } } };
      }
      if (object.type !== "block_id" || !parentId || found.type === "child_page") break;
      current = parentId;
    }
  }
  const result = await notion.request("GET", "/blocks/" + page + "/children?page_size=1");
  if (Array.isArray(result.results) && !result.results.length) return { parent: page, position: { type: "start" } };
  throw new Error("붙여넣을 위치를 확인하지 못했습니다. Notion 본문 블록에 커서를 놓고 다시 시도하세요.");
}

function directPlaceholder(index) {
  return { object: "block", type: "paragraph", paragraph: {
    rich_text: [{ type: "text", text: { content: "[시각 자료 " + (index + 1) + " 업로드 실패]" } }]
  } };
}

async function directAssetData(asset) {
  const data = asset.key ? await readDirectData(asset.key) : null;
  if (asset.stored && !data) throw new Error("저장된 시각 자료가 만료되었습니다.");
  return data ? { ...asset, visual: data.visual, data: data.blob } : asset;
}

function rejectedWrite(error) {
  return error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 409;
}

async function writeDirectCopy(credential, page, anchors, batch, dark, checkpoint, save, packageId) {
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: credential.iv }, credential.key, credential.secret);
  const notion = new DirectNotion(new TextDecoder().decode(clear));
  if (!checkpoint.parent) {
    const pageObject = await notion.request("GET", "/pages/" + page);
    if (pageObject.in_trash || pageObject.archived) throw new Error("휴지통에 있는 페이지에는 붙여넣을 수 없습니다.");
    Object.assign(checkpoint, await directPosition(notion, page, anchors));
    await save();
  }
  const { uploaded, errors } = checkpoint;
  async function fallback(asset, index, error) {
    if (asset.visual.hasNativeData || asset.visual.card) {
      markFailure(index, error, "embed");
      return uploaded[index];
    }
    const transparent = typeof dark === "boolean" && dark === Boolean(asset.visual.theme?.dark);
    const result = await renderInBackground({ ...asset.visual, transparent });
    if (!result?.ok) throw new DirectNotionError(422, "대체 이미지를 만들 수 없습니다.");
    const block = await notion.upload(directImage(result.capture.dataUrl, asset.title), index);
    checkpoint.rasterized++;
    return block;
  }
  function markFailure(index, error, stage) {
    const status = Number(error.status);
    errors.push({ assetIndex: index + 1, stage, status, apiCode:error.apiCode, errorCode: status ? "notion_http_" + status : "file_upload_failed" });
    uploaded[index] = directPlaceholder(index);
  }
  for (let index = 0; index < batch.assets.length; index++) {
    if (uploaded[index] && uploaded[index].type !== "nhc_native_pending") continue;
    try {
      const asset = await directAssetData(batch.assets[index]);
      try {
        const ready = asset.visual ? {
          ...asset, data: new TextEncoder().encode(await globalThis.notionHybridBuildHtml(asset.visual, dark, { compactCharts: true }))
        } : asset;
        if (asset.type === "remote") {
          checkpoint.imports ??= {};
          try {
            uploaded[index] = await notion.importMedia(asset, checkpoint.imports[index], async info=>{
              checkpoint.imports[index]=info;
              await save();
            });
            checkpoint.imports[index].status="uploaded";
          } catch (error) {
            if ([0,401,403,429].includes(error.status) || error.status === undefined) throw error;
            checkpoint.imports[index] = {...checkpoint.imports[index],status:"external_link",apiStatus:error.status};
            uploaded[index] = {object:"block",type:asset.mediaType,[asset.mediaType]:{
              type:"external",external:{url:asset.url},...(asset.mediaType==="file"?{name:asset.filename}:{})
            }};
          }
        } else uploaded[index] = await notion.upload(ready, index);
      } catch (error) {
        if (!asset.visual || ![400, 413, 415, 422].includes(error.status)) throw error;
        uploaded[index] = await fallback(asset, index, error);
      }
    } catch (error) {
      if ([401, 403, 429].includes(error.status) || (batch.assets[index].type === "remote" && error.status === 0)) throw error;
      markFailure(index, error, "file_upload");
    }
    await save();
  }
  const initialApproval=directApproval(batch,checkpoint);
  if(initialApproval)return initialApproval;
  const tasks = checkpoint.tasks ??= [{ parent: checkpoint.parent, position: checkpoint.position, path: [], offset: checkpoint.inserted }];
  while (tasks.length) {
    const approval = directApproval(batch, checkpoint);
    if (approval) return approval;
    const task = tasks[0];
    const rows = task.path.reduce((items, i) => items[i][items[i].type].children, batch.children);
    if (task.offset >= rows.length) { tasks.shift(); continue; }
    const plans = nextDirectBatch(fillDirectAssets(rows.slice(task.offset, task.offset + DIRECT_BATCH), uploaded), task.position);
    const source = rows.slice(task.offset, task.offset + plans.length);
    const path = "/blocks/" + task.parent + "/children";
    const append = async (children) => {

      const body = { children, position: task.position };
      const hash = await directPayloadHash(body);
      const reconcile = async (journal) => {
        if (!journal || journal.hash !== hash || journal.parent !== task.parent) throw new Error("이전 전송 대상을 안전하게 확인하지 못했습니다.");
        if (journal.result) return journal.result;
        const found = await reconcileDirectBatch(notion, journal, children);
        checkpoint.lastBatch.reconciliation = found ? "confirmed" : "ambiguous";
        if (!found) { await save(); throw new Error("중복 가능성이 있어 다시 전송하지 않았습니다."); }
        checkpoint.lastBatch.confirmedBlocks = found.results.length;
        journal.result = { results: found.results.map(({id,last_edited_time,type,parent}) => ({id,last_edited_time,type,parent})) };
        journal.state = "reconciled";
        await save();
        return journal.result;
      };
      if (checkpoint.pending) return reconcile(checkpoint.journal);
      const siblings = await directChildren(notion, task.parent);
      const siblingIds = siblings.map(block => notionHybridMarker.normalize(block.id));
      const anchor = task.position.after_block?.id || null;
      if (siblingIds.some(id => !id) || anchor && !siblingIds.includes(anchor)) throw new Error("붙여넣을 위치의 형제 블록이 변경되었습니다.");
      checkpoint.lastBatch = { batchId: (checkpoint.lastBatch?.batchId || 0) + 1, bytes: directBytes(body), blocks:children.length };
      checkpoint.journal = { packageId, batchId:checkpoint.lastBatch.batchId, page, parent:task.parent, anchor,
        position:task.position, hash, expected:children.length, siblingIds, actor:credential.actor, timestamp:Date.now(), state:"prepared" };
      checkpoint.receipts ??= [];
      checkpoint.pending = true;
      checkpoint.lastBatch.journalSaved = true;
      try { await save(); }
      catch (error) { checkpoint.pending = false; throw error; }
      let response;
      try {
        response = await notion.request("PATCH", path, body);
      } catch (error) {
        Object.assign(checkpoint.lastBatch, {status:Number(error.status) || 0, apiCode:error.apiCode,
          transport:error.transport, responseReceived:Boolean(error.status || error.responseReceived), responseParsed:false});
        if (rejectedWrite(error)) {
          checkpoint.pending = false;
          checkpoint.journal.state = "rejected";
          await save();
          throw error;
        }
        return reconcile(checkpoint.journal);
      }
      Object.assign(checkpoint.lastBatch, { responseReceived:true, responseParsed:true });
      const results = Array.isArray(response?.results) ? response.results : [];
      const responseIds = results.map(block => notionHybridMarker.normalize(block?.id)).filter(Boolean);
      checkpoint.journal.responseIds = responseIds;
      checkpoint.journal.responseComplete = response?.has_more !== true && !response?.next_cursor && responseIds.length === results.length;
      checkpoint.lastBatch.responseBlocks = results.length;
      if (!checkpoint.journal.responseComplete || results.length !== children.length || new Set(responseIds).size !== children.length
        || responseIds.some(id => siblingIds.includes(id))) {
        await save();
        return reconcile(checkpoint.journal);
      }
      checkpoint.lastBatch.confirmedBlocks = results.length;
      checkpoint.journal.result = { results: results.map(({id,last_edited_time,type,parent}) => ({id,last_edited_time,type,parent})) };
      checkpoint.journal.state = "responded";
      await save();
      return response;
    };
    let reply;
    while (!reply) {
      try {
        reply = await append(plans.map(plan => plan.item));
      } catch (error) {
        const index = source[error.rejectedEmbedIndex]?.nhc_asset;
        if (error.rejectedEmbedIndex === undefined || uploaded[index]?.type !== "embed") throw error;
        try { uploaded[index] = await fallback(await directAssetData(batch.assets[index]), index, error); }
        catch (failure) {
          if ([401, 403, 429].includes(failure.status)) throw failure;
          markFailure(index, failure, "rasterization");
        }
        plans[error.rejectedEmbedIndex].item = uploaded[index];
        await save();
        const approval = directApproval(batch, checkpoint);
        if (approval) return approval;
      }
    }
    const results = reply.results;
    const last = notionHybridMarker.normalize(results?.at(-1)?.id);
    if (!Array.isArray(results) || results.length > plans.length || !last) throw new DirectNotionError(0, "Notion 전송 결과를 확인할 수 없습니다.");
    const nextTasks = [];
    for (const [i, plan] of plans.slice(0, results.length).entries()) {
      if (plan.columns) {
        const listId = notionHybridMarker.normalize(results[i].id);
        const reply = await notion.request("GET", "/blocks/" + listId + "/children?page_size=100");
        if (reply.results?.length !== plan.item.column_list.children.length || reply.has_more) throw new Error("생성된 열의 수가 다릅니다.");
        for (const [j,col] of reply.results.entries()) {
          const columnId = notionHybridMarker.normalize(col.id);
          if (col.type !== "column" || !columnId) throw new Error("열 ID를 확인할 수 없습니다.");
          const columnPath = [...task.path,task.offset+i,j];
          const first = source[i].column_list.children[j].column.children[0];
          if (first[first.type]?.children?.length) {
            const seeds = await notion.request("GET","/blocks/" + columnId + "/children?page_size=1");
            const seedId = notionHybridMarker.normalize(seeds.results?.[0]?.id);
            if (!seedId) throw new Error("열의 첫 블록을 확인할 수 없습니다.");
            nextTasks.push({parent:seedId, path:[...columnPath,0], offset:0, position:{type:"end"}});
          }
          nextTasks.push({parent:columnId,path:columnPath,offset:1,position:{type:"end"}});
        }
        continue;
      }
      if (plan.offset === undefined) continue;
      const parent = notionHybridMarker.normalize(results[i].id);
      if (!parent) throw new Error("생성된 부모 블록 ID를 확인하지 못했습니다.");
      nextTasks.push({ parent, path:[...task.path, task.offset + i], offset:plan.offset, position:{type:"end"} });
    }
    tasks.push(...nextTasks);
    checkpoint.receipts.push({ status:200, ...checkpoint.lastBatch, transmissionConfirmed:true, lastId:last, depth:task.path.length });
    task.offset += results.length;
    task.position = { type: "after_block", after_block: { id: last } };
    if (!task.path.length) { checkpoint.inserted = task.offset; checkpoint.position = task.position; }
    checkpoint.pending = false;
    delete checkpoint.journal;
    await save();
    try {
      const localAssets = Object.create(null);
      const insertedSource = source.slice(0, results.length);
      for (const { nhc_asset: index } of insertedSource) {
        if (uploaded[index]?.type === "embed") localAssets[index] = await directAssetData(batch.assets[index]);
      }
      await rememberCharts(page, { children: insertedSource, assets: localAssets }, uploaded, results, dark);
    } catch {
      checkpoint.chartWarning = true;
    }
  }
  const warnings = batch.warnings || {};
  const notes = [];
  if (checkpoint.chartWarning) notes.push("데이터 편집 목록 저장 실패");
  const snapshots = (warnings.snapshot || 0) + checkpoint.rasterized;
  if (snapshots) notes.push("이미지로 대체된 시각화 " + snapshots + "개");
  if (warnings.limitedInteraction) notes.push("일부 조작 미지원 " + warnings.limitedInteraction + "개");
  if (warnings.missingFont) notes.push("원본 글꼴 미포함 " + warnings.missingFont + "개");
  if (warnings.preparationFailed) notes.push("준비 실패 " + warnings.preparationFailed + "개");
  if (errors.length) notes.push("전송 실패 " + errors.length + "개");
  const imports = Object.values(checkpoint.imports || {});
  const external = imports.filter(entry=>entry.status==="external_link").length;
  if (external) notes.push("외부 주소로 연결 " + external + "개");
  const summary = notes.length ? " " + notes.join(" · ") + "." : "";
  const assets = uploaded.map((block,index)=>({assetIndex:index+1,blockType:block.type,
    route:checkpoint.nativeTables?.[index] ? (checkpoint.nativeTables[index].fallback ? "native_fallback" : "native_database")
      : checkpoint.imports?.[index]?.status || (batch.assets[index].type==="html" && block.type==="image" ? "static_image" : block.type === "paragraph" ? "placeholder" : "uploaded")}));
  return { phase: "done", partial: Boolean(warnings.preparationFailed || errors.length), errors, batches:checkpoint.receipts, preparation:batch.preparation, assets,
    message: "Notion에 블록 " + checkpoint.inserted + "개를 추가했습니다." + summary };
}

function directUncertain() {
  return { phase: "uncertain", message: "Notion 전송 결과를 확인할 수 없습니다. 다시 복사하기 전에 페이지를 확인하세요." };
}

async function currentDirectJobs() {
  const jobs = await readDirectData("jobs") || {};
  return Object.fromEntries(Object.entries(jobs).filter(([, job]) => job.expires > Date.now()));
}

async function stageDirectCopy(key, bundle, draft = false) {
  await changeDirectData(async () => {
    if (!await hasDirectConnection()) throw new Error("확장 프로그램에서 Notion 연결을 먼저 설정하세요.");
    const jobs = await currentDirectJobs();
    if (jobs[key]) throw new Error("이 복사는 이미 전송 요청되었습니다.");
    const expires = Date.now() + DIRECT_LIFETIME;
    await scheduleDirectCleanup(expires);
    const batch = bundle ? prepareDirectCopy(bundle) : await readDirectData("draft:" + key);
    if (!batch) throw new Error("미리보기 패키지가 만료되었습니다. 갱신하세요.");
    await storedDirectAssets(key, batch);
    if (draft) { await writeDirectData("draft:" + key, batch); return; }
    await writeDirectData("stage", { key, batch, expires });
    await writeDirectData("draft:" + key, undefined);
    await chrome.storage.local.set({ nhcStageMarker: { key, expires } });
  });
}

function runDirectPaste(key, credential, stage, job) {
  directRunning = key;
  void finishDirectPaste(key, credential, stage.batch, job).catch(() => {});
}

async function startDirectPaste(key, page, anchors, dark, approve) {
  return changeDirectData(async () => {
    const jobs = await currentDirectJobs();
    const previous = jobs[key];
    if (previous && previous.page !== page) throw new Error("이 복사는 다른 페이지에서 처리되었습니다. ChatGPT에서 N을 다시 누르세요.");
    if (previous?.phase === "done" || key === directRunning) {
      return { ok: true, phase: previous?.phase || "running", duplicate: true };
    }
    if (previous?.phase === "approval") {
      if (approve !== previous.errors.length) return { ok:true, phase:"approval" };
      previous.checkpoint.approved = approve;
    }
    if (directRunning) throw new Error("다른 붙여넣기가 진행 중입니다. 완료 후 다시 붙여넣으세요.");
    const stage = await readDirectData("stage");
    if (stage?.key !== key || stage.expires <= Date.now()) throw new Error("복사 데이터가 만료되었습니다. ChatGPT에서 N을 다시 누르세요.");
    const credential = await readDirectData("credential");
    if (!credential) throw new Error("확장 프로그램에서 Notion 연결을 먼저 설정하세요.");
    const job = {
      ...(previous || { page, anchors, dark, checkpoint: { inserted: 0, uploaded: [], errors: [], rasterized: 0, pending: false } }),
      phase: "running", expires: Date.now() + DIRECT_LIFETIME
    };
    jobs[key] = job;
    await writeDirectData("jobs", jobs);
    runDirectPaste(key, credential, stage, job);
    return { ok: true, phase: "running" };
  });
}

async function finishDirectPaste(key, credential, batch, job) {
  const save = () => changeDirectData(async () => {
    const jobs = await currentDirectJobs();
    jobs[key] = job;
    await writeDirectData("jobs", jobs);
  });
  try {
    let result;
    try {
      result = await writeDirectCopy(credential, job.page, job.anchors, batch, job.dark, job.checkpoint, save, key);
    } catch (error) {
      const inserted = job.checkpoint.inserted;
      result = job.checkpoint.pending || Object.values(job.checkpoint.nativeTables||{}).some(result=>result.pending) ? directUncertain() : { phase: "failed", message:
        (inserted ? inserted + "개 삽입 후 중단되었습니다. 같은 위치에서 Ctrl+V를 누르면 이어서 전송합니다. " : "")
          + (error.message || "Notion에 붙여넣지 못했습니다.") };
    }
    await changeDirectData(async () => {
      const jobs = await currentDirectJobs();
      jobs[key] = { ...(["failed","approval","uncertain"].includes(result.phase) ? job : { page: job.page }), ...result, batches:job.checkpoint.receipts || [], lastBatch:job.checkpoint.lastBatch, expires: Date.now() + DIRECT_LIFETIME };
      await writeDirectData("jobs", jobs);
      if (!["failed","approval","uncertain"].includes(result.phase)) {
        if ((await readDirectData("stage"))?.key === key) await writeDirectData("stage", undefined);
        await cancelDirectStage(key);
      }
    });
  } finally {
    directRunning = null;
  }
}

async function directPasteStatus(key) {
  const job = (await currentDirectJobs())[key];
  if (job?.phase === "running" && key !== directRunning) {
    if (!job.checkpoint) return { ok: true, ...directUncertain() };
    return startDirectPaste(key, job.page, job.anchors, job.dark);
  }
  const status = { ok: true, phase: job?.phase || "unknown", message: job?.message, errors: job?.errors, partial: job?.partial, batches:job?.batches, lastBatch:job?.lastBatch, preparation:job?.preparation, assets:job?.assets };
  if (job?.phase === "running") {
    const stage = await readDirectData("stage");
    const { uploaded, inserted } = job.checkpoint;
    if (stage?.key === key) status.progress = { uploaded: uploaded.length, assets: stage.batch.assets.length, inserted, blocks: stage.batch.children.length };
  }
  return status;
}

async function expireDirectCopy() {
  const { nhcStageMarker: marker } = await chrome.storage.local.get("nhcStageMarker");
  if (marker?.expires <= Date.now()) await chrome.storage.local.remove("nhcStageMarker");
  const stage = await readDirectData("stage");
  if (stage?.expires <= Date.now()) await writeDirectData("stage", undefined);
  if (stage?.expires > Date.now()) await chrome.alarms.create(DIRECT_CLEANUP, { when: stage.expires });
  const keys = await localData("readonly", (store) => store.getAllKeys(IDBKeyRange.bound("packet:", "packet:\uffff")));
  for (const name of keys) {
    if ((await readDirectData(name))?.expires <= Date.now()) await cancelDirectStage(name.slice(7));
  }
  const remaining = await Promise.all(keys.map((name) => readDirectData(name)));
  const next = remaining.reduce((min, packet) => packet?.expires > Date.now() ? Math.min(min, packet.expires) : min, Infinity);
  if (Number.isFinite(next)) await chrome.alarms.create(DIRECT_CLEANUP, { when: next });
  await writeDirectData("jobs", await currentDirectJobs());
}

chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === DIRECT_CLEANUP) void changeDirectData(expireDirectCopy).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => { void changeDirectData(expireDirectCopy).catch(() => {}); });
