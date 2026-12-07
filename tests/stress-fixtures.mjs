const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMImPYcAAMHAc7HHWonAAAAAElFTkSuQmCC";

export const stressCases = [
  [1, 0], [5, 0], [10, 0], [20, 0], [50, 0],
  [5, 5], [10, 10], [20, 20], [0, 20], [50, 20]
];

export const mockChat = (body, extra = "") => '<!doctype html><meta charset="utf-8">'
  + '<style>body{color:#e8e8e8;background:#171717;font:15px Arial}.markdown{width:560px}figure{margin:0}</style>'
  + '<main><article data-turn="assistant"><div data-message-author-role="assistant" data-message-id="fixture-answer"><div class="markdown">'
  + body + '</div></div><button data-testid="copy-turn-action-button">Copy</button></article></main>' + extra;

export function stressAnswer(images, visuals, large = false) {
  const media = [];
  const expected = ["paragraph"];
  let count = 0;
  for (let i = 0; i < Math.max(images, visuals); i++) {
    if (i < images) {
      media.push('<p>Item ' + ++count + '</p><img width="112" height="50" alt="Image ' + i + '" src="' + png + '" data-fixture="' + i + '">');
      expected.push("paragraph", "image");
    }
    if (i < visuals) {
      media.push('<p>Item ' + ++count + '</p><figure style="width:220px;height:70px;border:1px solid #595959">'
        + '<svg viewBox="0 0 220 70" width="220" height="70"><rect width="220" height="70" fill="#39546e"/>'
        + '<text x="18" y="36" font-size="15" fill="white">Visual ' + i + '</text></svg></figure>');
      expected.push("paragraph", "embed");
    }
  }
  expected.push("paragraph");
  const script = '<script>(()=>{const c=document.createElement("canvas"); c.width=' + (large ? 480 : 16)
    + ';c.height=c.width; const ctx=c.getContext("2d"); for(const img of document.querySelectorAll("[data-fixture]"))'
    + '{let seed=(Number(img.dataset.fixture)+1)*91393;const data=ctx.createImageData(c.width,c.height);'
    + 'for(let i=0;i<data.data.length;i+=4){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;'
    + 'data.data[i]=seed&255;data.data[i+1]=seed>>>8&255;data.data[i+2]=seed>>>16&255;data.data[i+3]=255;}'
    + 'ctx.putImageData(data,0,0); img.src=c.toDataURL(); }})();</script>';
  return { html: mockChat("<p>Start</p>" + media.join("") + "<p>End</p>", script), expected, mediaCount: count };
}

export function controlAnswer() {
  const checks = Array.from({length: 21}, (_, i) => "check-" + (i + 1));
  const checkbox = checks.map((id, i) => '<label for="' + id + '"><input type="checkbox" id="' + id + '"'
    + (i === 0 ? " checked" : "") + '> Task ' + (i + 1) + '</label>').join("");
  const output = (value) => '<output for="' + checks.join(" ") + '">' + value + '</output> ';
  const fixture = '<p>Before</p><figure style="width:122px"><picture><source srcset="' + png + '" type="image/png">'
    + '<img width="120" height="45" src="data:image/png;base64,AAAA" alt="source-choice"></picture></figure>'
    + '<img width="120" height="45" src="data:image/png;base64,AAAA" id="failed-one" alt="failure">'
    + '<img width="120" height="45" src="data:image/png;base64,AAAA" id="failed-two" alt="failure">'
    + '<img width="120" height="45" id="blob-image" alt="Blob">'
    + '<ul><li><input type="checkbox" checked>Native done</li><li><input type="checkbox">Native open<ul><li>Child item</li></ul></li></ul>'
    + '<div class="chart-code"><pre class="language-py"><code><span>if True:</span><br><span>    print("yes")</span><br><br><span>    print("again")</span><br></code></pre></div>'
    + '<pre><code class="language-js"><span>const two = 2;</span>\n  const four = 4;\n</code></pre>'
    + '<div id="layout-fixture" style="display:grid;grid-template-columns:1fr 2fr;gap:13px;width:410px;min-height:94px;border:2px solid #6388bf;border-radius:12px">'
    + '<div style="padding:12px;background:#344455"><b>Grid card A</b></div><div style="display:flex;gap:9px;background:#314a57">'
    + '<span style="flex:1 1 75px">Grid B</span><span>Flex content</span></div></div>'
    + '<section data-testid="input-widget" style="color-scheme:dark;width:410px;min-height:100px">'
    + '<label>Range <input class="source-range" type="range" min="2" max="18" step="2" value="8"></label>'
    + '<div role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="37" style="height:15px;width:170px;background:#947cb4"></div></section>'
    + '<fieldset data-testid="check-widget" style="width:420px;border:1px solid #555"><legend>Verified tasks</legend>'
    + '<div style="display:grid;grid-template-columns:repeat(3,1fr)">' + checkbox + '</div>'
    + '<progress value="1" max="21"></progress>' + output("1/21") + output("4.8%") + '<button type="reset">Reset tasks</button></fieldset>'
    + '<div data-testid="custom-widget" style="width:290px;min-height:96px"><strong>Custom settings</strong>'
    + '<span role="checkbox" class="styled-box" aria-checked="mixed">Custom</span></div>'
    + '<p>After</p>';
  const script = '<style>.source-range{appearance:none;width:150px}'
    + '.source-range::-webkit-slider-runnable-track{height:7px;background:#34a9a6;border-radius:6px}'
    + '.source-range::-webkit-slider-thumb{appearance:none;width:18px;height:18px;border-radius:50%;background:orange;margin-top:-5px}'
    + '.styled-box[aria-checked="mixed"]::before{content:"·";background:#98712e}.styled-box[aria-checked="true"]::before{content:"✓";background:#2f9b66}'
    + '.styled-box[aria-checked="false"]::before{content:" ";background:#6e7684}</style>'
    + '<script>(()=>{const c=document.createElement("canvas");c.width=20;c.height=4;const ctx=c.getContext("2d");'
    + 'ctx.fillStyle="#578";ctx.fillRect(0,0,20,4);c.toBlob(b=>{const img=document.querySelector("#blob-image");img.src=URL.createObjectURL(b);});'
    + 'document.querySelector("#check-3").indeterminate = true;window.validFixtureImage=' + JSON.stringify(png) + ';})();</script>';
  return mockChat(fixture, script);
}

export function mixedAnswer(variant, slider) {
  const graphic = '<svg width="190" height="86" viewBox="0 0 190 86"><rect width="140" height="56" fill="#876"/></svg>';
  const controls = '<fieldset style="width:410px;min-height:72px"><legend>Tasks</legend><label><input type="checkbox" id="fixture-goal" aria-controls="fixture-progress" checked> Goal</label><progress id="fixture-progress" value="1" max="1"></progress></fieldset>';
  const chart = '<figure style="width:420px;border:1px solid #777"><h3>Axes and controls</h3>' + graphic + (slider ? '<label>Current <input type="range" value="4"></label>' : '') + '<figcaption>Legend</figcaption></figure>';
  const flow = '<div class="flowchart" style="display:flex;width:420px;border:1px solid #666"><div>'+graphic+'</div><span>→</span><div>'+graphic+'</div></div>';
  const rows = variant==="cm" ? '<div class="cm-editor" data-language="python"><div class="cm-content"><div class="cm-line">if ready:</div><div class="cm-line"><br></div><div class="cm-line">    send()</div></div></div>'
    : variant==="monaco" ? '<div class="monaco-editor" data-lang="py"><div class="view-lines" aria-hidden="true"><div class="view-line">if ready:</div><div class="view-line"><br></div><div class="view-line">    send()</div></div></div>'
    : variant==="rows" ? '<div data-mode-id="python"><div class="view-line">if ready:</div><div class="view-line"><br></div><div class="view-line">    send()</div></div>'
    : '<div data-language="python"><div class="cm-content"><div class="cm-line">if ready:</div><div class="cm-line"><br></div><div class="cm-line">    send()</div></div></div>';
  const pics = Array.from({length:4},(_,i)=>'<img width="115" height="52" alt="Ordinary '+i+'" src="'+png+'">').join('');
  const frames = '<iframe width="200" height="90" srcdoc="<p>First frame</p>"></iframe><iframe data-fixture-broken width="200" height="90" srcdoc="<p>Second frame</p>"></iframe>';
  const body = '<h2>Study</h2><p>Introduction</p>'+chart+'<p>Middle</p>'+flow+pics+frames+controls+rows+'<table><tr><td>Cell value</td></tr></table><p>END OF TEST</p>';
  return mockChat(variant==="cm" ? '<div>'+body+'</div>' : variant==="monaco" ? '<section><div>'+body+'</div></section>' : '<div class="prose"><div>'+body+'</div></div>');
}
