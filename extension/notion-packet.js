const DIRECT_PACKET_BYTES = 256 * 1024;
const DIRECT_FILE_BYTES = 20 * 1024 * 1024;
const DIRECT_PACKAGE_BYTES = 180 * 1024 * 1024;

async function scheduleDirectCleanup(expires) {
  const existing = await chrome.alarms.get(DIRECT_CLEANUP);
  if (!existing || existing.scheduledTime > expires) await chrome.alarms.create(DIRECT_CLEANUP, { when: expires });
}

const directAssetKey = (key, index) => "asset:" + key + ":" + index;

async function beginDirectStage(key) {
  if (!await hasDirectConnection()) throw new Error("확장 프로그램에서 Notion 연결을 먼저 설정하세요.");
  if ((await currentDirectJobs())[key]) throw new Error("이 복사는 이미 전송 요청되었습니다. 미리보기를 갱신하세요.");
  if ((await readDirectData("stage"))?.key === key) await chrome.storage.local.remove("nhcStageMarker");
  await cancelDirectStage(key);
  const expires = Date.now() + DIRECT_LIFETIME;
  await writeDirectData("packet:" + key, { expires, size: 0, count: 0 });
  await scheduleDirectCleanup(expires);
}

async function cancelDirectStage(key) {
  await localData("readwrite", (store) => {
    store.delete("draft:" + key);
    const prefix = directAssetKey(key, "");
    store.delete(IDBKeyRange.bound(prefix, prefix + "\uffff"));
    return store.delete("packet:" + key);
  });
}

async function stageDirectAsset(key, message) {
  const { index, visual, data, offset, mime } = message;
  if (!Number.isInteger(index) || index < 0 || index >= 2000) throw new Error("파일 순서를 확인할 수 없습니다.");
  const packet = await readDirectData("packet:" + key);
  if (!packet || packet.expires <= Date.now()) throw new Error("복사 패키지가 만료되었습니다.");
  const name = directAssetKey(key, index);
  const previous = await readDirectData(name);
  let addition;
  let value;
  if (visual) {
    if (previous) throw new Error("이미 준비한 시각화입니다.");
    addition = new TextEncoder().encode(JSON.stringify(visual)).length;
    if (addition > 5_300_000) throw new Error("시각화 한 개의 파일 크기를 넘었습니다.");
    value = { visual, size: addition };
  } else {
    const kind = typeof mime === "string" && mime.startsWith("image/") && mime.slice(6);
    const allowedFile = typeof mime === "string" && [".pdf",".csv",".txt",".md",".json",".zip",".docx",".pptx",".xlsx"]
      .some(extension=>globalThis.nhcMediaSource.fileMetadata("attachment"+extension)?.mime===mime);
    if ((!Object.hasOwn(DIRECT_ASSET_TYPES, kind) && !allowedFile) || typeof data !== "string" || data.length > Math.ceil(DIRECT_PACKET_BYTES / 3) * 4
      || offset !== (previous?.size || 0) || (previous && previous.blob?.type !== mime)) {
      throw new Error("이미지 조각의 형식 또는 순서를 확인할 수 없습니다.");
    }
    const decoded = atob(data);
    addition = decoded.length;
    if (!addition || addition > DIRECT_PACKET_BYTES || offset + addition > DIRECT_FILE_BYTES) {
      throw new Error("이미지 업로드 크기 한도를 넘었습니다.");
    }
    const bytes = Uint8Array.from(decoded, (char) => char.charCodeAt(0));
    value = { blob: new Blob(previous ? [previous.blob, bytes] : [bytes], { type: mime }), size: offset + addition };
  }
  if (packet.size + addition > DIRECT_PACKAGE_BYTES) {
    throw new Error("준비한 이미지와 시각화가 180 MiB를 넘었습니다. 답변을 나누어 복사하세요.");
  }
  await localData("readwrite", (store) => {
    store.put({ ...packet, size: packet.size + addition, count: packet.count + Number(!previous) }, "packet:" + key);
    return store.put(value, name);
  });
}

async function storedDirectAssets(key, batch) {
  const packet = await readDirectData("packet:" + key);
  const expected = batch.assets.filter((asset) => asset.stored).length;
  if (!expected && !packet) return batch;
  if (!packet || packet.expires <= Date.now() || packet.count !== expected) {
    throw new Error("복사 데이터의 파일 전송이 완료되지 않았습니다.");
  }
  for (const [index, asset] of batch.assets.entries()) {
    if (!asset.stored) continue;
    const result = await readDirectData(directAssetKey(key, index));
    if (!result || (asset.type === "image" && (!result.blob || result.size !== asset.size || result.blob.type !== "image/" + asset.kind))
      || (asset.type === "file" && (!result.blob || result.size !== asset.size || result.blob.type !== asset.mime))
      || (asset.type === "html" && !validDirectVisual(result.visual))) {
      throw new Error("복사 데이터의 파일 형식이나 길이가 다릅니다.");
    }
    asset.key = directAssetKey(key, index);
  }
  return batch;
}

