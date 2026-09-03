import type { TranslationSchema } from "../i18nTypes";

export const ko: TranslationSchema = {
  settings: {
    language: {
      name: "언어 (Language)",
      desc: "LeafSearch의 표시 언어를 선택합니다.",
      options: {
        auto: "Obsidian 언어 설정 따름 (자동)",
        en: "English",
        ko: "한국어",
      },
    },
    defaultSearchMode: {
      name: "기본 검색 모드 (Default search mode)",
      desc: "LeafSearch 실행 시 기본으로 열릴 검색 모드를 선택합니다.",
      options: {
        unified: "파일 검색 (Notes & Open Tabs)",
        folder: "폴더 검색 (Folders)",
      },
    },
    revealInExplorerOnOpen: {
      name: "선택한 파일 탐색기에서 보기 (Reveal selected file in explorer on open)",
      desc: "검색 결과에서 파일을 열 때 File Explorer에서 해당 파일의 위치를 표시하고 중앙에 스크롤합니다.",
    },
  },
  commands: {
    open: "열기",
    openAlternate: "대체 모드로 열기",
    switchTab: "탭 전환",
    revealActiveFile: "활성 파일을 탐색기 중앙에 표시",
  },
  modal: {
    frontmatter: {
      title: "제목",
      alias: "별칭",
    },
    placeholders: {
      unified: "파일 및 열린 탭 검색...",
      folder: "폴더 검색...",
      tabs: "열린 탭 검색...",
    },
    modeSwitch: {
      label: "검색 모드",
      files: "파일",
      folders: "폴더",
    },
    clear: "검색어 삭제",
    status: {
      failed: "인덱스 생성에 실패했습니다. 플러그인을 다시 로드해주세요.",
      indexing: "문서를 인덱싱하는 중입니다...",
      emptyTabs: "일치하는 열린 탭이 없습니다.",
      emptyUnified: "일치하는 문서 또는 열린 탭이 없습니다.",
      emptyFolders: "일치하는 폴더가 없습니다.",
      idleTabs: "열린 탭 전환 모드입니다.",
      idleUnified: "파일 및 열린 탭 검색 모드입니다. (폴더를 검색하려면 Tab 키를 누르세요)",
      idleFolders: "폴더 검색 모드입니다. (파일을 검색하려면 Tab 키를 누르세요)",
      idleUnifiedMobile: "파일 및 열린 탭 검색 모드입니다.",
      idleFoldersMobile: "폴더 검색 모드입니다.",
    },
    footer: {
      open: "열기",
      quickOpen: "빠른 열기",
      switchMode: "모드 전환",
      newTab: "새 탭",
      reveal: "탐색기 보기",
      history: "히스토리",
      close: "닫기",
    },
  },
  sections: {
    files: "파일",
    folders: "폴더",
    openTabs: "열린 탭",
    recent: "최근",
  },
  notices: {
    noActiveFile: "활성화된 파일이 없습니다.",
    fileNotFound: "파일을 찾을 수 없습니다: {file}",
    folderNotFound: "폴더를 찾을 수 없습니다: {folder}",
    revealFailed: "File Explorer reveal 실패: {reason}",
    openFailed: "파일을 열지 못했습니다: {file}",
    navigationFailed: "탐색 작업에 실패했습니다.",
  },
};
