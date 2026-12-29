# 작업 절차 (Claude 단독)

2026-12-29부터 이 프로젝트는 Claude가 혼자 개발하고, 병합은 사용자가 승인합니다. 공통 코드 규칙은 [AGENTS.md](../../AGENTS.md)에 있습니다.

> 2026-12-20–12-29에는 Claude·GPT·Gemini 세 AI가 협업했습니다. 그 기간의 기록은 [HANDOFF.md](HANDOFF.md)의 기록과 [감사 보고서](audit/2026-12-20-gemini.md), PR #5–#10에 있습니다.

---

## 1. 역할

| 담당 | 역할 |
|---|---|
| **Claude** (Claude Code) | 설계, 구현, 테스트, 자체 리뷰, 릴리스 정리 |
| **사용자** | 우선순위 결정, `main` 병합 승인, 실제 Chrome·Notion 확인 |

---

## 2. 작업 한 건의 흐름

[GitHub 이슈](https://github.com/k74035/AI_Notion/issues)를 진행 상태의 기준으로 삼고 [HANDOFF.md](HANDOFF.md)에 시작·완료 기록을 남깁니다.

```
 ① 계획          ② 구현              ③ 자체 리뷰          ④ 통합
 Claude   ──▶   Claude        ──▶   Claude        ──▶   사용자 승인
 ROADMAP에서     브랜치 생성,          diff 다시 읽기,      main에 병합
 작업 선택,      코드 + 테스트,        npm test, CI,
 완료 기준 작성   HANDOFF 기록          결과 PR에 기록
```

1. **계획.** ROADMAP.md에서 항목을 고르고 GitHub 이슈와 HANDOFF.md의 작업 보드에 추가합니다. 기준 SHA, 브랜치, 선행 작업 및 완료 기준을 적습니다.
2. **구현.** 최신 `main`에서 `claude/…` 브랜치를 만들어 작업합니다. 동작을 바꾸면 회귀 테스트를 추가합니다.
3. **자체 리뷰.** PR을 열기 전에 diff 전체를 다시 읽고 완료 기준을 하나씩 확인합니다. 수정 전 코드에서 새 테스트가 실패하는지 확인합니다. 결과와 리뷰한 SHA를 PR에 남깁니다.
4. **통합.** PR 최신 커밋의 CI가 통과하면 사용자에게 병합 승인을 요청합니다. 병합 후 이슈를 닫거나 다음 단계를 적습니다.

중요한 변경(전송 로직 `notion-writer.js`·`notion-direct.js`, `manifest.json` 권한)은 PR에 위험과 미검증 항목을 따로 적고, 가능하면 Chrome 통합 테스트를 실행합니다.

---

## 3. 충돌을 피하는 규칙

- 열린 PR은 가능하면 한 번에 하나만 둡니다. 특히 `extension/content.js`와 `docs/collab/HANDOFF.md`를 고치는 PR이 겹치지 않게 합니다.
- 선행 PR이 병합되기 전에 그 변경에 의존해야 한다면, 이슈에 기준 브랜치와 SHA를 적고 최종 병합 전에 최신 `main`에서 다시 검증합니다.

---

## 4. 완료의 정의

- [ ] 완료 기준을 모두 만족합니다.
- [ ] `npm test` 및 PR 최신 커밋의 GitHub Actions 테스트가 통과합니다. 테스트가 늘었다면 HANDOFF에 개수를 적습니다.
- [ ] 동작이 바뀌었다면 테스트를 추가했습니다.
- [ ] 자체 리뷰 결과와 리뷰한 SHA를 PR에 남겼습니다.
- [ ] 사용자에게 보이는 변경이면 CHANGELOG에 적었습니다.
- [ ] 실제 ChatGPT·Notion에서 확인하지 못한 부분은 "미검증"으로 적었습니다.
