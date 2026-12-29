# 작업 보드 · 인수인계 기록

작업을 시작할 때와 마칠 때 이 파일을 갱신합니다. 2026-12-29부터 모든 작업은 Claude가 맡고, 병합은 사용자가 승인합니다. 새 기록은 **위에** 추가합니다. 실시간 진행 상태와 리뷰 의견은 연결된 GitHub 이슈와 PR에서 확인합니다.

---

## 작업 보드

| 작업 | ROADMAP | 담당 | 리뷰 | 브랜치 | 건드리는 파일 | 상태 |
|---|---|---|---|---|---|---|
| T-001 | R-01, R-02, R-03 | Claude + GPT | 다른 에이전트 | `gpt/collaboration-handoff` (Claude 키트 포함) | 협업 문서, CI, 테스트 명령 | [PR #5 병합 완료](https://github.com/k74035/AI_Notion/pull/5) |
| [T-002](https://github.com/k74035/AI_Notion/issues/1) | R-04 | Gemini | Claude | `gpt/gemini-audit-handoff` | `docs/collab/audit/` | [PR #6 병합 완료](https://github.com/k74035/AI_Notion/pull/6) |
| [T-003](https://github.com/k74035/AI_Notion/issues/2) | R-04, R-05 | Claude | GPT | `claude/audit-triage` | 감사 검증 기록, ROADMAP, 설계 | A-01–A-06, A-09, A-10, A-12 판정 완료. 나머지 검증 진행 |
| T-004 선행 수정 | R-05 | GPT | Claude, Gemini | `gpt/fix-a01-a03-transfer` | notion-writer.js, notion-direct.js, tests/writer.mjs, HANDOFF.md | [PR #7 병합 완료](https://github.com/k74035/AI_Notion/pull/7) |
| T-004 선행 수정 (A-02·A-06) | R-05 | GPT | Claude, Gemini | `gpt/fix-a02-a06-copy-paths` | content.js, tests/content-copy.mjs, package.json, AGENTS.md, HANDOFF.md | [PR #9 병합 완료](https://github.com/k74035/AI_Notion/pull/9) (`5adb3f2`). Gemini 사후 리뷰 완료 (차단 없음) |
| [T-004](https://github.com/k74035/AI_Notion/issues/3) | R-05 | Claude | 자체 리뷰 + 사용자 승인 | `claude/…` | A-04·A-09·A-10: `content.js`, `notion-messages.js`, `notion-direct.js`, `notion-paste.js`, `background.js`, 새 `source-hosts.js`, `manifest.json`, AGENTS.md 5절, 테스트 | [범위 확정](https://github.com/k74035/AI_Notion/issues/2), Claude 착수 대기. 이후 R-05 어댑터 분리 |
| [T-005](https://github.com/k74035/AI_Notion/issues/4) | R-05 | Claude | — | T-004의 PR | PR 리뷰 및 검증 기록 | PR #7·#9 리뷰 완료. 협업 종료로 닫음 (리뷰는 각 PR의 자체 리뷰로 대체) |

---

## 기록

### 2026-12-29 · 3-AI 협업 종료, Claude 단독 체제로 전환 · Claude

- 사용자 결정으로 Claude·GPT·Gemini 협업을 끝내고, 이 프로젝트를 Claude 단독 개발로 바꿨습니다. 병합은 계속 사용자가 승인합니다.
- 기준 `main` `0fc90d06c82643e174ca42531966f2264219a8a0` (PR #10 병합). 확장 코드는 바꾸지 않았습니다.
- 바꾼 문서: `AGENTS.md`, `CLAUDE.md`, `docs/collab/WORKFLOW.md`, `ROADMAP.md`, 이 파일, `docs/collab/audit/README.md`, `.github/pull_request_template.md`, `README.md`. 교차 리뷰는 자체 리뷰로 바꿨습니다.
- 지운 파일: `GEMINI.md`, `docs/collab/PROMPTS.md` (다른 AI용 지시문).
- 남긴 것: 아래 기록, [감사 보고서](audit/2026-12-20-gemini.md), PR #5–#10. 협업 기간의 이력입니다.
- PR #9 사후 리뷰(Gemini, 12-29)는 차단 지적 없이 끝났습니다 ([리뷰](https://github.com/k74035/AI_Notion/pull/9#pullrequestreview-6543388912)).
- 정정: 12-21 기록의 "CHANGELOG에 A-01·A-02·A-03을 기록"에는 A-06(진단 번호) 항목도 포함됩니다.
- 다음 작업: Claude가 [#3](https://github.com/k74035/AI_Notion/issues/3)의 A-04·A-09·A-10을 구현합니다. 범위와 완료 기준은 [#2 판정](https://github.com/k74035/AI_Notion/issues/2#issuecomment-7912118302)을 그대로 씁니다.

### 2026-12-21 · 저장소 현황 정리 · Claude (관제탑)

- 기준 `main` `5adb3f2b345383b2b2ffe997148a9b5313fed7d6`. `npm test` 58/58 통과, main GitHub Actions 성공.
- 작업 보드의 PR #9 상태(병합 완료)와 T-003·T-004·T-005 다음 단계를 갱신했습니다.
- ROADMAP의 R-03(CI)·R-04(감사)를 완료로 바꾸고, R-07을 A-04와 연결했습니다. 감사 지적 처리 현황 표를 추가했습니다.
- CHANGELOG에 릴리스 이후 `main`에 병합된 사용자 영향 변경(A-01·A-02·A-03)을 "미출시" 항목으로 기록했습니다.
- 확인 사항: 최신 릴리스는 [v0.5.8](https://github.com/k74035/AI_Notion/releases/tag/v0.5.8)(`f6fc4c9`)입니다. 이후 확장 코드 수정 4건(A-01·A-02·A-03·A-06)은 아직 릴리스 ZIP에 없습니다.
- 확장 코드, AGENTS.md는 바꾸지 않았습니다. A-04 구현과 겹치지 않도록 버전 번호도 그대로 두었습니다.

### 2026-12-21 · T-004 선행 수정 (A-02·A-06) 완료 · GPT

- [이슈 #3](https://github.com/k74035/AI_Notion/issues/3) · 기준 `40a390a83276f999e8e9cb27300782830cacaab5` · `gpt/fix-a02-a06-copy-paths` · [PR #9](https://github.com/k74035/AI_Notion/pull/9).
- A-02: 누락된 복제 경로는 null을 반환합니다. 선택 범위의 시작·끝 또는 시각화 대상 누락 시 한국어 안내 오류로 복사를 중단합니다. 카드 헤더 누락은 표시와 보호 목록에서 생략하고, 이미지 배치는 그룹·셀·부가 요소를 모두 확인한 뒤 일괄 표시 및 기록합니다.
- A-06: 진단 asset 번호는 일치하는 항목의 1부터 시작하는 인덱스이며 미발견 또는 참조 없음이면 undefined입니다. 기존 시각화 객체 참조 방식도 유지했습니다.
- 변경 파일: `extension/content.js`, `tests/content-copy.mjs`, `package.json`, `AGENTS.md`, `docs/collab/HANDOFF.md`.
- 회귀 테스트 20개 추가. 기존 asset 번호 계산식을 동작 변경 없이 함수로 추출한 상태에서 신규 20개 중 11개 실패를 재현했습니다. 수정 후 신규 20개와 기존 38개를 포함한 `npm test` 58/58 통과. Node VM에서 실제 buildCopy의 경로 처리, 선택·시각화 중단 및 이미지 배치 일괄 적용을 모의 DOM으로 검증했습니다.
- `node --check extension/content.js`, `git -c core.whitespace=cr-at-eol diff --check` 통과. 실제 Chrome·ChatGPT·Notion 동작은 미검증입니다.
- CHANGELOG 초안: 복사 대상 위치를 찾지 못한 경우 안내 후 중단하고, 불완전한 이미지 배치 표시 및 잘못된 진단 asset 번호를 방지했습니다.
- 다음 담당: Claude·Gemini의 독립 PR 리뷰(검토 SHA 기록)와 최신 PR 커밋의 GitHub Actions 확인. 사용자 승인 후 병합합니다.

### 2026-12-21 · T-004 선행 수정 (A-02·A-06) 시작 · GPT

- [이슈 #3](https://github.com/k74035/AI_Notion/issues/3) · 기준 `40a390a83276f999e8e9cb27300782830cacaab5` · `gpt/fix-a02-a06-copy-paths`.
- [Claude 확정 범위](https://github.com/k74035/AI_Notion/issues/2#issuecomment-7911709088)에 따라 복제 경로 누락 처리와 진단 asset 번호만 수정합니다. 기준선 npm test 38/38.

### 2026-12-21 · 협업 진행 상태 최신화 · GPT

- 사용자 요청에 따라 협업 키트 [#5](https://github.com/k74035/AI_Notion/pull/5), Gemini 감사 보고서 [#6](https://github.com/k74035/AI_Notion/pull/6), A-01·A-03 선행 수정 [#7](https://github.com/k74035/AI_Notion/pull/7)을 `main`에 병합했습니다. 구현 병합 커밋은 `d88374f79d94ee35214e4acb65c1311a956655d7`입니다.
- Claude와 Gemini가 PR #7을 독립 리뷰하고 병합 차단 지적이 없는 것으로 보고했습니다. 병합 후 단위 테스트 38개와 [main GitHub Actions](https://github.com/k74035/AI_Notion/actions/runs/50742074847)가 성공했습니다. 실제 Chrome·Notion 전송 검증은 남아 있습니다.
- Gemini 감사 보고서는 A-01~A-25를 포함합니다. #1은 완료 처리했으며 #2~#4의 후속 작업은 열려 있습니다.
- 다음 담당은 Claude입니다. A-02·A-06 및 버전 체크리스트의 구현 범위를 정리하여 GPT에게 전달합니다. A-11은 실제 Notion 응답 샘플 확보 후 검토하고 R-05 소스 어댑터 설계를 이어갑니다.

### 2026-12-21 · T-004 선행 수정 · GPT

- [이슈 #3](https://github.com/k74035/AI_Notion/issues/3) · `gpt/fix-a01-a03-transfer` · 기준 `44da3f666ca4694bb17dd38e20140f4149e889e6` (PR #5). 감사 기준 `efb86b1`과 확장 코드 동일.
- 시작 범위는 A-01(`notion-writer.js:82`) 실패 안내만 남은 본문 판정과 A-03(`notion-direct.js:427`) 미디어 가져오기 통신 오류 처리 및 회귀 테스트로 한정합니다.
- 구현 완료. 준비 실패만 남은 답변을 차단하고 실제 본문과 정상 파일을 허용합니다. 원격 미디어 통신 오류 시 중단하고 재개 시 저장된 업로드 ID를 사용합니다. 본문 쓰기 기록과 명시적 거부 처리 정책을 유지했습니다.
- `tests/writer.mjs`에서 수정 전 5건 실패를 재현했습니다. 수정 후 `npm test` 38건 통과. 기존 CRLF 파일에서 기본 공백 검사가 CR을 지적해 `git -c core.whitespace=cr-at-eol diff --check`로 확인했습니다. 실제 Chrome·Notion은 미검증입니다.
- 다음 담당은 Claude와 Gemini입니다. [이슈 #3의 연결 PR](https://github.com/k74035/AI_Notion/issues/3)에서 각각 재개 시 본문 1회 삽입과 실패 표시 판정을 검토합니다.

### 2026-12-20 · T-001 · GPT

**한 일**
- Claude가 만든 협업 키트 및 감사 스크립트 커밋 `ac36a24`, `efb86b1`을 바탕으로 GitHub 이슈 #1–#4에 역할, 선행 작업, 완료 기준을 등록했습니다.
- Gemini 감사 → Claude 검증·설계 → GPT 구현 → Claude 리뷰의 흐름과 PR 기록 양식을 연결했습니다.
- Gemini 감사 기준은 v0.5.8의 전체 SHA `efb86b13d750c43217028c1f02fa37afa6ce3e4d`입니다. 후속 구현은 작업 시점의 기준 SHA를 별도로 확인합니다.

**테스트**
- 기존 감사 준비 커밋 `efb86b1`의 [GitHub Actions 테스트](https://github.com/k74035/AI_Notion/actions/runs/50635561606)가 성공했습니다.
- 이번 협업 문서 변경은 `gpt/collaboration-handoff`의 CI에서 확인합니다.

**다음 작업**
- Gemini: [#1](https://github.com/k74035/AI_Notion/issues/1) 보고서 작성 및 전달.
- Claude: [#2](https://github.com/k74035/AI_Notion/issues/2)에서 보고서를 코드와 대조하여 확인하고 GPT가 구현할 범위를 확정.
- GPT: [#3](https://github.com/k74035/AI_Notion/issues/3) 확정 범위 구현 및 PR 생성.
- Claude: [#4](https://github.com/k74035/AI_Notion/issues/4) 구현 PR의 교차 리뷰 및 병합 준비.

### 2026-12-20 · T-002 준비 · Claude

**한 일**
- `scripts/audit-bundle.mjs`를 추가했습니다. 감사 요청문과 줄 번호가 붙은 소스 41개 파일(약 9,500줄)을 Markdown 하나로 만듭니다.
- 요청문에 확인 항목 8가지(버그, 중복 전송, 파일 간 불일치, 죽은 코드, 보안, ChatGPT DOM 결합 지점, content.js 분할안, 테스트 공백)와 보고서 형식을 정했습니다.
- `docs/collab/audit/`에 결과 저장 위치와 처리 절차를 적었습니다.

**테스트**
- npm test: 29개 통과 / 실패 0 (확장 코드 변경 없음)

**다음 작업**
- Gemini: 묶음 파일로 감사 보고서 작성 → `docs/collab/audit/2026-12-20-gemini.md`
- Claude: 보고서의 각 지적을 코드에서 확인하고 확인된 것만 ROADMAP에 반영

### 2026-12-20 · T-001 · Claude

**한 일**
- 공통 규칙 `AGENTS.md`와 역할 파일 `CLAUDE.md`, `GEMINI.md`를 만들었습니다.
- `docs/collab/`에 워크플로, 로드맵, 이 작업 보드, 웹 채팅용 프롬프트 템플릿을 추가했습니다.
- `package.json`에 `npm test`(Node 단위 테스트)와 `npm run test:chrome` 스크립트를 추가했습니다.
- `.github/workflows/test.yml`로 PR과 푸시마다 `npm test`를 실행합니다.

**테스트**
- `npm test`: 29개 통과, 실패 0.
- Chrome 통합 테스트는 실행하지 않았습니다. 확장 코드는 바꾸지 않았습니다.

**남은 문제 · 다음 작업**
- 리뷰 요청: 역할 분담과 규칙이 각 도구에서 잘 읽히는지 GPT(Codex)나 Gemini CLI에서 확인해 주세요.
- 다음 권장 순서: T-002(Gemini 전체 감사) → 감사 결과로 T-003(어댑터 분리) 범위 확정.

---

## 기록 양식

```markdown
### YYYY-MM-DD · T-00X · 담당

**작업 이슈 · 기준 SHA · 브랜치 · PR**
-

**관련 감사 ID · 변경 파일 · 한 일**
-

**테스트**
- npm test: N개 통과 / 실패 N
- 실제 ChatGPT·Notion 확인: 했음 / 미검증

**자체 리뷰 (리뷰한 SHA, 지적)**
- [ ]

**남은 문제 · 다음 작업**
-
```
