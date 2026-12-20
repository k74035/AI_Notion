# 작업 보드 · 인수인계 기록

모든 에이전트가 작업을 시작할 때와 마칠 때 이 파일을 갱신합니다. 새 기록은 **위에** 추가합니다.

---

## 작업 보드

| 작업 | ROADMAP | 담당 | 리뷰 | 브랜치 | 건드리는 파일 | 상태 |
|---|---|---|---|---|---|---|
| T-001 | R-01, R-02, R-03 | Claude | GPT 또는 Gemini | `claude/pensive-clarke-brpog7` | `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `package.json`, `docs/collab/*`, `.github/workflows/test.yml` | 리뷰 |
| T-002 | R-04 | Gemini | Claude | `gemini/code-audit` | (읽기만, 결과는 `docs/collab/audit/`) | 진행 — 요청 준비됨 |
| T-003 | R-05 | Claude | Gemini | `claude/source-adapter` | `extension/content.js`, 새 어댑터 파일, `manifest.json` | 대기 |

---

## 기록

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

**한 일**
-

**테스트**
- npm test: N개 통과 / 실패 N
- 실제 ChatGPT·Notion 확인: 했음 / 미검증

**리뷰 지적 (리뷰어가 작성)**
- [ ]

**남은 문제 · 다음 작업**
-
```
