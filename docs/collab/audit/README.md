# 감사 보고서

코드 감사 결과를 `YYYY-MM-DD-<작성자>.md` 이름으로 저장합니다.

## 기존 감사 (T-002, 완료)

- [2026-12-20-gemini.md](2026-12-20-gemini.md): 3-AI 협업 기간에 Gemini가 작성한 보고서입니다. 지적 A-01–A-25를 포함합니다.
- 기준 커밋은 `efb86b13d750c43217028c1f02fa37afa6ce3e4d` (v0.5.8)입니다 ([이슈 #1](https://github.com/k74035/AI_Notion/issues/1)).
- 지적별 판정과 처리 현황은 [#2](https://github.com/k74035/AI_Notion/issues/2)와 [ROADMAP](../ROADMAP.md#감사-지적-처리-현황)에 있습니다. 남은 지적은 Claude가 코드에서 검증한 뒤 확인된 것만 구현합니다.

## 감사 묶음 만들기

```bash
node scripts/audit-bundle.mjs audit-bundle.md
```

`audit-bundle.md`에는 감사 요청문, 파일 목록, 줄 번호가 붙은 `extension/` 전체 소스(vendor 제외)와 단위 테스트가 들어갑니다. 이 파일은 커밋하지 않습니다 (`.gitignore`).

## 지적 처리 절차

1. 각 지적을 현재 코드에서 확인하고 확인됨 / 틀림 / 실행 확인 필요로 표시합니다. 검증한 코드 기준 SHA와 파일·줄을 함께 적습니다.
2. 확인된 지적만 ROADMAP.md와 GitHub 작업 이슈에 옮기고, 작업 범위와 완료 기준을 적습니다.
