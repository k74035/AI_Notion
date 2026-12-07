import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";

const world = vm.createContext({ TextEncoder, TextDecoder });
for (const filename of ["chart-data.js", "plotly-labels.js", "chart-runtime.js", "xlsx-reader.js", "paste-marker.js"]) {
  vm.runInContext(await readFile(resolve(import.meta.dirname, "../extension", filename), "utf8"), world);
}
const adapters = world.notionHybridDataSources;
const bind = world.notionHybridPlotly;
const validate = world.notionHybridValidateChartRows;
const compare = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

test("CSV preserves quoted category, CRLF, negative scientific values, and blank cells", () => {
  const output = adapters.csv('Group,Value\r\n"A, regular",-1.234e2\r\n"B ""test""",\r\n');
  compare(output.rows, [["A, regular", -123.4], ['B "test"', null]]);
  assert.equal(output.source.accuracy, "partial");
});
test("reject shifted rows and duplicate headings instead of guessing missing cells", () => {
  assert.equal(adapters.csv("x,y\n1,2\n3"), null);
  assert.equal(adapters.csv("x,x\n3,4"), null);
  assert.throws(() => adapters.csv('x,y\n"x,1'), /CSV/);
});
test("JSON matches fields by header and rejects mismatched data", () => {
  compare(adapters.json('[{"x":"A","y":3},{"y":-4,"x":"B"}]').rows, [["A", 3], ["B", -4]]);
  assert.equal(adapters.json('[{"x":"A","y":3},{"x":"B","count":4}]'), null);
});
test("linked dataset requires every row, category and value to match", () => {
  const source = adapters.csv("Category,Value\nA,17.125\nB,2");
  assert.ok(adapters.agrees(source, [["A", 17.125], ["B", 2]]));
  assert.equal(adapters.agrees(source, [["A", 17.12], ["B", 2]]), false);
  assert.equal(adapters.agrees(source, [["B", 2], ["A", 17.125]]), false);
});
test("linear and log projection validate geometry independently of actual data", () => {
  compare(bind.scale([-1, 0, 2], [110, 100, 80], "", 160), { step: -10, origin: 100, log: false, bottom: 0, top: 160 });
  compare(bind.scale([1, 10, 100], [40, 30, 20], "log", 100), { step: -10, origin: 40, log: true, bottom: 0, top: 100 });
  assert.equal(bind.scale([1, 10, 100], [40, 34, 20], "log", 100), null);
});
test("chart editor rejects unsupported category, non-finite numbers and out-of-frame values", () => {
  const chart = { type:"bar", rows:[["A",3],["B",5]], edits:[false,true],
    geometry:{ y:{ origin:60,step:-5,log:false,bottom:0,top:100 } } };
  assert.equal(validate(chart, [["A",8],["B",3]])[0][1], 20);
  assert.throws(() => validate(chart, [["C",8],["B",3]]), /열/);
  assert.throws(() => validate(chart, [["A",Infinity],["B",3]]), /숫자/);
  assert.throws(() => validate(chart, [["A",80],["B",3]]), /범위/);
});
test("pie values must remain positive, with the original row order", () => {
  const chart = {type:"pie", rows:[["Alpha",7],["Beta",3]], edits:[false,true], geometry:{}};
  validate(chart, [["Alpha",1],["Beta",2]]);
  assert.throws(() => validate(chart, [["Alpha",0],["Beta",2]]), /0보다/);
  assert.throws(() => validate(chart, [["Beta",2],["Alpha",1]]), /열/);
});
test("reject unsafe or malformed workbook container before reading XML", async () => {
  await assert.rejects(world.notionHybridReadXlsx(new ArrayBuffer(26)), /XLSX/);
});
test("the paste marker does not treat ordinary text as an extension copy", () => {
  const marker = world.notionHybridMarker;
  const id = "11111111-2222-4333-8444-555555555555";
  assert.equal(marker.identify("", marker.plainSuffix(id)), id);
  assert.equal(marker.identify("<p>Normal paragraph</p>", "Normal paragraph"), null);
});



test("external media accepts public thumbnail URLs and excludes private or signed URLs",async()=>{
  const ctx=vm.createContext({ URL });
  vm.runInContext(await readFile(new URL("../extension/media-source.js",import.meta.url),"utf8"),ctx);
  const media=ctx.nhcMediaSource;
  assert.ok(media.publicImage("https://th.bing.com/th?id=OIP.gW1jYbacP9Ih2r&pid=Api"));
  assert.ok(media.publicImage("https://images.openai.com/static-rsc-1/test.png?v=2"));
  assert.ok(media.publicFile("https://public.example.com/articles/paper.pdf","paper.pdf"));
  assert.equal(media.publicImage("https://media.example.com/a.png?sig=secret"),null);
  assert.equal(media.publicImage("https://media.example.com/a.png?token=secret"),null);
  assert.equal(media.publicImage("https://chatgpt.com/backend-api/files/1"),null);
  const signedProxy = "https://images.openai.com/static-rsc-4/opaque?sig=test";
  assert.equal(media.imageProxy(signedProxy).href,signedProxy);
  assert.equal(media.publicImage(signedProxy),null);
  assert.equal(media.imageProxy("https://images.openai.com/api/internal"),null);
  assert.equal(media.imageProxy("https://images.openai.com.fake.example/static-rsc-4/opaque"),null);
  assert.equal(media.imageProxy("https://images.openai.com/static-rsc-4/../private/opaque"),null);
  assert.equal(media.publicImage("https://images.openai.com/api/internal"),null);
  assert.equal(media.publicImage("https://127.0.0.1/photo.png"),null);
  assert.equal(media.publicImage("https://file.private.local/photo.png"),null);
});
