globalThis.notionHybridReadXlsx = async (archive) => {
  const data = new DataView(archive);
  const bytes = new Uint8Array(archive);
  const decoder = new TextDecoder();
  const fail = () => { throw new Error("지원하는 단일 표 XLSX 파일을 읽을 수 없습니다."); };
  let directory = bytes.length - 22;
  while (directory >= Math.max(0, bytes.length - 65557) && data.getUint32(directory, true) !== 0x06054b50) directory--;
  if (directory < 0 || bytes.length - directory < 22 || data.getUint32(directory, true) !== 0x06054b50
    || data.getUint16(directory + 4, true) || data.getUint16(directory + 6, true)) fail();
  let cursor = data.getUint32(directory + 16, true);
  const count = data.getUint16(directory + 10, true);
  if (count > 512 || cursor >= directory) fail();
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > directory || data.getUint32(cursor, true) !== 0x02014b50) fail();
    const nameSize = data.getUint16(cursor + 28, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameSize));
    files.set(name, {
      method: data.getUint16(cursor + 10, true), size: data.getUint32(cursor + 20, true),
      inflated: data.getUint32(cursor + 24, true), offset: data.getUint32(cursor + 42, true),
      flags: data.getUint16(cursor + 8, true)
    });
    cursor += 46 + nameSize + data.getUint16(cursor + 30, true) + data.getUint16(cursor + 32, true);
  }

  async function xml(name) {
    const entry = files.get(name);
    if (!entry || entry.inflated > 4_000_000 || entry.offset + 30 > directory || (entry.flags & 1)
      || ![0, 8].includes(entry.method) || data.getUint32(entry.offset, true) !== 0x04034b50) fail();
    const start = entry.offset + 30 + data.getUint16(entry.offset + 26, true) + data.getUint16(entry.offset + 28, true);
    if (start + entry.size > directory) fail();
    let payload = bytes.subarray(start, start + entry.size);
    if (entry.method === 8) {
      const reader = new Blob([payload]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks = [];
      let total = 0;
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        total += next.value.length;
        if (total > entry.inflated) { await reader.cancel(); fail(); }
        chunks.push(next.value);
      }
      payload = new Uint8Array(await new Blob(chunks).arrayBuffer());
    }
    if (payload.length !== entry.inflated) fail();
    const content = decoder.decode(payload);
    if (/<!DOCTYPE|<!ENTITY/i.test(content)) fail();
    const document = new DOMParser().parseFromString(content, "application/xml");
    if (document.querySelector("parsererror")) fail();
    return document;
  }

  const query = (node, name) => [...node.getElementsByTagNameNS("*", name)];
  const book = await xml("xl/workbook.xml");
  const sheets = query(book, "sheet");
  if (sheets.length !== 1) throw new Error("XLSX에는 확인할 시트 하나만 남겨 주세요.");
  const relationship = sheets[0].getAttribute("r:id");
  const relationships = await xml("xl/_rels/workbook.xml.rels");
  const sheet = query(relationships, "Relationship").find((item) => item.getAttribute("Id") === relationship);
  const target = sheet?.getAttribute("Target") || "";
  if (!/^(?:\/xl\/)?worksheets\/[a-z0-9_.-]+\.xml$/i.test(target)) fail();
  const sheetDoc = await xml(target.startsWith("/") ? target.slice(1) : "xl/" + target);
  const strings = files.has("xl/sharedStrings.xml")
    ? query(await xml("xl/sharedStrings.xml"), "si").map((entry) => query(entry, "t").map((text) => text.textContent).join("")) : [];
  const result = [];
  for (const row of query(sheetDoc, "row")) {
    const cells = [];
    for (const entry of query(row, "c")) {
      const address = /^([A-Z]{1,2})\d+$/.exec(entry.getAttribute("r"));
      if (!address || query(entry, "f").length || ["e", "b", "d"].includes(entry.getAttribute("t"))) fail();
      const column = [...address[1]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      if (column >= 32) fail();
      const raw = query(entry, "v")[0]?.textContent;
      const type = entry.getAttribute("t");
      cells[column] = type === "s" ? strings[Number(raw)] : type === "inlineStr"
        ? query(entry, "t").map((text) => text.textContent).join("") : raw ?? null;
    }
    if (cells.length) result.push(cells);
    if (result.length > 501) fail();
  }
  const width = result[0]?.length || 0;
  return result.map((row) => row.length <= width ? Array.from({ length: width }, (_, i) => row[i] ?? null) : row);
};

