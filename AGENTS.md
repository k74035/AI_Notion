# AGENTS.md — 공통 작업 규칙 (Claude · GPT · Gemini)

이 파일은 이 저장소에서 일하는 **모든 AI 에이전트의 단일 기준 문서**입니다.

- GPT(Codex CLI·ChatGPT)는 이 파일을 직접 읽습니다.
- Claude Code는 `CLAUDE.md`, Gemini CLI는 `GEMINI.md`에서 이 파일을 불러옵니다.
- 규칙을 바꿀 때는 이 파일만 수정합니다. `CLAUDE.md`와 `GEMINI.md`에는 역할별 내용만 둡니다.

협업 절차는 [docs/collab/WORKFLOW.md](docs/collab/WORKFLOW.md), 작업 목록은 [docs/collab/ROADMAP.md](docs/collab/ROADMAP.md), 진행 기록은 [docs/collab/HANDOFF.md](docs/collab/HANDOFF.md)에 있습니다. 현재 담당과 진행 상황은 [GitHub 이슈](https://github.com/k74035/AI_Notion/issues)에서 확인합니다.

---

## 1. 프로젝트 개요

ChatGPT 답변을 서식과 시각화(수식, 표, 코드, 이미지, 차트, 카드, 인터랙티브 플롯)를 유지한 채 Notion으로 옮기는 **Chrome 확장 프로그램(Manifest V3)**입니다.

- 빌드 단계, 번들러, npm 의존성이 없습니다. `extension/` 폴더가 그대로 배포됩니다.
- 사용자는 Notion 개인 액세스 토큰(PAT)만 등록합니다. 별도 서버는 없습니다.

## 2. 구조

| 경로 | 역할 |
|---|---|
| `extension/manifest.json` | 권한, 콘텐츠 스크립트 로드 순서, 단축키 |
| `extension/content.js` | ChatGPT 페이지: 답변 탐지, DOM 분석, 블록 분류 (약 2,200줄, 가장 큼) |
| `extension/*-extractor.js`, `*-source.js`, `*-model.js` | 이미지·코드·컨트롤·차트·카드 추출과 모델 |
| `extension/notion-blocks.js` | Notion 블록 생성 |
| `extension/background.js` | 서비스 워커. `importScripts`로 writer와 runtime을 불러옵니다 |
| `extension/notion-writer.js`, `notion-direct.js`, `notion-packet.js` | Notion API 전송, 분할, 재시도, 중복 방지 기록 |
| `extension/notion-paste.js`, `notion-inline-chart.js`, `notion-checklist.js` | Notion 페이지 쪽 콘텐츠 스크립트 |
| `extension/*-runtime.js`, `interactive-html.js` | Notion HTML 블록 안에서 도는 차트·카드·컨트롤 런타임 |
| `extension/vendor/` | KaTeX (외부 라이브러리 — **수정 금지**) |
| `tests/*.mjs` | Node 단위 테스트, Chrome 통합 테스트 |
| `tests/fixtures/` | 실제 ChatGPT 답변에서 뽑은 HTML 구조 |
| `tests/notion-probes/` | 실제 Notion에서 손으로 확인하는 HTML |

ChatGPT DOM에 묶인 셀렉터는 `extension/content.js` 앞부분(`CHAT_HOSTS`, `ASSISTANT_SELECTOR`, `TURN_SELECTOR`, `BODY_SELECTOR` 등)에 모여 있습니다.

## 3. 명령어

```bash
npm test                                   # Node 단위 테스트 (현재 38개, 모두 통과해야 함)
npm run test:chrome -- <chrome> <plotly>   # 격리 Chrome 통합 테스트
NHC_STRESS=1 npm run test:chrome -- <chrome> <plotly>   # 대용량·전송 복구 시나리오
```

- `npm test`는 의존성 설치 없이 동작합니다 (Node 20 이상, CI는 Node 22).
- 단위 테스트 파일을 추가할 때는 `package.json`의 `test` 스크립트에 등록하여 CI에서도 실행되도록 합니다.
- Chrome 통합 테스트의 두 번째 인수는 Plotly 4.3.1 기본 배포 파일 경로입니다.

## 4. 코드 규칙

1. **기존 스타일을 따릅니다.** 각 파일은 IIFE나 `globalThis.nhc*` / `notionHybrid*` 전역으로 기능을 노출합니다. ES 모듈이나 빌드 도구를 새로 도입하지 않습니다 (도입은 ROADMAP의 별도 작업으로만).
2. **새 파일을 추가하면** `manifest.json`의 `content_scripts` 순서나 `background.js`의 `importScripts`에 등록합니다. 순서가 의존성입니다.
3. **추측하지 않습니다.** 원본 데이터를 확인할 수 없으면 복원하지 않고 정확도를 표시합니다(`accuracy: "partial"` 등). 이 원칙이 이 프로젝트의 핵심입니다.
4. **중복 전송 금지.** Notion 전송 결과가 모호하면 재전송하지 않고 멈춥니다. `notion-writer.js`의 기록(journal) 로직을 우회하지 않습니다.
5. 사용자에게 보이는 문구와 문서는 **한국어**로 씁니다.
6. 기능을 바꾸면 `tests/`에 테스트를 추가하거나 고칩니다.

## 5. 버전 올리기 체크리스트

버전 문자열은 여러 곳에 있습니다. 릴리스 담당만 한 번에 바꿉니다.

- `extension/manifest.json` — `version`, `version_name`
- `extension/content.js` — 첫 줄 근처의 `__notionHybridCopyVersion` (2곳)
- `README.md` — 배지, Development Status
- `CHANGELOG.md` — 새 항목
- `TEST_REPORT.md` — 검증 내역

## 6. 보안

- Notion 토큰, 서명된 이미지 URL, 계정 정보, 대화 원문을 커밋하거나 fixture에 넣지 않습니다. fixture에는 관련 HTML 구조만 남깁니다.
- `host_permissions`를 넓히지 않습니다. 필요하면 `optional_host_permissions`에 추가하고 ROADMAP에 사유를 적습니다.
- `extension/vendor/`의 파일을 수정하지 않습니다.

## 7. 협업 규칙 (요약)

1. **작업 하나 = 담당 하나 = 브랜치 하나.** 브랜치 이름은 `claude/…`, `gpt/…`, `gemini/…`.
2. 작업 시작 전 연결된 GitHub 이슈에 **진행 중** 상태, 담당, 기준 커밋 SHA, 작업 범위 및 파일을 기록합니다. `docs/collab/HANDOFF.md`에도 작업 시작과 종료를 남깁니다. 다른 에이전트가 진행 중인 파일은 건드리지 않습니다.
3. 다른 에이전트가 구현 PR을 리뷰합니다. 리뷰 의견은 PR에 기록하고 리뷰한 커밋 SHA를 남깁니다.
4. 작업을 마치면 이슈와 HANDOFF.md에 **변경 사항, 관련 감사 ID, PR, 테스트 결과, 남은 문제 및 다음 담당**을 기록합니다. 감사 결과는 기준 SHA와 파일·줄을 함께 남깁니다.
5. 병합 전 PR의 최신 커밋에서 `npm test`와 GitHub Actions 테스트가 통과해야 합니다.
6. `main`에 직접 푸시하지 않습니다. 병합은 사용자가 결정합니다.
