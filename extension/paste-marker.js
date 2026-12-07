(() => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const HTML_PREFIX = "nhc-v41d-";
  const MARK = "\u2062";
  const ZERO = "\u200b";
  const ONE = "\u200c";

  function normalize(value) {
    if (typeof value !== "string") return null;
    if (UUID.test(value)) return value.toLowerCase();
    if (!/^[a-f\d]{32}$/i.test(value)) return null;
    return value.toLowerCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  }

  function plainSuffix(id) {
    const digits = id.replace(/-/g, "");
    const bits = Array.from(digits, (digit) => parseInt(digit, 16).toString(2).padStart(4, "0")).join("");
    return MARK + MARK + bits.replace(/0/g, ZERO).replace(/1/g, ONE) + MARK;
  }

  function identify(html = "", plain = "") {
    const i = html.indexOf(HTML_PREFIX);
    if (i >= 0) {
      const start = i + HTML_PREFIX.length;
      const id = normalize(html.slice(start, start + 36));
      if (id) return id;
    }
    const match = /\u2062\u2062([\u200b\u200c]{128})\u2062$/.exec(plain);
    if (!match) return null;
    const bits = match[1].replace(/\u200b/g, "0").replace(/\u200c/g, "1");
    return normalize(bits.match(/.{4}/g).map((chunk) => parseInt(chunk, 2).toString(16)).join(""));
  }

  function pageId(url) {
    if (url.searchParams.has("p")) return null;
    const match = /(?:^|\/|-)([0-9a-f]{32}|[0-9a-f-]{36})\/?$/i.exec(url.pathname);
    return normalize(match?.[1]);
  }

  globalThis.notionHybridMarker = { HTML_PREFIX, normalize, identify, plainSuffix, pageId };
})();
