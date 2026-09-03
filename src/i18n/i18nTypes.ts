export type SupportedLocale = "en" | "ko";
export type LanguageSetting = "auto" | SupportedLocale;

export interface TranslationSchema {
  settings: {
    language: {
      name: string;
      desc: string;
      options: {
        auto: string;
        en: string;
        ko: string;
      };
    };
    defaultSearchMode: {
      name: string;
      desc: string;
      options: {
        unified: string;
        folder: string;
      };
    };
    revealInExplorerOnOpen: {
      name: string;
      desc: string;
    };
  };
  commands: {
    open: string;
    openAlternate: string;
    switchTab: string;
    revealActiveFile: string;
  };
  modal: {
    frontmatter: {
      title: string;
      alias: string;
    };
    placeholders: {
      unified: string;
      folder: string;
      tabs: string;
    };
    modeSwitch: {
      label: string;
      files: string;
      folders: string;
    };
    clear: string;
    status: {
      failed: string;
      indexing: string;
      emptyTabs: string;
      emptyUnified: string;
      emptyFolders: string;
      idleTabs: string;
      idleUnified: string;
      idleFolders: string;
      idleUnifiedMobile: string;
      idleFoldersMobile: string;
    };
    footer: {
      open: string;
      quickOpen: string;
      switchMode: string;
      newTab: string;
      reveal: string;
      history: string;
      close: string;
    };
  };
  sections: {
    files: string;
    folders: string;
    openTabs: string;
    recent: string;
  };
  notices: {
    noActiveFile: string;
    fileNotFound: string;
    folderNotFound: string;
    revealFailed: string;
    openFailed: string;
    navigationFailed: string;
  };
}

type Join<K, P> = K extends string | number
  ? P extends string | number
    ? `${K}${"" extends P ? "" : "."}${P}`
    : never
  : never;

type Prev = [never, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, ...never[]];

type Leaves<T, D extends number = 5> = [D] extends [never]
  ? never
  : T extends object
  ? { [K in keyof T]-?: Join<K, Leaves<T[K], Prev[D]>> }[keyof T]
  : "";

export type TranslationKey = Leaves<TranslationSchema>;
