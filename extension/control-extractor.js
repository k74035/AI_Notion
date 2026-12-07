(() => {
  const selector = 'input[type="checkbox"],[role="checkbox"]';
  const checkState = (node) => node.matches("input") ? node.indeterminate ? "mixed" : String(node.checked)
    : node.getAttribute("aria-checked");

  function inspect(roots) {
    const states = new Map();
    const groups = roots.flatMap((root) => [...root.querySelectorAll("progress")]);
    for (const root of roots) {
      for (const node of [root, ...root.querySelectorAll(selector)].filter((node) => node.matches(selector) && node.getClientRects().length)) {
        const value = checkState(node);
        if (["true", "false", "mixed"].includes(value)) states.set(node, value);
      }
    }
    let progress, countLabel, percentLabel, reset, decimals;
    if (groups.length === 1 && states.size > 0) {
      const bar = groups[0];
      const controls = [...states.keys()];
      const checked = controls.filter((node) => states.get(node) === "true").length;
      const group = bar.closest("fieldset,form,[role=group]");
      const outputs = group ? [...group.querySelectorAll("output[for]")].filter((node) => {
        const ids = (node.getAttribute("for") || "").trim().split(/\s+/);
        return controls.length === ids.length && controls.every((box) => box.id && ids.includes(box.id));
      }) : [];
      const count = outputs.find((node) => node.textContent.trim().replace(/\s/g, "") === checked + "/" + controls.length);
      const format = (node) => {
        const match = /^(\d+)(?:\.(\d{1,3}))?%$/.exec(node.textContent.trim());
        const precision = match?.[2]?.length || 0;
        return match && Number(match[0].slice(0, -1)) === Number((100 * checked / controls.length).toFixed(precision)) ? precision : null;
      };
      const percent = outputs.find((node) => format(node) !== null);
      if (group && controls.every((node) => group.contains(node)) && bar.max === controls.length && bar.value === checked
        && (count || percent || controls.every((node) => bar.id && node.getAttribute("aria-controls")?.split(/\s+/).includes(bar.id)))) {
        progress = bar;
        countLabel = count;
        percentLabel = percent;
        decimals = percent && format(percent);
        const candidates = [...group.querySelectorAll('button[type="reset"],input[type="reset"]')].filter((node) => !node.disabled);
        if (candidates.length === 1) reset = candidates[0];
      }
    }
    return { states, progress, countLabel, percentLabel, reset, decimals, unverified: states.size > 0 && groups.length > 0 && !progress };
  }

  function styleRules(node, accept) {
    const out = [];
    function read(rules) {
      if (!rules) return;
      for (const item of rules) {
        if (item.selectorText) {
          for (const selector of item.selectorText.split(",")) {
            const match = accept(selector.trim(), item.style);
            if (match) out.push(match);
          }
        } else if (item.media ? node.ownerDocument.defaultView.matchMedia(item.conditionText).matches
          : item.conditionText ? CSS.supports(item.conditionText) : item.cssRules) {
          read(item.cssRules);
        }
      }
    }
    for (const sheet of node.ownerDocument.styleSheets) {
      try { if (!sheet.disabled) read(sheet.cssRules); } catch {}
    }
    return out;
  }

  globalThis.nhcControlExtractor = { inspect, styleRules };
})();
