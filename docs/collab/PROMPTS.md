# 웹 채팅용 프롬프트 템플릿

ChatGPT·Gemini를 웹 채팅으로 쓸 때 복사해서 씁니다. `{ }` 부분을 채우세요. CLI 에이전트는 AGENTS.md를 자동으로 읽으므로 이 템플릿이 필요 없습니다.

**붙여 넣기 전에 확인:** Notion 토큰, 서명된 이미지 URL, 개인 대화 내용을 지웁니다.

---

## 현재 GitHub 작업을 이어받을 때

- **Gemini:** [#1](https://github.com/k74035/AI_Notion/issues/1)과 `AGENTS.md`를 읽고 지정된 v0.5.8 커밋을 감사해 줘. 발견 사항 ID·파일·줄·심각도·재현 조건이 있는 Markdown 보고서를 작성해 이슈에 연결해 줘.
- **Claude (감사 검증):** [#2](https://github.com/k74035/AI_Notion/issues/2)와 #1의 보고서를 읽고 코드에서 지적을 검증해 줘. 확인된 항목의 우선순위와 GPT의 작업 기준 SHA·변경 범위·완료 기준을 기록해 줘.
- **GPT:** [#3](https://github.com/k74035/AI_Notion/issues/3)를 읽고 #2에서 확정한 변경 범위를 구현해 줘. 테스트를 검증하고 PR에 이슈·감사 ID·기준 SHA·결과·미검증 항목을 기록해 줘.
- **Claude (교차 리뷰):** [#4](https://github.com/k74035/AI_Notion/issues/4)에서 연결된 GPT PR의 최신 커밋을 검토해 줘. 지적과 테스트 결과 및 병합 판단에 필요한 사항을 PR에 남겨 줘.

## 1. 프로젝트 소개 (대화를 시작할 때 한 번)

```text
너는 Chrome 확장 프로그램 "ChatGPT to Notion Hybrid Copy"(Manifest V3, v0.5.8) 개발에
Claude·GPT·Gemini 세 AI와 함께 참여한다. 너의 역할은 {구현 / 감사·리뷰 / 조사}이다.

프로젝트 규칙:
- 빌드 도구와 npm 의존성이 없다. extension/ 폴더가 그대로 배포된다.
- 각 파일은 IIFE와 globalThis.nhc* / notionHybrid* 전역으로 기능을 노출한다. ES 모듈을 새로 쓰지 않는다.
- 원본 데이터를 확인할 수 없으면 추측해서 복원하지 않는다.
- Notion 전송 결과가 모호하면 재전송하지 않는다 (중복 방지가 최우선).
- extension/vendor/는 수정하지 않는다.
- 사용자에게 보이는 문구는 한국어로 쓴다.

아래에 AGENTS.md 전문을 붙인다.
{AGENTS.md 내용}
```

## 2. 구현 요청 (주로 GPT)

```text
작업: {T-00X 제목}
완료 기준:
- {기준 1}
- {기준 2}

관련 파일 (전문):
--- extension/{파일명} ---
{내용}

요청:
1. 바꿀 부분을 unified diff 형식으로 줘.
2. node:test로 돌릴 테스트를 tests/{파일}.mjs에 추가하는 diff도 줘. 기존 tests/data.mjs처럼 vm.runInContext로 파일을 불러오는 방식을 따른다.
3. 확신이 없는 부분과 실제 브라우저에서 확인해야 하는 부분을 따로 적어.
```

## 3. 리뷰 요청 (주로 Gemini, 또는 구현하지 않은 쪽)

```text
아래 diff를 리뷰해 줘. 작성자는 {Claude / GPT / Gemini}이다.

확인할 것:
1. 버그: 잘못된 조건, 경계값, null 처리, 비동기 순서
2. 중복 전송 위험: Notion API 재시도나 기록(journal) 로직을 우회하는지
3. manifest.json 로드 순서와 전역 이름 충돌
4. 원본 데이터 없이 추측해서 복원하는 코드가 생겼는지
5. 테스트가 변경을 실제로 검증하는지

각 지적은 "파일:줄 — 문제 — 실패하는 상황 — 고치는 방법" 형식으로, 심각한 순서대로 써 줘.
확실하지 않으면 "추정"이라고 표시해.

{diff}
```

## 4. 전체 코드 감사 (Gemini, 큰 컨텍스트)

**권장:** 아래 템플릿 대신 `node scripts/audit-bundle.mjs audit-bundle.md`로 요청문과 줄 번호가 붙은 소스 전체를 파일 하나로 만들어 첨부하세요. 자세한 방법은 [audit/README.md](audit/README.md)에 있습니다.

```text
아래는 extension/ 폴더 전체(vendor 제외)다. 감사 보고서를 써 줘.

1. 파일 사이 불일치: 같은 기능을 다르게 구현한 곳, 서로 다른 셀렉터·상수
2. 죽은 코드: 어디서도 부르지 않는 함수와 전역
3. ChatGPT DOM에 묶인 부분 목록 (나중에 사이트 어댑터로 분리할 대상)
4. 위험 지점: 예외를 삼키는 곳, 타임아웃 없는 대기, 권한 관련 코드
5. 분할 제안: content.js를 어떤 단위로 나눌지

각 항목에 파일명과 줄 번호를 붙여. 결과는 docs/collab/audit/YYYY-MM-DD-gemini.md로 저장할 Markdown 형식으로 줘.

{파일 전문들}
```

## 5. 테스트 답변 생성 (ChatGPT에서)

확장 프로그램의 입력이 될 시험 답변을 ChatGPT에서 직접 만듭니다.

```text
Notion 복사 도구를 시험하려고 한다. 다음 요소를 모두 포함한 답변을 하나 만들어 줘:
- {예: 막대·선·원형 차트 각 1개 (데이터 라벨 포함)}
- {예: 슬라이더로 계수를 바꾸는 인터랙티브 그래프}
- {예: KPI 카드 3개와 체크리스트}
- 인라인 수식과 블록 수식, 3열 표, Python 코드 블록
```

답변이 나오면 확장으로 Notion에 복사해 보고, 실패하면 Shift+N 미리보기의 진단 JSON을 저장해 HANDOFF.md에 첨부합니다 (개인 정보 제거 후).
