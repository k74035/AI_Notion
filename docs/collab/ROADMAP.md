# 업그레이드 로드맵

v0.5.8 코드를 기준으로 정리한 후보 작업입니다. 우선순위와 담당은 제안이며 사용자가 정합니다. 새 항목은 아무 에이전트나 추가할 수 있습니다. 추가할 때는 근거(파일·줄)를 적습니다.

상태: `대기` · `진행` · `리뷰` · `완료` · `보류`

---

## P0 — 협업 기반

| ID | 작업 | 근거 | 제안 담당 | 상태 |
|---|---|---|---|---|
| R-01 | 공통 규칙·역할 문서 (AGENTS/CLAUDE/GEMINI.md, 이 폴더) | 세 AI가 같은 규칙을 읽어야 함 | Claude | 완료 |
| R-02 | `npm test` 스크립트 | 테스트 실행법이 TEST_REPORT.md 문장에만 있었음 | Claude | 완료 |
| R-03 | GitHub Actions CI로 PR마다 `npm test` 실행 | 어느 AI가 만든 변경이든 같은 기준으로 확인 | Claude | 완료 |
| R-04 | 전체 코드 감사 보고서 (중복, 죽은 코드, 파일 간 불일치, 위험 지점) | 감사 기록이 없음. 다음 작업들의 우선순위 근거 | Gemini ([#1](https://github.com/k74035/AI_Notion/issues/1)) → Claude 검증 ([#2](https://github.com/k74035/AI_Notion/issues/2)) | 완료 (보고서 [PR #6](https://github.com/k74035/AI_Notion/pull/6)), 지적 처리 진행 |

## 감사 지적 처리 현황

[Gemini 감사](audit/2026-12-20-gemini.md) A-01–A-25 가운데 Claude가 코드에서 검증한 항목입니다. 판정 근거는 [#2](https://github.com/k74035/AI_Notion/issues/2)에 있습니다.

| ID | 내용 | 판정 | 처리 |
|---|---|---|---|
| A-01 | 실패 표시만 남은 답변을 유효 본문으로 판정 | 확인 | [PR #7](https://github.com/k74035/AI_Notion/pull/7) 병합 |
| A-03 | 통신 오류 시 원격 미디어를 외부 링크로 강등 | 확인 | [PR #7](https://github.com/k74035/AI_Notion/pull/7) 병합 |
| A-02 | 복제 경로 누락 시 루트로 잘못 매핑 | 확인 (중간) | [PR #9](https://github.com/k74035/AI_Notion/pull/9) 병합 |
| A-06 | 진단 asset 번호가 0으로 기록 | 확인 (낮음) | [PR #9](https://github.com/k74035/AI_Notion/pull/9) 병합 |
| A-04 | 버전 문자열 하드코딩 4곳 | 확인 (중간) | 구현 대기 ([#3](https://github.com/k74035/AI_Notion/issues/3)) |
| A-09 | 주입 스크립트 목록 중복 | 확인 (중간) | 구현 대기 ([#3](https://github.com/k74035/AI_Notion/issues/3)) |
| A-10 | `CHAT_HOSTS` 중복 | 확인 (중간) | 구현 대기 ([#3](https://github.com/k74035/AI_Notion/issues/3)) |
| A-05 | 열 확인 GET 실패 시 "확인 불가" 안내 | 확인 (낮음, 중복 삽입 없음) | 보류 |
| A-11 | 생성 시각 대조 허용 범위 5초 | 실제 Notion 응답 확인 필요 | 보류 |
| A-12 | 차트 저장 시 원격 변경 시각 덮어쓰기 | 확인 | 후속 작업 |
| 나머지 | A-07, A-08, A-13–A-25 | 검증 전 | — |

## P1 — 구조 개선

| ID | 작업 | 근거 | 제안 담당 | 상태 |
|---|---|---|---|---|
| R-05 | **소스 사이트 어댑터 분리.** ChatGPT 셀렉터를 `content.js`에서 꺼내 `source-chatgpt.js` 같은 어댑터로 옮기고 공통 인터페이스(답변 찾기, 본문 영역, 툴바 위치) 정의 | `content.js` 7–31행에 ChatGPT 셀렉터가 하드코딩됨. 다른 사이트 지원의 전제 | Claude 설계 → GPT 구현 → Claude 리뷰 ([#2](https://github.com/k74035/AI_Notion/issues/2), [#3](https://github.com/k74035/AI_Notion/issues/3), [#4](https://github.com/k74035/AI_Notion/issues/4)) | 대기 |
| R-06 | `content.js`(약 2,200줄) 기능별 분할 | 가장 큰 파일, 작업 충돌 지점 | Claude 설계 → GPT 구현 | 대기 |
| R-07 | 버전 문자열 한 곳에서 관리 | 버전이 manifest, `content.js` 4곳, `notion-direct.js`, `notion-paste.js`, README에 흩어짐 (감사 A-04) | GPT | 진행 (A-04, [#3](https://github.com/k74035/AI_Notion/issues/3)) |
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
