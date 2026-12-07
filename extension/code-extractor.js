(() => {
  const languages = new Set(("abap abc agda arduino ascii art assembly bash basic bnf c clojure coffeescript coq css dart dhall diff docker efix elixir elm erlang flow fortran gherkin glsl go graphql groovy haskell hcl html idris java javascript json julia kotlin latex less lisp livescript llvm lua makefile markdown markup matlab mathematica mermaid nix objective-c ocaml pascal perl php powershell prolog protobuf purescript python r racket reason ruby rust sass scala scheme scss shell sml solidity sql swift toml typescript vb.net verilog vhdl visual basic webassembly xml yaml").split(" "));
  const aliases = { js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
    py: "python", sh: "shell", zsh: "shell", ps1: "powershell", rb: "ruby", rs: "rust", yml: "yaml",
    "c++": "c++", cpp: "c++", cxx: "c++", "c#": "c#", cs: "c#", csharp: "c#", "f#": "f#", fsharp: "f#",
    "objectivec": "objective-c", "c++17": "c++", plaintext: "plain text", text: "plain text" };
  const hidden = "button,[role=toolbar],script,style,[hidden],[aria-hidden=true],.sr-only,.visually-hidden,[data-line-number],.line-number,.line-numbers-rows";

  function label(pre, code) {
    for (const node of [code, pre, pre.parentElement, pre.parentElement?.parentElement]) {
      if (!node) continue;
      const options = [
        node.getAttribute("data-language"), node.getAttribute("data-lang"), node.getAttribute("data-mode-id"),
        [...node.classList].map((name) => /^(?:lang|language)-(.+)$/.exec(name)?.[1]).find(Boolean),
        node.querySelector(":scope > [data-language-label],:scope > .language-label")?.textContent
      ];
      for (const raw of options) {
        const name = raw?.trim().toLowerCase();
        if (!name) continue;
        if (Object.hasOwn(aliases, name)) return aliases[name];
        if (languages.has(name)) return name;
      }
    }
    return "plain text";
  }

  function content(source) {
    if (source.nodeType === Node.TEXT_NODE) return source.data;
    if (source.nodeType !== Node.ELEMENT_NODE || source.matches(hidden)) return "";
    if (source.matches("textarea")) return source.value;
    if (source.localName === "br") return "\n";
    const nodes = [...source.childNodes];
    const lines = nodes.filter((node) => node.nodeType === Node.ELEMENT_NODE && node.matches("[data-line],.code-line,.line,.cm-line,.view-line"));
    if (lines.length && nodes.every((node) => lines.includes(node) || node.nodeType === Node.TEXT_NODE && !node.data.trim())) {
      return lines.map((line) => [...line.childNodes].map(content).join("").replace(/\n$/, "")).join("\n");
    }
    return nodes.map(content).join("");
  }

  const candidates = "pre,.cm-editor,.cm-content,.monaco-editor,.view-lines";
  function roots(container) {
    const found = [...(container.matches(candidates) ? [container] : []), ...container.querySelectorAll(candidates)];
    // A CodeMirror/Monaco class around ordinary prose is insufficient evidence.
    const valid = found.filter(node => node.matches("pre")
      || node.matches(".cm-editor,.cm-content") && node.querySelector(".cm-line")
      || node.matches(".monaco-editor,.view-lines") && node.querySelector(".view-line"));
    // Some editors expose just a run of line elements under a generic DIV.
    const parents = new Set([...container.querySelectorAll(".cm-line,.view-line")].map(line => line.parentElement));
    for (const parent of parents) {
      if (valid.some(editor => editor.contains(parent))) continue;
      if ([...parent.children].every(child => child.matches(".cm-line,.view-line"))
        && (parent.childElementCount > 1 || parent.closest("[data-language],[data-lang],[data-mode-id]"))) valid.push(parent);
    }
    return valid.filter(node => !valid.some(other => other !== node && other.contains(node)));
  }

  function extract(pre) {
    const lines = pre.matches(".cm-content,.view-lines") ? pre : pre.querySelector(".cm-content,.view-lines");
    const code = lines || pre.querySelector("code,textarea") || pre;
    // Monaco commonly hides the rendered line layer from assistive technology.
    // Read its line elements, excluding the separate accessibility textarea and gutter.
    const lineNodes = lines ? [...lines.querySelectorAll(".cm-line,.view-line")] : [...pre.querySelectorAll(":scope > .cm-line,:scope > .view-line")];
    const text = lineNodes.length ? lineNodes.map(line => [...line.childNodes].map(content).join("").replace(/\n$/, "")).join("\n") : content(code);
    return { text, language: label(pre, code) };
  }

  extract.roots = roots;
  globalThis.nhcCodeExtractor = extract;
})();
