# 감사 보고서

에이전트가 쓴 코드 감사 결과를 `YYYY-MM-DD-<담당>.md` 이름으로 저장합니다 (예: `2026-12-20-gemini.md`).

## 현재 감사 (T-002)

- [GitHub 이슈 #1](https://github.com/k74035/AI_Notion/issues/1)의 기준 커밋은 `efb86b13d750c43217028c1f02fa37afa6ce3e4d` (v0.5.8)입니다.
- 보고서의 기준 커밋 필드에 전체 SHA를 함께 기록합니다. 현재 감사 준비 스크립트가 축약 SHA를 출력하면 전체 SHA를 이슈에서 확인합니다.
- 감사 보고서를 받은 후 [#2](https://github.com/k74035/AI_Notion/issues/2)에서 Claude가 검증하고 GPT에게 확정된 작업을 전달합니다.

## 감사 요청 만들기

```bash
node scripts/audit-bundle.mjs audit-bundle.md
```

`audit-bundle.md`에는 감사 요청문, 파일 목록, 줄 번호가 붙은 `extension/` 전체 소스(vendor 제외)와 단위 테스트가 들어갑니다. 이 파일은 커밋하지 않습니다 (`.gitignore`).

- **Gemini 웹:** `audit-bundle.md`를 첨부하고 "첨부한 문서의 요청대로 감사 보고서를 써 줘"라고 보냅니다.
- **Gemini CLI:** 저장소 루트에서 "HANDOFF.md의 T-002를 진행해. 요청문은 `node scripts/audit-bundle.mjs`가 만드는 audit-bundle.md 앞부분을 따라."라고 지시합니다.

## 보고서를 받은 뒤

1. 보고서를 이 폴더에 저장한 PR을 열고 #1에 연결합니다. 웹 Gemini라면 보고서를 #1 댓글 또는 파일로 전달하고 접근 가능한 에이전트가 저장합니다.
2. 다른 에이전트(기본: Claude)가 각 지적을 코드에서 확인하고, 확인됨/틀림/실행 확인 필요로 표시합니다.
3. 확인된 지적만 ROADMAP.md와 GitHub 작업 이슈에 옮깁니다. 검증에 사용한 코드 기준 SHA와 GPT가 작업할 기준 SHA, 파일 범위, 완료 기준을 [#2](https://github.com/k74035/AI_Notion/issues/2)에 기록합니다.
