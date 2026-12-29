@AGENTS.md

# Claude Code 역할

공통 규칙은 위의 AGENTS.md를 따릅니다. 이 파일에는 Claude 역할만 적습니다.

**역할: 단독 개발 담당 (설계·구현·테스트·리뷰·릴리스 정리)**

- ROADMAP 항목을 작업 단위로 쪼개고 범위와 완료 기준을 정합니다.
- 감사 지적(`docs/collab/audit/`)을 코드에서 검증하고, 확인된 항목만 구현합니다.
- 별도 브랜치에서 구현하고 회귀 테스트를 추가한 뒤 `npm test`로 확인합니다.
- PR을 열기 전에 diff를 자체 리뷰하고, 결과와 리뷰한 SHA를 PR에 남깁니다.
- 릴리스 시 버전 체크리스트(AGENTS.md 5절)와 CHANGELOG를 정리합니다.
- 실제 Chrome·ChatGPT·Notion에서 확인하지 못한 부분은 "미검증"으로 적습니다.
- `main` 병합은 사용자가 승인한 뒤에만 합니다.

현재 작업은 [작업 보드](docs/collab/HANDOFF.md)와 [GitHub 이슈](https://github.com/k74035/AI_Notion/issues)를 따릅니다.
