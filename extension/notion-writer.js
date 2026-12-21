const directBytes = (object) => new TextEncoder().encode(JSON.stringify(object)).length;
const DIRECT_BATCH = 80;
const DIRECT_BODY = 400000;

function normalizeDirectBlocks(blocks) {
  if (!Array.isArray(blocks)) throw new Error("블록 목록을 읽지 못했습니다.");
  return blocks.flatMap(item => {
    const kind = item.type;
    const value = item[kind];
    if (!value) return [item];
    const next = { ...value };
    if (value.children) next.children = normalizeDirectBlocks(value.children);
    if (!Array.isArray(value.rich_text)) return [{ ...item, [kind]: next }];
    const groups = [[]];
    let bytes = 0;
    for (const entry of value.rich_text) {
      const text = entry.text?.content;
      const fragments = typeof text === "string" && text.length > 1900
        ? text.match(/[\s\S]{1,950}/gu).map(content => ({ ...entry, text: { ...entry.text, content } })) : [entry];
      for (const fragment of fragments) {
        const size = directBytes(fragment) + 1;
        if (groups.at(-1).length >= 100 || bytes + size > 340000) { groups.push([]); bytes = 0; }
        groups.at(-1).push(fragment);
        bytes += size;
      }
    }
    return groups.map((rich_text, index) => {
      const part = { ...next, rich_text };
      if (index !== groups.length - 1) delete part.children;
      return { ...item, [kind]: part };
    });
  });
}

function projectDirectBlock(item) {
  const body = item[item.type];
  const nested = body?.children;
  if (item.type === "column_list") {
    if (!nested || nested.length < 2 || nested.length > 100) throw new Error("열 목록에 2~100개의 열이 필요합니다.");
    const columns = nested.map(column => {
      const first = column.column?.children?.[0];
      if (column.type !== "column" || !first || ["table","column_list","column"].includes(first.type))
        throw new Error("열의 첫 블록을 두 단계 이내에서 생성할 수 없습니다.");
      const seed = first.type ? { ...first, [first.type]: { ...first[first.type] } } : { ...first };
      if (seed.type) delete seed[seed.type].children;
      return { ...column, column: { ...column.column, children:[seed] } };
    });
    return { item:{ ...item, column_list:{ ...body, children:columns } }, columns:true };
  }
  if (!nested?.length) return { item };
  if (nested.length <= DIRECT_BATCH && nested.every(b => !b[b.type]?.children) && directBytes(item) < 300000) return { item };
  const reduced = { ...body };
  const offset = item.type === "table" ? 1 : 0;
  if (offset) reduced.children = nested.slice(0, 1);
  else delete reduced.children;
  return { item: { ...item, [item.type]: reduced }, offset };
}

function nextDirectBatch(rows, position) {
  const batch = [];
  let bytes = directBytes({children: [], position});
  let count = 0;
  for (const item of rows) {
    const plan = projectDirectBlock(item);
    const size = directBytes(plan.item) + (batch.length ? 1 : 0);
    const total = 1 + (plan.item[plan.item.type]?.children?.length || 0) * (plan.columns ? 2 : 1);
    if (batch.length >= DIRECT_BATCH || bytes + size > DIRECT_BODY || count + total > 1000) {
      if (!batch.length) throw new DirectNotionError(413, "단일 블록 또는 표 행의 요청 크기가 너무 큽니다.");
      break;
    }
    batch.push(plan);
    bytes += size;
    count += total;
  }
  return batch;
}

function directApproval(batch, checkpoint) {
  const { errors, uploaded } = checkpoint;
  if (!errors.length && !batch.warnings?.preparationFailed) return null;
  // media-source.js fileMetadata limits the entire filename, including its extension, to 145 code points.
  const meaningful = rich => rich?.some(r => r.type === "equation" || r.text?.content
    .replace(/\[(?:(?:이미지(?: \d+)?|시각화 \d+|첨부 .{1,145}?) 준비 실패|그림 \d+)\]/gu, "").trim());
  function hasContent(items) {
    return items.some(item => {
      if (Object.hasOwn(item, "nhc_asset")) return ["embed","image","file","table","toggle"].includes(uploaded[item.nhc_asset]?.type)
        || meaningful(uploaded[item.nhc_asset]?.paragraph?.rich_text?.filter(entry=>entry.text?.link));
      const body = item[item.type];
      return ["equation","image","divider"].includes(item.type) || meaningful(body.rich_text)
        || body.cells?.some(meaningful) || hasContent(body.children || []);
    });
  }
  if (!hasContent(batch.children)) throw new Error("추가할 수 있는 본문이나 파일이 없습니다.");
  if (batch.autoPartial || (checkpoint.approved || 0) >= errors.length) return null;
  return { phase:"approval", errors, message:"파일 " + errors.map(e=>e.assetIndex).join(", ") + "번 업로드 실패. 준비된 항목과 실패 위치 표시를 삽입할까요?" };
}


// Compare only writable properties. Notion augments rich text with plain_text,
// href and default annotations, and reports children in a separate endpoint.
function matchingBlock(expected, actual) {
  function matches(wanted, found) {
    if (Array.isArray(wanted)) return Array.isArray(found) && wanted.length === found.length
      && wanted.every((item, i) => matches(item, found[i]));
    if (wanted && typeof wanted === "object") return found && Object.entries(wanted).every(([key, value]) => matches(value, found[key]));
    return wanted === found;
  }
  if (!actual || expected.type !== actual.type) return false;
  const { children, ...body } = expected[expected.type];
  if (body.type === "file_upload") return false; // Readback changes upload IDs to expiring URLs.
  const remote = { ...actual[actual.type] };
  if (children?.length && !actual.has_children) return false;
  if (!children && actual.has_children && expected.type !== "column") return false;
  return matches(body, remote);
}

async function directChildren(notion, parent) {
  const blocks = [];
  let cursor;
  do {
    const suffix = cursor ? "&start_cursor=" + encodeURIComponent(cursor) : "";
    const result = await notion.request("GET", "/blocks/" + parent + "/children?page_size=100" + suffix);
    if (!Array.isArray(result.results) || result.has_more && (!result.next_cursor || cursor === result.next_cursor))
      throw new Error("Notion 형제 블록 목록을 확인하지 못했습니다.");
    blocks.push(...result.results);
    cursor = result.has_more ? result.next_cursor : null;
    if (blocks.length > 100000) throw new Error("복구 대조에 필요한 형제 블록이 너무 많습니다.");
  } while (cursor);
  return blocks;
}

async function directPayloadHash(body) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body)))),
    n => n.toString(16).padStart(2, "0")).join("");
}

async function reconcileDirectBatch(notion, journal, children) {
  const before = journal.siblingIds;
  const start = journal.anchor ? before.indexOf(journal.anchor) + 1 : journal.position.type === "start" ? 0 : before.length;
  if (journal.anchor && start === 0) return null;
  const responseIds = journal.responseIds || [];
  if (new Set(responseIds).size !== responseIds.length || responseIds.some(id => before.includes(id))) return null;
  async function complete(expected, actual) {
    if (!matchingBlock(expected, actual)) return false;
    const nested = expected[expected.type]?.children;
    if (!nested?.length) return true;
    const rows = await directChildren(notion, notionHybridMarker.normalize(actual.id));
    if (rows.length !== nested.length) return false;
    for (let i = 0; i < rows.length; i++) if (!await complete(nested[i], rows[i])) return false;
    return true;
  }
  const blocks = await directChildren(notion, journal.parent);
  const ids = blocks.map(block => notionHybridMarker.normalize(block.id));
  const count = ids.length - before.length;
  if (count < 1 || count > children.length || ids.some(id => !id) || new Set(ids).size !== ids.length
    || before.some((id, i) => id !== ids[i < start ? i : i + count])) return null;
  const inserted = blocks.slice(start, start + count);
  const insertedIds = ids.slice(start, start + count);
  let responseIndex = 0;
  for (const id of insertedIds) if (responseIds[responseIndex] === id) responseIndex++;
  if (responseIndex !== responseIds.length) return null;
  if (count < children.length) {
    if (!journal.responseComplete || responseIds.at(-1) !== insertedIds.at(-1)) return null;
    // Re-read before moving the anchor, in case more children were still becoming visible.
    const stable = await directChildren(notion, journal.parent);
    if (stable.length !== ids.length || stable.some((block, i) => notionHybridMarker.normalize(block.id) !== ids[i])) return null;
  }
  const returned = new Set(responseIds);
  for (let i = 0; i < inserted.length; i++) {
    const actual = inserted[i];
    const expected = children[i];
    if (returned.has(insertedIds[i]) && (expected.type === actual.type || actual.type === "unsupported")) continue;
    const created = Date.parse(actual.created_time);
    if (journal.actor && notionHybridMarker.normalize(actual.created_by?.id) !== journal.actor
      || !Number.isFinite(created) || created < journal.timestamp - 5000 || created > Date.now() + 5000
      || !await complete(expected, actual)) return null;
  }
  return { results: inserted };
}
