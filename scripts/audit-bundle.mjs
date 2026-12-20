#!/usr/bin/env node
// 다른 AI(주로 Gemini 웹)에 붙여 넣을 코드 감사 요청 묶음을 만듭니다.
// 사용법: node scripts/audit-bundle.mjs [출력 경로]   (기본: audit-bundle.md)
// 감사 요청문 + 파일 목록 + 줄 번호가 붙은 소스 전문을 Markdown 파일 하나로 씁니다.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve, extname } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const output = resolve(process.argv[2] || "audit-bundle.md");

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "vendor") files.push(...await walk(path));
    } else if ([".js", ".json", ".html"].includes(extname(entry.name))) {
      files.push(path);
    }
  }
  return files;
}

const sources = [
  join(root, "AGENTS.md"),
  ...await walk(join(root, "extension")),
  // 단위 테스트만 넣습니다. tests/chrome.mjs(약 150KB)와 fixture는 목록에만 표시합니다.
  ...["data.mjs", "writer.mjs", "visual-storage.mjs"].map((name) => join(root, "tests", name))
];
const omitted = ["extension/vendor/* (KaTeX, 외부 라이브러리)", "tests/chrome.mjs", "tests/stress-fixtures.mjs", "tests/fixtures/*", "tests/notion-probes/*"];

let commit = "unknown";
try { commit = execFileSync("git", ["-C", root, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch {}
const manifest = JSON.parse(await readFile(join(root, "extension", "manifest.json"), "utf8"));
const today = new Date().toISOString().slice(0, 10);

const files = [];
for (const path of sources) {
  const text = (await readFile(path, "utf8")).replace(/\r\n/g, "\n");
  files.push({ name: relative(root, path).replaceAll("\\", "/"), lines: text.split("\n"), bytes: Buffer.byteLength(text) });
}

const language = { ".js": "js", ".mjs": "js", ".json": "json", ".html": "html", ".md": "markdown" };
const fence = "`````";
const table = files.map((f) => `| ${f.name} | ${f.lines.length} | ${(f.bytes / 1024).toFixed(1)} KB |`).join("\n");
const totalLines = files.reduce((sum, f) => sum + f.lines.length, 0);

const request = `# 코드 감사 요청 — ChatGPT to Notion Hybrid Copy v${manifest.version} (commit ${commit})

너는 Claude·GPT·Gemini 세 AI가 함께 개발하는 Chrome 확장 프로그램(Manifest V3)의 **감사 담당**이다.
이 문서에는 프로젝트 규칙(AGENTS.md)과 extension/ 폴더 전체 소스(vendor 제외), 단위 테스트가 줄 번호와 함께 들어 있다.
코드를 고치지 말고, 아래 형식의 **감사 보고서**만 써라.

## 지켜야 할 전제

- 빌드 도구·npm 의존성·ES 모듈을 도입하자는 제안은 "구조 제안" 절에만 쓴다. 버그 지적과 섞지 않는다.
- 이 프로젝트의 핵심 원칙: (1) 원본 데이터를 확인할 수 없으면 추측해서 복원하지 않는다. (2) Notion 전송 결과가 모호하면 재전송하지 않는다. 이 원칙을 깨는 코드는 심각도를 높게 매긴다.
- 모든 지적에 \`파일:줄\`을 붙인다. 줄 번호는 각 줄 앞의 숫자를 그대로 쓴다.
- 코드에서 직접 확인한 것과 추정을 구분한다. 추정이면 문장 끝에 **(추정)**을 붙인다.
- 실제 브라우저·Notion에서 돌려 봐야 알 수 있는 것은 "실행 확인 필요"로 표시한다.

## 확인할 항목

1. **버그** — 잘못된 조건, 경계값, null/undefined 처리, 비동기 순서·경쟁 상태, 해제되지 않는 리스너·타이머
2. **중복 전송·데이터 손실 위험** — notion-writer.js·notion-direct.js·notion-packet.js의 재시도, 분할, 기록(journal) 경로
3. **파일 사이 불일치** — 같은 기능의 다른 구현, 서로 다른 상수·셀렉터·버전 문자열, manifest.json 로드 순서와 전역 의존성이 맞지 않는 곳
4. **죽은 코드** — 어디서도 쓰지 않는 함수·전역·메시지 타입
5. **보안** — 토큰 저장·전달, 외부 이미지 fetch, innerHTML 등 HTML 삽입, 권한 확인, 메시지 발신자 검증
6. **ChatGPT DOM 결합 지점** — ChatGPT 화면 구조에 묶인 셀렉터·문구·가정의 전체 목록 (나중에 사이트 어댑터로 분리하고 Gemini 웹을 지원하기 위함)
7. **content.js 분할안** — 어떤 단위로 몇 개 파일로 나눌지, 각 파일의 책임과 의존 방향
8. **테스트 공백** — 위험도에 비해 테스트가 없는 부분

## 보고서 형식 (이 형식 그대로, Markdown으로)

\`\`\`markdown
# 코드 감사 — ${today} · Gemini · commit ${commit}

## 요약
- 가장 위험한 문제 3개를 한 줄씩

## 1. 발견 사항
| ID | 심각도 | 분류 | 위치 | 문제 | 실패 상황 | 고치는 방법 |
|---|---|---|---|---|---|---|
| A-01 | 높음/중간/낮음 | 버그/중복전송/불일치/죽은코드/보안 | extension/파일.js:줄 | … | 어떤 입력·상태에서 무엇이 잘못되는지 | … |

## 2. ChatGPT DOM 결합 지점
| 위치 | 셀렉터·가정 | 용도 | 어댑터로 옮길 이름 제안 |

## 3. content.js 분할안
## 4. 테스트 공백
## 5. 구조 제안 (선택)
## 6. ROADMAP 추가 제안
| 제목 | 근거(A-ID) | 제안 담당(Claude/GPT/Gemini) | 우선순위 |
\`\`\`

심각도가 높은 순서로 정렬하라. 확신이 없는 지적을 늘리기보다 확실한 것을 정확하게 써라.

---

## 포함된 파일 (총 ${files.length}개, ${totalLines}줄)

| 파일 | 줄 | 크기 |
|---|---|---|
${table}

제외: ${omitted.join(", ")}

---
`;

const body = files.map((f) => {
  const width = String(f.lines.length).length;
  const numbered = f.lines.map((line, i) => `${String(i + 1).padStart(width, " ")}| ${line}`).join("\n");
  return `## ${f.name}\n\n${fence}${language[extname(f.name)] || ""}\n${numbered}\n${fence}\n`;
}).join("\n");

await writeFile(output, request + "\n" + body);
console.log(`${output}: ${files.length} files, ${totalLines} lines, ${(Buffer.byteLength(request + body) / 1024).toFixed(0)} KB`);
