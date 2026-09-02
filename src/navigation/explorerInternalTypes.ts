export interface ExplorerRevealResult {
  revealed: boolean;
  cancelled?: boolean;
  reason?: string;
}

interface FileTreeItemInternal {
  selfEl?: HTMLElement;
  titleEl?: HTMLElement;
  el?: HTMLElement;
  setCollapsed?: (collapsed: boolean) => void;
}

export interface FileExplorerViewInternal {
  fileItems?: Record<string, FileTreeItemInternal>;
  containerEl?: HTMLElement;
  navFileContainerEl?: HTMLElement;
  focusedItem?: FileTreeItemInternal | null;
  setFocusedItem?: (item: FileTreeItemInternal) => void;
}

export interface FileExplorerPluginInstance {
  revealInFolder?: (target: unknown) => void;
}

export interface ExtendedAppInternal {
  internalPlugins?: {
    plugins?: {
      "file-explorer"?: {
        instance?: FileExplorerPluginInstance;
      };
    };
    getPluginById?: (id: string) => {
      instance?: FileExplorerPluginInstance;
    } | null;
  };
}
