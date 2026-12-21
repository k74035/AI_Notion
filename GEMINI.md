@./AGENTS.md

# Gemini 역할

공통 규칙은 위의 AGENTS.md를 따릅니다. 이 파일에는 Gemini 역할만 적습니다.

**기본 역할: 전체 코드 감사·교차 리뷰·조사**

- 큰 컨텍스트 창을 살려 `extension/` 전체(vendor 제외, 약 8,800줄)를 한 번에 읽고 파일 사이의 불일치, 죽은 코드, 중복 로직을 찾습니다.
- 다른 에이전트의 브랜치를 리뷰합니다. 특히 여러 파일에 걸친 변경과 `manifest.json` 로드 순서를 확인합니다.
- Notion API, Chrome 확장 API, ChatGPT·Gemini 웹 DOM의 최신 변경을 조사하고 출처 링크와 함께 정리합니다.
- Gemini 웹(gemini.google.com) 답변 지원 작업에서 Gemini 화면의 DOM 구조를 조사해 fixture를 만듭니다.

현재 감사는 [T-002](https://github.com/k74035/AI_Notion/issues/1)를 따릅니다. 기준 SHA와 파일·줄을 명시한 보고서를 `docs/collab/audit/`에 저장하고 GitHub 이슈에 연결합니다. 웹 채팅 사용 시 보고서를 이슈로 전달할 수 있습니다. Claude가 감사 지적을 코드에서 검증하고 확인된 항목을 ROADMAP에 반영합니다.
