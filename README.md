# ChatGPT to Notion Hybrid Copy

![Version](https://img.shields.io/badge/version-0.5.8-blue)
![Platform](https://img.shields.io/badge/platform-Chrome-green)
![Manifest](https://img.shields.io/badge/Manifest-V3-orange)
![Status](https://img.shields.io/badge/status-Beta-yellow)

**ChatGPT의 답변을 서식과 시각화 구조를 최대한 유지하면서 Notion으로 옮기는 Chrome 확장 프로그램입니다.**

[다운로드](https://github.com/k74035/AI_Notion/releases/latest) · [오류 제보](https://github.com/k74035/AI_Notion/issues)

---

## Overview

ChatGPT에서 생성된 답변을 Notion으로 복사할 때 수식, 이미지, 차트, 카드 및 복잡한 레이아웃이 손실되는 문제를 줄이기 위해 개발된 확장 프로그램입니다.

단순한 텍스트 복사를 넘어 원본 콘텐츠의 시각적 구조와 상호작용을 최대한 보존하는 것을 목표로 합니다.

학습 노트, 연구 자료, 기술 문서 및 업무 자료를 정리하는 데 활용할 수 있습니다.

### 사용 방법

**ChatGPT에서 N 버튼 클릭 → Notion에서 Ctrl+V**

별도의 Python 설치, 로컬 서버 또는 OpenAI API 키가 필요하지 않습니다.

---

## Features

| 콘텐츠 | 주요 기능 |
|---|---|
| 텍스트 | 제목, 목록, 강조 및 링크 보존 |
| 수식 | 인라인 및 블록 수학 수식 지원 |
| 표 | 편집 가능한 Notion 표로 변환 |
| 코드 | 언어, 코드 본문 및 들여쓰기 보존 |
| 이미지 | 이미지, 캡션 및 배치 복원 |
| 플로우차트 | 연결 구조 및 디자인 보존 |
| 카드 | 카드형 레이아웃 복원 및 지원 항목 편집 |
| 차트 | 데이터 추출, Hover, Tooltip 및 편집 |
| Interactive Plot | 지원되는 함수 및 입력값 기반 그래프 갱신 |
| 체크리스트 | 체크 상태 및 진행률 표시 |
| 입력 폼 | 지원되는 입력 요소 및 선택 기능 복원 |
| 대용량 콘텐츠 | 자동 분할 및 순차 전송 |
| 오류 진단 | 미리보기, 실패 항목 확인 및 재시도 |

콘텐츠의 종류와 원본 데이터 확보 여부에 따라 지원 범위가 달라질 수 있습니다.

---

## Requirements

- Google Chrome 데스크톱 브라우저
- ChatGPT 계정
- Notion 계정
- Notion 개인 액세스 토큰(PAT)

현재 GitHub를 통해 배포하고 있으며 Chrome 웹 스토어 등록 전 개발 버전입니다.

---

## Installation

### 1. 확장 프로그램 다운로드

[최신 버전 다운로드](https://github.com/k74035/AI_Notion/releases/latest)

Release 페이지 하단의 Assets에서 `notion-hybrid-copy` 설치용 ZIP 파일을 다운로드합니다.

Source code (zip)이 아닌 별도로 제공되는 설치용 ZIP을 다운로드하세요.

### 2. 압축 해제

다운로드한 ZIP 파일을 원하는 위치에 압축 해제합니다.

압축 해제된 파일 내부에서 `extension` 폴더를 확인합니다.

### 3. Chrome 확장 프로그램 설치

1. Chrome 주소창에 `chrome://extensions`를 입력합니다.
2. 우측 상단의 개발자 모드(Developer mode)를 활성화합니다.
3. 압축해제된 확장 프로그램을 로드합니다(Load unpacked)를 클릭합니다.
4. 압축을 해제한 파일 내부의 `extension` 폴더를 선택합니다.
5. ChatGPT to Notion Hybrid Copy가 확장 프로그램 목록에 추가되었는지 확인합니다.

반드시 `manifest.json` 파일이 포함된 폴더를 선택해야 합니다.

설치 후 해당 폴더를 삭제하거나 이동하지 마세요.

### 4. 확장 프로그램 고정

Chrome 우측 상단의 확장 프로그램 메뉴에서 ChatGPT to Notion Hybrid Copy를 고정합니다.

---

## Notion API Setup

최초 사용 시 Notion 개인 액세스 토큰(Personal Access Token)을 등록해야 합니다.

### 1. Notion Developer Portal 접속

[Notion Developer Portal](https://app.notion.com/developers)에 접속하여 로그인합니다.

Personal access tokens 메뉴로 이동합니다.

### 2. 토큰 생성

1. New token을 클릭합니다.
2. 토큰 이름을 입력합니다.
   - 예시: ChatGPT to Notion
3. 사용할 Notion 워크스페이스를 선택합니다.
4. Capabilities에서 Notion API를 활성화합니다.
5. 토큰의 만료 기간을 선택합니다.
6. Create token을 클릭합니다.
7. 생성된 토큰을 복사하여 안전하게 보관합니다.

토큰 생성 권한은 Notion 워크스페이스의 요금제와 관리자 설정에 따라 달라질 수 있습니다.

[Notion 공식 토큰 발급 안내](https://developers.notion.com/guides/connections-and-tokens/personal-access-tokens)

### 3. 확장 프로그램에 토큰 등록

1. Chrome에 설치된 확장 프로그램의 설정 화면을 엽니다.
2. 발급받은 Notion API 토큰을 입력합니다.
3. 설정을 저장합니다.
4. ChatGPT 및 Notion 웹페이지를 새로고침합니다.

개인 액세스 토큰은 해당 워크스페이스에서 사용자가 가진 기존 페이지 접근 권한을 사용합니다.

따라서 개인 액세스 토큰을 사용하는 경우 별도의 페이지 연결 작업은 필요하지 않습니다.

---

## Usage

### 기본 복사

1. ChatGPT 웹페이지에서 복사할 답변을 선택합니다.
2. 답변 하단의 N 버튼을 클릭합니다.
3. 콘텐츠 준비가 완료될 때까지 확인합니다.
4. Notion 웹페이지로 이동합니다.
5. 원하는 삽입 위치에 커서를 둡니다.
6. Ctrl+V를 누릅니다.

긴 답변도 가능한 범위에서 자동으로 분할하여 전송합니다.

### 미리보기 및 오류 진단

Shift+N으로 복사 미리보기를 열 수 있습니다.

- 준비된 콘텐츠 확인
- 이미지 및 시각화 처리 상태 확인
- 실패 항목 재시도
- 진단 결과 복사
- 진단 JSON 저장

외부 이미지 접근에 실패하는 경우 확장 프로그램 설정에서 필요한 이미지 사이트의 접근 권한을 확인하세요.

---

## Interactive Visualization

### Interactive Charts

지원되는 차트에서는 다음 기능을 사용할 수 있습니다.

- Hover 및 Tooltip
- 차트 데이터 확인 및 수정
- 데이터 변경에 따른 그래프 갱신
- 원본 데이터 복원

### Interactive Plots

원본 계산 관계를 확인할 수 있는 시각화는 슬라이더 및 입력값 변경에 따른 계산과 그래프 갱신을 지원합니다.

### Editable Cards

지원되는 카드형 콘텐츠는 다음 항목을 편집할 수 있습니다.

- 제목 및 설명
- 수치 및 단위
- 보조 정보
- 단계 추가 및 삭제
- 단계 순서 변경

### Notion에 변경 사항 저장

Notion HTML 블록 내부에서 직접 조작할 수 없는 경우 확장 프로그램의 차트 조작 또는 컴포넌트 조작 기능을 사용합니다.

지원되는 차트 및 카드는 편집 화면에서 Notion에 저장을 선택하여 기존 블록을 갱신할 수 있습니다.

---

## How It Works

1. ChatGPT 답변의 콘텐츠 및 시각화 구조를 분석합니다.
2. 텍스트, 표, 수식, 코드 및 이미지 등을 유형별로 분류합니다.
3. 일반 문서 콘텐츠는 편집 가능한 Notion 블록으로 변환합니다.
4. 복잡한 시각화는 HTML, CSS, SVG 및 구조화된 데이터로 복원합니다.
5. 준비된 콘텐츠를 검증하고 Notion API를 통해 전송합니다.

Chrome 확장 프로그램을 기반으로 동작하며 별도의 로컬 서버를 실행할 필요가 없습니다.

---

## Update

1. 최신 Release에서 ZIP 파일을 다운로드합니다.
2. 기존에 설치한 extension 폴더의 파일을 최신 버전으로 교체합니다.
3. Chrome에서 `chrome://extensions`에 접속합니다.
4. 해당 확장 프로그램의 새로고침 버튼을 클릭합니다.
5. ChatGPT 및 Notion 페이지를 새로고침합니다.

기존 설치 폴더를 유지하면 저장된 연결 정보를 계속 사용할 수 있습니다.

이미 Notion에 복사한 콘텐츠에는 새 변환 기능이 자동으로 적용되지 않으므로 필요한 경우 다시 복사하세요.

[최신 Release 확인](https://github.com/k74035/AI_Notion/releases/latest)

---

## Troubleshooting

| 문제 | 해결 방법 |
|---|---|
| 확장 프로그램 설치 실패 | manifest.json이 포함된 폴더를 선택했는지 확인 |
| N 버튼이 표시되지 않음 | 확장 프로그램 활성화 후 ChatGPT 새로고침 |
| Notion 인증 실패 | API 토큰, 만료 기간 및 권한 확인 |
| 붙여넣기 실패 | Notion 웹페이지 및 편집 권한 확인 |
| 이미지 누락 | 외부 이미지 접근 권한 확인 |
| 차트 조작 불가 | 차트 조작 또는 컴포넌트 조작 사용 |
| 시각화 준비 실패 | Shift+N 미리보기에서 확인 및 재시도 |
| 전송 결과 불확실 | 실제 삽입 여부를 확인한 후 재시도 |
| 업데이트 후 오류 | 확장 프로그램 및 웹페이지 새로고침 |

---

## Security & Privacy

- 본인의 Notion API 토큰만 사용하세요.
- API 토큰을 다른 사람에게 공유하지 마세요.
- API 토큰을 GitHub 및 공개 게시물에 업로드하지 마세요.
- 토큰이 노출된 경우 즉시 폐기하고 재발급하세요.
- 개인 액세스 토큰은 사용자의 기존 Notion 접근 권한을 사용하므로 안전하게 관리해야 합니다.
- 외부 이미지 접근 권한은 필요한 사이트에 대해서만 허용하세요.

오류 제보 및 진단 정보 공유 시 인증 정보와 개인 정보를 반드시 제거하세요.

---

## Limitations

현재 프로그램은 지속적으로 개발 및 검증 중인 Beta 버전입니다.

- 모든 종류의 차트와 인터랙티브 콘텐츠를 완벽하게 지원하지는 않습니다.
- 원본 계산식이나 데이터를 확보할 수 없는 시각화는 제한적으로 복원됩니다.
- 그래프 좌표에서 환산한 데이터는 정확한 원본 데이터와 구분하여 표시합니다.
- 일부 이미지 및 복잡한 레이아웃은 원본과 다르게 표시될 수 있습니다.
- Notion의 HTML 실행 정책에 따라 확장 프로그램의 별도 조작 기능이 필요할 수 있습니다.
- ChatGPT와 Notion의 웹페이지 구조 변경에 따라 호환성 문제가 발생할 수 있습니다.

중요한 문서에 적용하기 전에 테스트 페이지에서 먼저 확인하는 것을 권장합니다.

---

## Feedback & Contributions

오류 제보, 기능 개선 및 새로운 기능에 관한 의견을 환영합니다.

[GitHub Issues](https://github.com/k74035/AI_Notion/issues)

개발 참여 규칙과 AI(Claude·GPT·Gemini) 협업 절차는 [AGENTS.md](AGENTS.md)와 [협업 절차](docs/collab/WORKFLOW.md)에 있습니다. [GitHub 작업 이슈](https://github.com/k74035/AI_Notion/issues)에서 진행 상태를 확인하고 [인수인계 작업 보드](docs/collab/HANDOFF.md)에서 각 담당의 작업과 검증 기록을 확인할 수 있습니다.

오류 제보 시 다음 정보를 함께 제공해 주세요.

- 확장 프로그램 버전
- Chrome 버전
- 오류 발생 상황 및 재현 방법
- 스크린샷
- 진단 JSON

---

## Development Status

- Current Version: v0.5.8
- Platform: Google Chrome
- Extension Manifest: V3
- Release Status: Beta

[Release History](https://github.com/k74035/AI_Notion/releases)

---

본 프로젝트는 OpenAI 및 Notion과 공식적으로 제휴하지 않은 독립적인 개발 프로젝트입니다.
