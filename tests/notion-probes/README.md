# Notion HTML 실행 확인

테스트용 Notion 페이지에서 01~06 HTML을 각각 새 HTML 블록에 추가합니다. 공식 API로 확인하는 경우 각 파일을 **text/html**로 업로드하고 **embed.file_upload**에 업로드 ID를 연결합니다. 확장 프로그램과 같은 API 버전은 **2026-12-01**입니다.

각 블록에서 Interact를 끈 상태와 켠 상태를 나누어 아래 항목을 각각 수행합니다. 초기화 메시지와 출력값을 함께 기록하면 초기화 실패와 입력 전달 실패를 구분할 수 있습니다.

| 파일 | 실행 확인 |
| --- | --- |
| 01-display.html | 색상 사각형 위에 SVG OK가 보입니다. |
| 02-click.html | JS 초기화 완료가 표시되고 증가 버튼을 두 번 누르면 2가 보입니다. |
| 03-hover.html | 파란 원에 마우스를 올리거나 키보드로 초점을 주면 1단계 · 295.15 K가 보입니다. |
| 04-echarts-hover.html | ECharts 초기화 완료가 표시되고 1단계 데이터점에서 325.4 K가 보입니다. |
| 05-slider.html | a를 2에서 3으로 바꾸면 f(2)가 8에서 12가 되고 그래프가 변합니다. |
| 06-edit.html | 카드 제목을 바꾸고 값 확인을 누르면 그 값이 JSON으로 표시됩니다. |
| 07-replace.html | 01번 블록을 업데이트할 때 사용합니다. 파일을 새로 업로드하고 기존 ID를 그대로 사용해 PATCH한 뒤 새 제목이 보이는지 확인합니다. |

Interact를 켜도 반응하지 않으면 **초기화 완료** 표시 여부, 콘솔의 CSP 및 JavaScript 오류, 개발자 도구의 iframe 크기와 포인터 이벤트 전달을 확인합니다. ECharts 파일은 네트워크 없이 실행되며 Apache ECharts 6.0.0의 배포 빌드를 포함합니다. 면책과 저작권 고지는 같은 폴더에 있습니다.

카드 저장은 확장 프로그램으로 복사한 HTML 블록을 대상으로 별도로 확인합니다. **카드 편집**에서 값을 바꾸고 JSON 파일을 저장합니다. 확장 설정에서 같은 블록을 선택한 뒤 JSON을 불러오고 **Notion에 저장**을 누릅니다. Notion 페이지를 새로고침해 변경값과 블록 ID를 확인합니다.

- [Notion HTML 블록 규격](https://developers.notion.com/reference/block#html-blocks)
- [Notion 블록 수정 API](https://developers.notion.com/reference/update-a-block)
- [Apache ECharts 공식 사용 문서](https://echarts.apache.org/handbook/en/get-started/)
