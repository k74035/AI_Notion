(() => {
  const limit = 20 * 1024 * 1024;
  const failure = (code) => Object.assign(new Error(code), { code });

  const address = (element) => {
    const actual = element.currentSrc || element.getAttribute("src") || element.dataset.src;
    try { return actual && new URL(actual, element.ownerDocument.baseURI); }
    catch { return null; }
  };

  function kind(bytes) {
    const signature = (...numbers) => numbers.every((value, index) => bytes[index] === value);
    const letters = (start, count) => String.fromCharCode(...bytes.slice(start, start + count));
    if (signature(137, 80, 78, 71, 13, 10, 26, 10)) return "png";
    if (signature(255, 216, 255)) return "jpeg";
    if (["GIF87a", "GIF89a"].includes(letters(0, 6))) return "gif";
    if (letters(0, 4) === "RIFF" && letters(8, 4) === "WEBP") return "webp";
    if (letters(0, 2) === "BM") return "bmp";
    if (letters(4, 4) === "ftyp") {
      if (["avif", "avis"].includes(letters(8, 4))) return "avif";
      for (let i = 16; i + 4 <= bytes.length; i += 4) {
        if (["avif", "avis"].includes(letters(i, 4))) return "avif";
      }
    }
    return null;
  }

  async function read(element) {
    let url = address(element);
    if (!element.currentSrc && (element.srcset || element.closest("picture"))) {
      const probe = document.createElement("picture");
      const img = new Image();
      const copyAttrs = (from, to, names) => {
        for (const name of names) if (from.hasAttribute(name)) to.setAttribute(name, from.getAttribute(name));
      };
      for (const source of element.closest("picture")?.querySelectorAll(":scope > source") || []) {
        const copy = document.createElement("source");
        copyAttrs(source, copy, ["media","type","sizes","srcset"]);
        probe.append(copy);
      }
      copyAttrs(element, img, ["sizes","srcset","src","width","height","referrerpolicy","crossorigin"]);
      probe.append(img);
      img.loading = "eager";
      probe.style.cssText = "position:fixed;left:-100000px;visibility:hidden;pointer-events:none";
      let timer;
      try {
        document.body.append(probe);
        await Promise.race([img.decode().catch(() => {}), new Promise(done => { timer = setTimeout(done,1500); })]);
        url = address(img) || url;
      } finally { clearTimeout(timer); probe.remove(); }
    }
    if (!url || !["https:", "http:", "data:", "blob:"].includes(url.protocol) || url.username || url.password) throw failure("image_source");
    if (url.protocol === "data:" && url.href.length > 4 * Math.ceil(limit / 3) + 200) throw failure("image_size");
    const remote = async () => {
      const original=await globalThis.notionHybridRequest("NHC_IMAGE_READ",{source:url.href});
      const bytes=Uint8Array.from(atob(original.data),c=>c.charCodeAt(0));
      return new Response(bytes,{headers:{"Content-Type":original.type}});
    };
    let response;
    if (globalThis.nhcMediaSource.imageProxy(url.href)) response=await remote().catch(()=>null);
    if (!response) {
      try {
        response = await fetch(url, {
          credentials: "same-origin",
          referrerPolicy: element.referrerPolicy || "no-referrer",
          headers: { Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8" },
          signal: AbortSignal.timeout(8500)
        });
      } catch {
        const scopes=globalThis.chrome?.runtime?.getManifest?.().optional_host_permissions || [];
        if (url.protocol!=="https:" || !scopes.includes(url.origin+"/*")) throw failure("image_fetch");
        try { response=await remote(); } catch { throw failure("image_fetch"); }
      }
    }
    if (!response.ok) throw failure("image_http_" + response.status);
    const source = await readBytes(response);
    const size = source.size;
    const format = kind(new Uint8Array(await source.slice(0, 32).arrayBuffer()));
    if (!format) {
      const declared = response.headers.get("Content-Type")?.split(";",1)[0].trim().toLowerCase();
      if (declared === "image/svg+xml") {
        const text = await source.text();
        const parsed = new DOMParser().parseFromString(text,"image/svg+xml");
        if (parsed.documentElement.localName === "svg" && parsed.documentElement.namespaceURI === "http://www.w3.org/2000/svg") {
          const rendered = await readRendered(element, parsed.documentElement);
          if (rendered) return rendered;
        }
      }
      throw failure("image_format");
    }
    const blob = source.slice(0, size, "image/" + format);
    let bitmap;
    try { bitmap = await createImageBitmap(blob); }
    catch { throw failure("image_decode"); }
    const width = element.clientWidth || bitmap.width;
    const height = element.clientHeight || bitmap.height;
    bitmap.close();
    return { blob, width, height, original: true };
  }

  async function readBytes(response) {
    if (Number(response.headers.get("Content-Length")) > limit) throw failure("image_size");
    const parts = [];
    const reader = response.body?.getReader();
    if (!reader) throw failure("image_empty");
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) throw failure("image_size");
        parts.push(value);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error.code ? error : failure("image_fetch");
    }
    return new Blob(parts,{type:response.headers.get("Content-Type")?.split(";",1)[0] || ""});
  }

  async function readAttachment(file, owner) {
    if (!file.local) return null;
    const response = await fetch(file.url, { credentials:"same-origin", signal:AbortSignal.timeout(8500) })
      .catch(()=>{throw failure("attachment_fetch");});
    if (!response.ok) throw failure("attachment_fetch");
    const source = await readBytes(response);
    const mime = source.type.toLowerCase();
    const head = new Uint8Array(await source.slice(0,128).arrayBuffer());
    if (!head.length || /^(?:text\/html|application\/xhtml\+xml)$/.test(mime)
      || /^(?:\s|﻿)*(?:<!doctype|<html|<script|<head|<body)/i.test(new TextDecoder().decode(head))) throw failure("attachment_format");
    if (file.extension === "pdf" && new TextDecoder().decode(head.slice(0,5)) !== "%PDF-") throw failure("attachment_format");
    if (["zip","docx","pptx","xlsx"].includes(file.extension) && !(head[0]===0x50 && head[1]===0x4b)) throw failure("attachment_format");
    if (response.url && !response.url.startsWith("blob:")) {
      const dest=new URL(response.url);
      if (dest.origin!==new URL(owner.URL).origin && !(dest.protocol==="https:" && dest.hostname.endsWith(".oaiusercontent.com")))
        throw failure("attachment_fetch");
    }
    return source.slice(0,source.size,file.mime);
  }

  const canReadRendered = error => /^(image_fetch|image_format|image_decode|image_http_\d{3})$/.test(error.code);

  async function readRendered(element, vector) {
    const { naturalWidth, naturalHeight } = element;
    if (!element.complete || !naturalWidth || !naturalHeight) return null;
    const requested = vector ? Math.max(2, 3 * element.clientWidth / naturalWidth, 3 * element.clientHeight / naturalHeight) : 1;
    const scale = Math.min(requested, 8192 / naturalWidth, 8192 / naturalHeight, Math.sqrt(16_000_000 / (naturalWidth * naturalHeight)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(naturalWidth * scale));
    canvas.height = Math.max(1, Math.floor(naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    let objectUrl;
    let source = element;
    if (vector) {
      // Decode at the output size so thin SVG lines are drawn with vector precision.
      if (!vector.hasAttribute("viewBox")) vector.setAttribute("viewBox", "0 0 " + naturalWidth + " " + naturalHeight);
      vector.setAttribute("width", canvas.width);
      vector.setAttribute("height", canvas.height);
      vector.style.setProperty("width", canvas.width + "px", "important");
      vector.style.setProperty("height", canvas.height + "px", "important");
      const svg = new Blob([new XMLSerializer().serializeToString(vector)], {type:"image/svg+xml"});
      objectUrl = URL.createObjectURL(svg);
      const image = new Image();
      image.src = objectUrl;
      try {
        await image.decode();
        source = image;
      } catch {
        // The already loaded image remains usable when the page blocks Blob images.
      }
    }
    try {
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (!blob || blob.size > limit) return null;
      return { blob, width: element.clientWidth || naturalWidth, height: element.clientHeight || naturalHeight, original: false };
    } catch (error) {
      if (error.name === "SecurityError" || error.name === "InvalidStateError") return null;
      throw error;
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }

  function asDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  globalThis.nhcImageExtractor = { read, readRendered, readAttachment, canReadRendered, address, asDataUrl };
})();
