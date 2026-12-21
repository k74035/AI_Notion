import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../extension/content.js", import.meta.url), "utf8");

// Expose the IIFE's functions only in the test VM, with unrelated DOM discovery stubbed.
function setup({ answer, clone, groups = [], layouts = new Map(), cards = new Set(), visuals = [] } = {}) {
  const endpoints = [];
  const protectedParts = [];
  const context = vm.createContext({
    window: {},
    location: { hostname: "test.invalid" },
    chrome: { runtime: { onMessage: { addListener() {} } } },
    nhcWidgetSource: { find: () => new Map() },
    document: {
      createRange() {
        const record = (node, offset) => {
          if (!node) throw new TypeError("Missing range endpoint");
          endpoints.push([node, offset]);
        };
        return { setStart: record, setEnd: record, cloneContents: () => [] };
      }
    },
    mocks: {
      cloneWithInlineStyles: () => clone,
      mixedCard: node => cards.has(node),
      nativeTasks: () => new Map(),
      imageLayout: node => layouts.get(node),
      collectVisuals: (...args) => {
        protectedParts.push(...args.at(-1));
        return visuals;
      }
    }
  });
  const end = source.lastIndexOf("})();");
  assert.ok(end >= 0);
  vm.runInContext(source.slice(0, end) + `
    ({ cloneWithInlineStyles, mixedCard, nativeTasks, imageLayout, collectVisuals } = mocks);
    globalThis.copy = { childPath, followPath, buildCopy, diagnosticAssetIndex };
  })();`, context);
  if (answer) answer.querySelectorAll = selector => selector === "div,section,figure,aside" ? groups : [];
  return { ...context.copy, endpoints, protectedParts };
}

function node(...children) {
  const result = {
    childNodes: children, dataset: {}, attributes: {},
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    setAttribute(name, value) { this.attributes[name] = value; },
    replaceChildren() {}
  };
  for (const child of children) child.parentNode = result;
  return result;
}

test("a detached source has a null path and cannot map to the clone root", () => {
  const { childPath, followPath } = setup();
  const root = node(node());
  assert.equal(childPath(root, node()), null);
  assert.equal(followPath(root, null), null);
});

test("an empty path maps to the root", () => {
  const { childPath, followPath } = setup();
  const root = node();
  assert.equal(followPath(root, childPath(root, root)), root);
});

test("an out-of-bounds path maps to null", () => {
  const { followPath } = setup();
  assert.equal(followPath(node(node()), [1]), null);
  assert.equal(followPath(node(node()), [1, 0]), null);
});

test("a nested path maps to the corresponding cloned node", () => {
  const { childPath, followPath } = setup();
  const source = node(node(), node(node()));
  const clone = node(node(), node(node()));
  const path = childPath(source, source.childNodes[1].childNodes[0]);
  assert.deepEqual(Array.from(path), [1, 0]);
  assert.equal(followPath(clone, path), clone.childNodes[1].childNodes[0]);
});

for (const missing of ["start", "end"]) {
  test(`selection copy stops with Korean guidance when the ${missing} is detached`, () => {
    const child = node(), answer = node(child), clone = node(node());
    const { buildCopy, endpoints } = setup({ answer, clone });
    const range = {
      startContainer: missing === "start" ? node() : child,
      endContainer: missing === "end" ? node() : child,
      startOffset: 0, endOffset: 0
    };
    assert.throws(() => buildCopy(answer, range, new Set(), new Set()), /선택.*다시/);
    assert.deepEqual(endpoints, []);
  });
}

test("selection copy also stops when the clone index is missing", () => {
  const child = node(), answer = node(child), clone = node();
  const { buildCopy, endpoints } = setup({ answer, clone });
  const range = { startContainer: child, endContainer: child, startOffset: 0, endOffset: 0 };
  assert.throws(() => buildCopy(answer, range, new Set(), new Set()), /선택.*다시/);
  assert.deepEqual(endpoints, []);
});

test("selection copy maps both valid endpoints and preserves offsets", () => {
  const first = node(), last = node(), answer = node(first, last), clone = node(node(), node());
  const { buildCopy, endpoints } = setup({ answer, clone });
  const range = { startContainer: first, endContainer: last, startOffset: 1, endOffset: 2 };
  buildCopy(answer, range, new Set(), new Set());
  assert.deepEqual(endpoints, [[clone.childNodes[0], 1], [clone.childNodes[1], 2]]);
});

for (const detached of [true, false]) {
  test(`visual copy stops with Korean guidance for a ${detached ? "detached" : "missing clone"} target`, () => {
    const visual = node(), answer = detached ? node() : node(visual), clone = node();
    const { buildCopy } = setup({ answer, clone, visuals: [visual] });
    assert.throws(() => buildCopy(answer, null, new Set(), new Set()), /시각화.*다시/);
    assert.deepEqual(clone.attributes, {});
  });
}

test("a valid visual is marked and associated with its source", () => {
  const visual = node(), answer = node(visual), target = node(), clone = node(target);
  const { buildCopy } = setup({ answer, clone, visuals: [visual] });
  const plan = buildCopy(answer, null, new Set(), new Set());
  assert.equal(target.attributes["data-notion-hybrid-visual"], "0");
  assert.equal(plan.visualTargets.get("0"), visual);
});

function imageFixture(missing) {
  const first = node(), second = node(), extra = node();
  const group = node(first, second, extra), answer = node(group);
  const firstClone = node(), secondClone = node(), extraClone = node();
  const groupClone = node(firstClone, secondClone, extraClone), clone = node(groupClone);
  if (missing === "group") clone.childNodes = [];
  if (missing === "cell") groupClone.childNodes = [firstClone];
  if (missing === "extra") groupClone.childNodes = [firstClone, secondClone];
  const spec = { simple: true, rows: [[{ widthRatio: 0.5 }, { widthRatio: 0.5 }]] };
  const layout = { spec, cells: [first, second], extras: [extra] };
  const { buildCopy } = setup({ answer, clone, groups: [group], layouts: new Map([[group, layout]]) });
  return { plan: () => buildCopy(answer, null, new Set(), new Set()), spec, groupClone, firstClone, secondClone, extraClone };
}

for (const missing of ["group", "cell", "extra"]) {
  test(`an image layout with a missing ${missing} applies no marks or inventory entry`, () => {
    const { plan, groupClone, firstClone, secondClone, extraClone } = imageFixture(missing);
    assert.equal(plan().imageLayouts.length, 0);
    assert.deepEqual(groupClone.dataset, {});
    assert.deepEqual(firstClone.dataset, {});
    assert.deepEqual(secondClone.dataset, {});
    assert.deepEqual(extraClone.attributes, {});
  });
}

test("an intact image layout applies group, cell and extra marks together", () => {
  const { plan, spec, groupClone, firstClone, secondClone, extraClone } = imageFixture();
  assert.equal(plan().imageLayouts[0], spec);
  assert.equal(groupClone.dataset.nhcGrid, "[[0.5,0.5]]");
  assert.equal(firstClone.dataset.nhcGridCell, "0");
  assert.equal(secondClone.dataset.nhcGridCell, "1");
  assert.equal(extraClone.attributes["data-notion-hybrid-omit"], "");
});

for (const missing of [true, false]) {
  test(`a mixed-card header is ${missing ? "skipped when missing" : "marked and protected when present"}`, () => {
    const header = node(), card = node(header), answer = node(card);
    card.querySelector = selector => selector.includes("badge") ? header : null;
    const headerClone = node(), cardClone = missing ? node() : node(headerClone), clone = node(cardClone);
    const { buildCopy, protectedParts } = setup({ answer, clone, groups: [card], cards: new Set([card]) });
    buildCopy(answer, null, new Set(), new Set());
    assert.equal(cardClone.dataset.nhcMixedCard, "");
    assert.equal(headerClone.dataset.nhcMixedHeader, missing ? undefined : "");
    assert.deepEqual(protectedParts, missing ? [] : [header]);
  });
}

test("asset numbering begins at one and preserves visual-reference lookup", () => {
  const { diagnosticAssetIndex } = setup();
  const visual = {};
  const assets = [{ ref: "image" }, { visual }];
  assert.equal(diagnosticAssetIndex(assets, new Map(), "image"), 1);
  assert.equal(diagnosticAssetIndex(assets, new Map([["chart", visual]]), "chart"), 2);
});

test("an unmatched asset reference has no diagnostic number", () => {
  const { diagnosticAssetIndex } = setup();
  assert.equal(diagnosticAssetIndex([{ ref: "image" }], new Map(), "missing"), undefined);
});

test("an absent asset reference has no diagnostic number", () => {
  const { diagnosticAssetIndex } = setup();
  assert.equal(diagnosticAssetIndex([{ ref: "image" }], new Map(), undefined), undefined);
});
