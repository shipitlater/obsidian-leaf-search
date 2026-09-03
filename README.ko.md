# LeafSearch

[English](README.md) | 한국어

LeafSearch는 Obsidian을 위한 가벼운 탐색기입니다. 파일, 폴더, 열린 탭 탐색을 하나의 빠른 검색 모달로 통합하며, 통합 검색에서는 검색어와 일치하는 열린 탭에 우선순위를 부여합니다. 폴더 검색에서는 선택한 폴더를 File Explorer에서 바로 찾아 표시합니다. 모든 검색과 인덱싱은 로컬에서만 수행되며 네트워크를 사용하지 않습니다.

## 주요 기능

검색 모달에서는 데스크톱에서 `Tab` 키로, 모바일에서는 `파일`/`폴더` segmented control로 통합 검색과 폴더 검색 모드를 전환할 수 있으며, 설정에서 기본 모드를 지정할 수 있습니다.

- **통합 검색**: 파일명, frontmatter `title`과 `aliases`, 헤딩, 경로, 본문을 대상으로 Markdown 문서를 검색합니다. 매칭된 frontmatter 값은 결과 컨텍스트에 표시합니다. 검색어가 비어 있으면 최근에 연 파일을 보여줍니다.
- **폴더 검색**: 볼트의 폴더를 검색하고, 선택한 폴더를 File Explorer에서 펼쳐 화면 중앙으로 이동한 뒤 선택합니다.
- **열린 탭 전환**: 현재 열려 있는 Markdown 탭만 검색합니다. 같은 파일이 여러 탭에 열려 있으면 각 탭이 별도 결과로 표시되며, 빈 검색어로 열면 최근 사용 순으로 정렬됩니다.
- **한글 입력(IME) 지원**: 한글 조합 중에도 검색과 키보드 내비게이션이 안정적으로 동작합니다.

플러그인이 제공하는 커맨드는 다음과 같습니다. 기본 단축키는 없으며, 원하는 키를 직접 지정할 수 있습니다.

| 커맨드 | 설명 |
|---|---|
| `LeafSearch: Open` | 기본 검색 모드로 검색 모달을 엽니다 |
| `LeafSearch: Open alternate mode` | 기본 검색 모드가 아닌 다른 모드로 검색 모달을 엽니다 |
| `LeafSearch: Switch tab` | 열린 Markdown 탭만 검색하는 모달을 엽니다 |
| `LeafSearch: Reveal active file in center of explorer` | 활성 파일을 File Explorer 화면 중앙에 표시합니다 |

## 수동 설치

1. [릴리스 페이지](https://github.com/shipitlater/obsidian-leaf-search/releases)에서 최신 릴리스의 `main.js`, `manifest.json`, `styles.css` 세 개의 파일을 내려받습니다.
2. 볼트 아래 `<볼트>/.obsidian/plugins/leaf-search` 디렉토리를 생성하고 받은 파일을 모두 복사합니다.
3. Obsidian 설정의 커뮤니티 플러그인 메뉴에서 LeafSearch를 활성화합니다.

## 개발 및 기여

Node.js와 npm이 설치되어 있다면 의존성을 설치한 뒤 워치 모드로 개발 빌드를 시작할 수 있습니다.

```bash
npm install
npm run dev
```

주요 npm 스크립트는 다음과 같습니다.

| 스크립트 | 설명 |
|---|---|
| `npm run build` | 프로덕션 빌드 (`dist/main.js` 생성) |
| `npm run dev` | 변경 사항을 감시하는 워치 빌드 |
| `npm run lint` | ESLint 코드 검사 |
| `npm run test:run` | Vitest 전체 테스트 실행 |

버그 리포트와 기능 제안은 [Issues](https://github.com/shipitlater/obsidian-leaf-search/issues)에 남겨 주세요. 코드 기여는 저장소를 포크한 뒤 Pull Request로 제안해 주시면 됩니다. Pull Request를 보내기 전에는 lint와 test가 통과하는지 확인 부탁드립니다.

## 라이선스

이 프로젝트는 [MIT](LICENSE) 라이선스로 배포됩니다.
