(() => {
  function bindCopiedControls(root) {
    for (const widget of root.querySelectorAll("svg.nhc-frozen-visual")) {
      const controls = [...widget.querySelectorAll("[data-nhc-check]")];
      if (!controls.length) continue;
      const native = (node) => node.localName === "input";
      const current = (node) => native(node) ? (node.indeterminate ? "mixed" : String(node.checked)) : node.getAttribute("aria-checked");
      const apply = (node, state) => {
        if (native(node)) {
          node.checked = state === "true";
          node.indeterminate = state === "mixed";
        } else {
          node.setAttribute("aria-checked", state);
          if (node.hasAttribute("data-state")) node.dataset.state = state === "true" ? "checked" : state === "mixed" ? "indeterminate" : "unchecked";
        }
      };
      const enabled = (node) => !node.disabled && node.getAttribute("aria-disabled") !== "true";
      const initial = controls.map((node) => node.dataset.nhcCheck);
      const progress = widget.querySelector("[data-nhc-check-progress]");
      const countLabel = widget.querySelector("[data-nhc-check-count]");
      const percentLabel = widget.querySelector("[data-nhc-check-percent]");
      function update() {
        if (!progress) return;
        const count = controls.filter((node) => current(node) === "true").length;
        const percent = 100 * count / controls.length;
        progress.value = count;
        if (countLabel) countLabel.textContent = count + "/" + controls.length;
        if (percentLabel) percentLabel.textContent = percent.toFixed(Number(percentLabel.dataset.nhcCheckPercent)) + "%";
      }
      for (const [index, node] of controls.entries()) {
        apply(node, initial[index]);
        if (!enabled(node)) continue;
        if (native(node)) node.addEventListener("change", update);
        else {
          const toggle = () => { apply(node, current(node) === "true" ? "false" : "true"); update(); };
          node.addEventListener("click", toggle);
          node.addEventListener("keydown", (event) => {
            if (event.key !== " " && (event.key !== "Enter" || node.localName === "button")) return;
            event.preventDefault();
            toggle();
          });
        }
      }
      widget.querySelector("[data-nhc-check-reset]")?.addEventListener("click", () => {
        controls.forEach((node, index) => apply(node, initial[index]));
        update();
      });
    }
  }

  function bindPreviewImages() {
    const urls = new Map();
    let loaded = false;
    window.addEventListener("message", (event) => {
      if (loaded || event.source !== window.parent || event.data?.type !== "nhc-preview-images" || !Array.isArray(event.data.assets)) return;
      loaded = true;
      const images = new Map(event.data.assets);
      for (const img of document.querySelectorAll("img[data-nhc-image]")) {
        const blob = images.get(img.dataset.nhcImage);
        if (!(blob instanceof Blob) || !/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/.test(blob.type)) continue;
        if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
        img.src = urls.get(blob);
      }
    });
    window.addEventListener("pagehide", () => { for (const url of urls.values()) URL.revokeObjectURL(url); });
  }

  const calls = "(" + bindCopiedControls.toString() + ")(document);";
  const code = (preview) => (calls + (preview ? "(" + bindPreviewImages.toString() + ")();" : "")).replace(/\r\n?/g, "\n");
  const hashes = new Map();
  async function controlScript(preview = false) {
    const script = code(preview);
    if (!hashes.has(preview)) hashes.set(preview, crypto.subtle.digest("SHA-256", new TextEncoder().encode(script))
      .then((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))));
    return { csp: "'sha256-" + await hashes.get(preview) + "'", html: "<script>" + script + "</script>" };
  }

  globalThis.nhcControlScript = controlScript;
})();
