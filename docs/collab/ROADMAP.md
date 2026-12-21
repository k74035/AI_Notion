# 업그레이드 로드맵

v0.5.8 코드를 기준으로 정리한 후보 작업입니다. 우선순위와 담당은 제안이며 사용자가 정합니다. 새 항목은 아무 에이전트나 추가할 수 있습니다. 추가할 때는 근거(파일·줄)를 적습니다.

상태: `대기` · `진행` · `리뷰` · `완료` · `보류`

---

## P0 — 협업 기반

| ID | 작업 | 근거 | 제안 담당 | 상태 |
|---|---|---|---|---|
| R-01 | 공통 규칙·역할 문서 (AGENTS/CLAUDE/GEMINI.md, 이 폴더) | 세 AI가 같은 규칙을 읽어야 함 | Claude | 완료 |
| R-02 | `npm test` 스크립트 | 테스트 실행법이 TEST_REPORT.md 문장에만 있었음 | Claude | 완료 |
| R-03 | GitHub Actions CI로 PR마다 `npm test` 실행 | 어느 AI가 만든 변경이든 같은 기준으로 확인 | Claude | 리뷰 |
| R-04 | 전체 코드 감사 보고서 (중복, 죽은 코드, 파일 간 불일치, 위험 지점) | 감사 기록이 없음. 다음 작업들의 우선순위 근거 | Gemini ([#1](https://github.com/k74035/AI_Notion/issues/1)) → Claude 검증 ([#2](https://github.com/k74035/AI_Notion/issues/2)) | 대기 |

## P1 — 구조 개선

| ID | 작업 | 근거 | 제안 담당 | 상태 |
|---|---|---|---|---|
| R-05 | **소스 사이트 어댑터 분리.** ChatGPT 셀렉터를 `content.js`에서 꺼내 `source-chatgpt.js` 같은 어댑터로 옮기고 공통 인터페이스(답변 찾기, 본문 영역, 툴바 위치) 정의 | `content.js` 7–31행에 ChatGPT 셀렉터가 하드코딩됨. 다른 사이트 지원의 전제 | Claude 설계 → GPT 구현 → Claude 리뷰 ([#2](https://github.com/k74035/AI_Notion/issues/2), [#3](https://github.com/k74035/AI_Notion/issues/3), [#4](https://github.com/k74035/AI_Notion/issues/4)) | 대기 |
| R-06 | `content.js`(약 2,200줄) 기능별 분할 | 가장 큰 파일, 작업 충돌 지점 | Claude 설계 → GPT 구현 | 대기 |
| R-07 | 버전 문자열 한 곳에서 관리 | 버전이 manifest, `content.js` 2곳, README에 흩어짐 | GPT | 대기 |
| R-08 | Chrome 통합 테스트(`tests/chrome.mjs`)를 CI에서 실행 | Chrome과 Plotly 4.3.1 파일 준비 필요 | GPT | 대기 |

## P2 — 기능 확장

| ID | 작업 | 근거 | 제안 담당 | 상태 |
|---|---|---|---|---|
| R-09 | **Gemini 웹 답변 지원** (gemini.google.com) | R-05 이후. 확장 이름처럼 현재는 ChatGPT 전용 | Gemini(DOM 조사·fixture) → GPT(어댑터 구현) → Claude(리뷰) | 대기 |
| R-10 | ChatGPT DOM 변경 감시용 fixture 갱신 | ChatGPT 화면 구조가 바뀌면 셀렉터가 깨짐 (README Limitations) | GPT(시험 답변 생성) | 대기 |
| R-11 | TEST_REPORT의 실서비스 미검증 항목 확인 (E25, E30, E32 등) | TEST_REPORT.md에 "미검증"으로 남음 | 사용자 + Claude | 대기 |

## P3 — 배포

| ID | 작업 | 근거 | 제안 담당 | 상태 |
|---|---|---|---|---|
| R-12 | Chrome 웹 스토어 등록 준비 (권한 사유, 개인정보 처리방침, 스크린샷) | README: "웹 스토어 등록 전 개발 버전" | Gemini(정책 조사) → Claude(문서) | 대기 |
| R-13 | 릴리스 ZIP 자동 생성 (GitHub Actions) | 현재 설치용 ZIP을 손으로 만듦 | GPT | 대기 |
