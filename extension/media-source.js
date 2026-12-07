(() => {
  const files = Object.freeze({
    pdf:"application/pdf", csv:"text/csv", txt:"text/plain", md:"text/markdown", json:"application/json",
    zip:"application/zip", docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const mediaExtension = /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i;
  const publicKeys = new Set(["w","h","width","height","q","quality","fit","crop","fm","auto","format","dpr","ixlib","ixid"]);
  function imageProxy(value) {
    if (typeof value !== "string" || value.length > 8000) return null;
    try {
      const url = new URL(value);
      if (url.origin === "https://images.openai.com" && !url.username && !url.password && !url.hash
        && /^\/(?:thumbnails|static-rsc-\d+)\/[A-Za-z0-9_./~-]+$/.test(url.pathname)) return url;
    } catch {}
    return null;
  }
  function publicUrl(value) {
    try {
      const url = new URL(value);
      const thumbnail = Boolean(imageProxy(value));
      if (typeof value !== "string" || value.length > 1900 || url.protocol !== "https:" || url.port
        || url.username || url.password || url.hash
        || !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname)
        || /\.(?:local|localhost|internal|lan|test|invalid|onion)$/i.test(url.hostname)
        || (!thumbnail && /(?:^|\.)(?:chatgpt\.com|openai\.com|oaiusercontent\.com|notion\.so|notion\.com)$/.test(url.hostname))
        || /(?:^|\/)(?:backend-api|private|auth|login|token|signed)(?:\/|$)/i.test(decodeURIComponent(url.pathname))) return null;
      for (const [key, param] of url.searchParams) {
        if (thumbnail && (key === "v" && /^\d{1,9}$/.test(param) || key === "purpose" && /^(?:thumbnail|preview|fullsize)$/.test(param))) continue;
        if (url.hostname === "th.bing.com" && (key === "id" && /^(?:OIP|OIF)\.[\w.-]{6,100}$/.test(param)
          || key === "pid" && /^[A-Za-z.]{1,16}$/.test(param))) continue;
        if (!publicKeys.has(key) || !/^[\w.,-]{1,70}$/.test(param)) return null;
      }
      return url;
    } catch { return null; }
  }
  function fileMetadata(name) {
    const clean = Array.from(String(name || "").replace(/[\x00-\x1f\x7f/\\]/g,"_").trim()).slice(0,145).join("");
    const extension = /\.([a-z0-9]{1,5})$/i.exec(clean)?.[1].toLowerCase();
    return Object.hasOwn(files,extension) ? {filename:clean,mime:files[extension],extension} : null;
  }
  function publicImage(value) {
    const url = publicUrl(value);
    if (!url) return null;
    const extension = mediaExtension.exec(url.pathname)?.[1] || "jpg";
    return {url:url.href, filename:"image."+extension.toLowerCase(), mediaType:"image"};
  }
  function publicFile(value, name) {
    const url = publicUrl(value);
    const meta = fileMetadata(name);
    if (!url || !meta || !url.pathname.toLowerCase().endsWith("." + meta.extension)) return null;
    return {url:url.href, filename:meta.filename, mediaType:"file"};
  }
  function attachment(link) {
    const href = link.getAttribute("href");
    if (!href || link.querySelector("img,canvas") || link.closest("pre,code,nav,[role=toolbar]")) return null;
    let url;
    try { url = new URL(href,link.ownerDocument.baseURI); } catch { return null; }
    const owner = new URL(link.ownerDocument.URL);
    const local = url.protocol === "blob:" && url.origin === owner.origin
      || url.origin === owner.origin && /^\/(?:backend-api\/(?:files|estuary|artifact)|api\/files)\b/.test(url.pathname);
    const sandbox = url.protocol === "sandbox:";
    if (!link.hasAttribute("download") && !local && !sandbox && !link.closest('[data-testid*="download"],[data-testid*="attachment"]')) return null;
    const tail = url.pathname.split("/").at(-1);
    let decoded = tail;
    try { decoded = decodeURIComponent(tail); } catch {}
    const meta = [link.getAttribute("download"),link.getAttribute("aria-label"),link.textContent.trim(),decoded].map(fileMetadata).find(Boolean);
    return meta && { ...meta, url, local, remote:publicFile(url.href,meta.filename) };
  }
  globalThis.nhcMediaSource = {fileMetadata,publicImage,publicFile,attachment,imageProxy};
})();
