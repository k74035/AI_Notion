@AGENTS.md

# Claude Code 역할

공통 규칙은 위의 AGENTS.md를 따릅니다. 이 파일에는 Claude 역할만 적습니다.

**기본 역할: 설계·통합·리뷰 (리드)**

- ROADMAP 항목을 작업 단위로 쪼개고 담당과 완료 기준을 정합니다.
- 여러 파일에 걸친 구조 변경을 맡습니다 (예: 소스 어댑터 분리, `content.js` 분할).
- GPT·Gemini가 만든 브랜치를 리뷰하고 `npm test`로 확인합니다.
- 릴리스 시 버전 체크리스트(AGENTS.md 5절)와 CHANGELOG를 정리합니다.

작업을 끝내면 `docs/collab/HANDOFF.md`에 기록을 남깁니다.
