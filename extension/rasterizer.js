(() => {
  async function rasterizeVisual(visual) {
    const { markup, width, height } = visual || {};
    if (typeof markup !== "string" || markup.length > 3_000_000 || !markup.startsWith("<svg")
      || !Number.isFinite(width) || !Number.isFinite(height)
      || width < 1 || height < 1 || width > 4000 || height > 5000) {
      throw new Error("Invalid visual dimensions or markup.");
    }
    const pixelScale = Math.min(2, Math.sqrt(23_000_000 / (width * height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * pixelScale);
    canvas.height = Math.ceil(height * pixelScale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let svg = markup.replace(/^<svg\b[^>]*>/, (root) => root
      .replace(/\bwidth="[^"]+"/, 'width="' + canvas.width + '"')
      .replace(/\bheight="[^"]+"/, 'height="' + canvas.height + '"'));
    if (visual.transparent) svg = svg.replace(/^<svg\b/, '<svg style="--nhc-ambient:transparent"');
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await image.decode();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const sample = document.createElement("canvas");
    sample.width = 88;
    sample.height = 88;
    const small = sample.getContext("2d", { willReadFrequently: true });
    small.drawImage(canvas, 0, 0, 88, 88);
    const rgba = small.getImageData(0, 0, 88, 88).data;
    let visible = 0;
    let contrast = false;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] >= 20) {
        visible++;
        if ([0, 1, 2].some((channel) => Math.abs(rgba[i + channel] - rgba[channel]) > 4)) contrast = true;
      }
    }
    if (!visible || (visual.hasInk && !contrast)) throw new Error("The copied visual rendered blank.");
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not encode the copied visual.");
    const reader = new FileReader();
    const dataUrl = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return { dataUrl, width: Math.round(width), height: Math.round(height), rasterized: true };
  }
  globalThis.notionHybridRasterize = rasterizeVisual;
})();
