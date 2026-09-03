import type { TranslationSchema } from "../i18nTypes";

export const en: TranslationSchema = {
  settings: {
    language: {
      name: "Language",
      desc: "Select the display language for LeafSearch.",
      options: {
        auto: "Same as Obsidian (Auto)",
        en: "English",
        ko: "한국어",
      },
    },
    defaultSearchMode: {
      name: "Default search mode",
      desc: "Choose the default search mode when opening LeafSearch.",
      options: {
        unified: "File search (Notes & Open Tabs)",
        folder: "Folder search (Folders)",
      },
    },
    revealInExplorerOnOpen: {
      name: "Reveal selected file in explorer on open",
      desc: "When opening a file from search results, highlight and center it in the File Explorer.",
    },
  },
  commands: {
    open: "Open",
    openAlternate: "Open alternate mode",
    switchTab: "Switch tab",
    revealActiveFile: "Reveal active file in center of explorer",
  },
  modal: {
    frontmatter: {
      title: "Title",
      alias: "Alias",
    },
    placeholders: {
      unified: "Search files and open tabs...",
      folder: "Search folders...",
      tabs: "Search open tabs...",
    },
    modeSwitch: {
      label: "Search mode",
      files: "Files",
      folders: "Folders",
    },
    clear: "Clear input",
    status: {
      failed: "Failed to build index. Please reload the plugin.",
      indexing: "Indexing documents...",
      emptyTabs: "No matching open tabs.",
      emptyUnified: "No matching documents or open tabs.",
      emptyFolders: "No matching folders.",
      idleTabs: "Open tab switching mode.",
      idleUnified: "File and open tab search mode. (Press Tab to search folders)",
      idleFolders: "Folder search mode. (Press Tab to search files)",
      idleUnifiedMobile: "File and open tab search mode.",
      idleFoldersMobile: "Folder search mode.",
    },
    footer: {
      open: "Open",
      quickOpen: "Quick open",
      switchMode: "Switch Mode",
      newTab: "New Tab",
      reveal: "Reveal in Explorer",
      history: "History",
      close: "Close",
    },
  },
  sections: {
    files: "Files",
    folders: "Folders",
    openTabs: "Open Tabs",
    recent: "Recent",
  },
  notices: {
    noActiveFile: "No active file.",
    fileNotFound: "File not found: {file}",
    folderNotFound: "Folder not found: {folder}",
    revealFailed: "File Explorer reveal failed: {reason}",
    openFailed: "Failed to open file: {file}",
    navigationFailed: "Navigation failed.",
  },
};
