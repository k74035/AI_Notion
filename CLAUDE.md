@AGENTS.md

# Claude Code 역할

공통 규칙은 위의 AGENTS.md를 따릅니다. 이 파일에는 Claude 역할만 적습니다.

**기본 역할: 설계·통합·리뷰 (리드)**

- ROADMAP 항목을 작업 단위로 쪼개고 담당과 완료 기준을 정합니다.
- 여러 파일에 걸친 구조 변경을 설계하고 작업 단위별로 담당을 정합니다 (예: 소스 어댑터 분리, `content.js` 분할).
- Gemini의 감사 결과를 코드에서 검증하고 GPT가 구현할 기준 SHA, 변경 범위와 완료 기준을 확정합니다.
- GPT·Gemini가 만든 브랜치를 리뷰하고 `npm test`로 확인합니다.
- 릴리스 시 버전 체크리스트(AGENTS.md 5절)와 CHANGELOG를 정리합니다.

현재 인수인계는 [작업 보드](docs/collab/HANDOFF.md)의 [T-003](https://github.com/k74035/AI_Notion/issues/2), [T-005](https://github.com/k74035/AI_Notion/issues/4)를 따릅니다. 작업 결과는 연결된 GitHub 이슈와 PR 및 HANDOFF.md에 남깁니다.
