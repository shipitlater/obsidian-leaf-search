import { describe, expect, it, vi } from "vitest";
import { Notice, type App } from "obsidian";
import LeafSearchPlugin from "../src/main";


import { SearchModal } from "../src/modal/SearchModal";
import type { ExplorerRevealAdapter } from "../src/navigation/ExplorerRevealAdapter";
import type { NavigationService } from "../src/navigation/NavigationService";
import type { SearchCoordinator } from "../src/search/SearchCoordinator";
import { MarkdownIndexService } from "../src/search/MarkdownIndexService";

vi.mock("obsidian", async () => {
  const { createFrontmatterApiTestDouble } = await import("./helpers/obsidianTestDouble");
  const createMockElement = (): any => {
    const attributes = new Map<string, string>();
    const el: any = {
      addClass: vi.fn(),
      removeClass: vi.fn(),
      empty: vi.fn(),
      setText: vi.fn(),
      style: {},
      toggle: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      focus: vi.fn(),
      remove: vi.fn(),
      scrollIntoView: vi.fn(),
      setAttribute: vi.fn((k: string, v: string) => attributes.set(k, v)),
      getAttribute: vi.fn((k: string) => attributes.get(k) ?? null),
      removeAttribute: vi.fn((k: string) => attributes.delete(k)),
      createDiv: vi.fn().mockImplementation(() => createMockElement()),
      createEl: vi.fn().mockImplementation(() => createMockElement()),
      createSpan: vi.fn().mockImplementation(() => createMockElement()),
      querySelectorAll: vi.fn().mockReturnValue([]),
    };
    return el;
  };

  class MockPlugin {
    app: any;
    manifest: any;

    constructor(app: any, manifest: any) {
      this.app = app;
      this.manifest = manifest;
    }

    registerEvent() {}
    addSettingTab() {}
    addCommand() {}
    loadData() {
      return Promise.resolve({});
    }
    saveData() {
      return Promise.resolve();
    }
  }

  class MockModal {
    app: any;
    containerEl: any;
    modalEl: any;
    contentEl: any;

    constructor(app: any) {
      this.app = app;
      this.containerEl = createMockElement();
      this.modalEl = createMockElement();
      this.contentEl = createMockElement();
    }

    open() {}
    close() {}
  }

  class MockSettingTab {
    app: any;
    plugin: any;
    containerEl: any;

    constructor(app: any, plugin: any) {
      this.app = app;
      this.plugin = plugin;
      this.containerEl = createMockElement();
    }

    display() {}
    hide() {}
  }

  class MockSetting {
    containerEl: any;
    constructor(containerEl: any) {
      this.containerEl = containerEl;
    }
    setName() { return this; }
    setDesc() { return this; }
    addDropdown(cb: any) {
      cb({
        addOption: () => {},
        setValue: () => {},
        onChange: () => {},
      });
      return this;
    }
  }

  return {
    ...createFrontmatterApiTestDouble(),
    getLanguage: vi.fn(() => "en"),
    Plugin: MockPlugin,
    Modal: MockModal,
    PluginSettingTab: MockSettingTab,
    Setting: MockSetting,
    setIcon: vi.fn(),
    Notice: vi.fn(),
  };
});



describe("플러그인 생명주기 및 리소스 해제", () => {
  it("SearchModal onClose 시 sections, flatSelectableItems 및 타이머를 정리해야 한다", () => {
    const mockApp = {
      vault: {
        getAllFolders: vi.fn().mockReturnValue([]),
        getAbstractFileByPath: vi.fn(),
      },
      workspace: {},
    } as unknown as App;

    const mockSearchCoordinator = {
      searchFolders: vi.fn().mockReturnValue({ id: "folders", label: "Folders", items: [] }),
      searchUnified: vi.fn().mockReturnValue({ sections: [], totalHits: 0, indexState: "ready" }),
    } as unknown as SearchCoordinator;

    const mockRevealAdapter = {
      revealFolder: vi.fn(),
      clearHighlight: vi.fn(),
    } as unknown as ExplorerRevealAdapter;

    const mockNavigationService = {
      activateOpenTab: vi.fn(),
      openNote: vi.fn(),
    } as unknown as NavigationService;

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();
    (modal as any).state.sections = [{ id: "notes", label: "Notes", items: [{ kind: "note" }] }];
    (modal as any).state.flatSelectableItems = [{ kind: "note" }];

    modal.onClose();

    expect((modal as any).state.sections.length).toBe(0);
    expect((modal as any).state.flatSelectableItems.length).toBe(0);
    expect((modal as any).inputEl).toBeNull();
    expect((modal as any).statusEl).toBeNull();
    expect((modal as any).resultsEl).toBeNull();
  });

  it("SearchModal onClose 시 등록한 DOM listener를 모두 제거해야 한다", () => {
    const mockApp = {
      vault: {
        getAllFolders: vi.fn().mockReturnValue([]),
      },
      workspace: {},
    } as unknown as App;
    const mockSearchCoordinator = {
      searchFolders: vi.fn().mockReturnValue({ id: "folders", label: "Folders", items: [] }),
      searchUnified: vi.fn().mockReturnValue({ sections: [], totalHits: 0, indexState: "ready" }),
      subscribeIndexState: vi.fn().mockReturnValue(() => {}),
    } as unknown as SearchCoordinator;
    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      { revealFolder: vi.fn() } as unknown as ExplorerRevealAdapter,
      { activateOpenTab: vi.fn(), openNote: vi.fn() } as unknown as NavigationService
    );

    modal.onOpen();
    const inputEl = (modal as any).inputEl;
    const registeredCount = inputEl.addEventListener.mock.calls.length;
    modal.onClose();

    expect(registeredCount).toBeGreaterThan(0);
    expect(inputEl.removeEventListener).toHaveBeenCalledTimes(registeredCount);
  });

  it("플러그인 onunload 시 synchronizer, markdownIndex, highlight가 모두 정리되어야 한다", async () => {
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
      },
    } as unknown as App;

    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    await plugin.onload();

    const synchronizerDisposeSpy = vi.spyOn(plugin.vaultIndexSynchronizer, "dispose");
    const markdownIndexClearSpy = vi.spyOn(plugin.markdownIndexService, "clear");
    const highlightClearSpy = vi.spyOn(plugin.explorerRevealAdapter, "clearHighlight");

    plugin.onunload();

    expect(synchronizerDisposeSpy).toHaveBeenCalled();
    expect(markdownIndexClearSpy).toHaveBeenCalled();
    expect(highlightClearSpy).toHaveBeenCalled();
  });

  it("열린 SearchModal이 있는 상태에서 플러그인 onunload 시 modal.close()를 호출해야 한다", async () => {
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
      },
    } as unknown as App;

    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    await plugin.onload();

    const mockModal = {
      close: vi.fn(),
    } as unknown as SearchModal;

    plugin.activeModal = mockModal;

    plugin.onunload();

    expect(mockModal.close).toHaveBeenCalled();
    expect(plugin.activeModal).toBeNull();
  });

  it("플러그인 onunload 시 소유한 서비스의 dispose 경계를 모두 호출해야 한다", async () => {
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
      },
    } as unknown as App;
    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    await plugin.onload();
    const synchronizerDispose = vi.fn();
    const indexDispose = vi.fn();
    const explorerDispose = vi.fn();
    const navigationDispose = vi.fn();

    plugin.vaultIndexSynchronizer = {
      dispose: synchronizerDispose,
    } as unknown as typeof plugin.vaultIndexSynchronizer;
    plugin.markdownIndexService = {
      clear: vi.fn(),
      dispose: indexDispose,
    } as unknown as typeof plugin.markdownIndexService;
    plugin.explorerRevealAdapter = {
      clearHighlight: vi.fn(),
      dispose: explorerDispose,
    } as unknown as typeof plugin.explorerRevealAdapter;
    plugin.navigationService = {
      dispose: navigationDispose,
    } as unknown as typeof plugin.navigationService;

    plugin.onunload();

    expect(synchronizerDispose).toHaveBeenCalledOnce();
    expect(indexDispose).toHaveBeenCalledOnce();
    expect(explorerDispose).toHaveBeenCalledOnce();
    expect(navigationDispose).toHaveBeenCalledOnce();
  });

  /** layout 준비 시점과 vault 이벤트를 직접 제어하는 앱 대역을 만든다. */
  function createStartupApp(files: Array<{ path: string; basename: string; extension: string }>) {
    const layoutCallbacks: Array<() => void> = [];
    const createHandlers: Array<(file: unknown) => void> = [];
    const cachedRead = vi.fn().mockResolvedValue("본문");
    const app = {
      vault: {
        on: vi.fn().mockImplementation((name: string, handler: (file: unknown) => void) => {
          if (name === "create") createHandlers.push(handler);
          return {};
        }),
        getMarkdownFiles: vi.fn().mockReturnValue(files),
        getAbstractFileByPath: vi.fn((path: string) => files.find((f) => f.path === path) ?? null),
        cachedRead,
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
        getFileCache: vi.fn().mockReturnValue(null),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => layoutCallbacks.push(callback)),
      },
    } as unknown as App;
    return {
      app,
      cachedRead,
      emitCreate: (file: unknown) => createHandlers.forEach((handler) => handler(file)),
      finishLayout: () => layoutCallbacks.forEach((callback) => callback()),
    };
  }

  const startupFiles = ["a", "b", "c"].map((name) => ({
    path: `${name}.md`,
    basename: name,
    extension: "md",
  }));

  it("볼트 최초 로드의 create 이벤트로 기존 파일을 중복해서 읽지 않아야 한다", async () => {
    vi.useFakeTimers();
    try {
      const { app, cachedRead, emitCreate, finishLayout } = createStartupApp(startupFiles);
      const plugin = new LeafSearchPlugin(app, {} as any);

      await plugin.onload();
      startupFiles.forEach(emitCreate);
      finishLayout();
      await vi.advanceTimersByTimeAsync(1000);

      expect(plugin.markdownIndexService.getState()).toBe("ready");
      expect(cachedRead).toHaveBeenCalledTimes(startupFiles.length);

      // layout 준비 이후에 생긴 파일은 계속 증분 인덱싱한다.
      const added = { path: "new.md", basename: "new", extension: "md" };
      startupFiles.push(added);
      emitCreate(added);
      await vi.advanceTimersByTimeAsync(1000);
      expect(plugin.markdownIndexService.getStoredNote("new.md")).toBeDefined();
      plugin.onunload();
    } finally {
      startupFiles.length = 3;
      vi.useRealTimers();
    }
  });

  it("layout 준비 전에 언로드하면 이후 인덱싱을 시작하지 않아야 한다", async () => {
    const { app, cachedRead, finishLayout } = createStartupApp(startupFiles);
    const plugin = new LeafSearchPlugin(app, {} as any);

    await plugin.onload();
    plugin.onunload();
    finishLayout();
    await Promise.resolve();

    expect(app.vault.on).not.toHaveBeenCalled();
    expect(cachedRead).not.toHaveBeenCalled();
  });

  it("초기 read 대기 중 onunload하면 완료 결과와 후속 read를 반영하지 않아야 한다", async () => {
    const files = Array.from({ length: 7 }, (_, index) => ({
      path: `file-${index}.md`,
      basename: `file-${index}`,
      extension: "md",
    }));
    const resolveReads: Array<(content: string) => void> = [];
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue(files),
        cachedRead: vi.fn().mockImplementation(
          () =>
            new Promise<string>((resolve) => {
              resolveReads.push(resolve);
            })
        ),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
        getFileCache: vi.fn().mockReturnValue(null),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
      },
    } as unknown as App;
    const plugin = new LeafSearchPlugin(mockApp, {} as any);

    await plugin.onload();
    const initialIndexPromise = (
      plugin as unknown as { initialIndexPromise: Promise<void> }
    ).initialIndexPromise;
    plugin.onunload();
    for (const resolve of resolveReads) {
      resolve("completed after unload");
    }
    await initialIndexPromise;

    expect(mockApp.vault.cachedRead).toHaveBeenCalledTimes(6);
    expect(plugin.markdownIndexService.getState()).toBe("idle");
    for (const file of files) {
      expect(plugin.markdownIndexService.getStoredNote(file.path)).toBeUndefined();
    }
  });


  it("reveal-active-file-center 커맨드가 등록되고 실행될 수 있어야 한다", async () => {
    const commands: any[] = [];
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
        getActiveFile: vi.fn().mockReturnValue(null),
      },
    } as unknown as App;

    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    (plugin as any).addCommand = vi.fn((cmd) => commands.push(cmd));

    await plugin.onload();

    const revealCmd = commands.find((c) => c.id === "reveal-active-file-center");
    expect(revealCmd).toBeDefined();
    expect(revealCmd.name).toBe("Reveal active file in center of explorer");

    // The command reports when no file is active.
    revealCmd.callback();
    expect(Notice).toHaveBeenCalledWith("No active file.");

    // The command reveals the active file when one exists.
    const mockActiveFile = { path: "test.md" };
    vi.mocked(mockApp.workspace.getActiveFile).mockReturnValue(mockActiveFile as any);
    const revealFileSpy = vi.spyOn(plugin.explorerRevealAdapter, "revealFile").mockResolvedValue({
      revealed: true,
    });

    revealCmd.callback();
    expect(revealFileSpy).toHaveBeenCalledWith(mockActiveFile);
  });

  it("reveal-active-file-center 실패 결과를 로그와 Notice로 처리해야 한다", async () => {
    const commands: any[] = [];
    const activeFile = { path: "missing.md", basename: "missing" };
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
        getActiveFile: vi.fn().mockReturnValue(activeFile),
      },
    } as unknown as App;
    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    (plugin as any).addCommand = vi.fn((command) => commands.push(command));
    await plugin.onload();
    vi.clearAllMocks();
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(plugin.explorerRevealAdapter, "revealFile").mockResolvedValue({
      revealed: false,
      reason: "not materialized",
    });

    commands
      .find((command) => command.id === "reveal-active-file-center")
      .callback();
    await Promise.resolve();
    await Promise.resolve();

    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining("[leaf-search]")
    );
    expect(Notice).toHaveBeenCalledOnce();
    consoleWarn.mockRestore();
  });

  it("reveal-active-file-center 취소 결과는 로그와 Notice 없이 종료해야 한다", async () => {
    const commands: any[] = [];
    const activeFile = { path: "cancelled.md", basename: "cancelled" };
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
        getActiveFile: vi.fn().mockReturnValue(activeFile),
      },
    } as unknown as App;
    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    (plugin as any).addCommand = vi.fn((command) => commands.push(command));
    await plugin.onload();
    vi.clearAllMocks();
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(plugin.explorerRevealAdapter, "revealFile").mockResolvedValue({
      revealed: false,
      cancelled: true,
      reason: "Reveal request was superseded",
    });

    commands
      .find((command) => command.id === "reveal-active-file-center")
      .callback();
    await Promise.resolve();
    await Promise.resolve();

    expect(consoleWarn).not.toHaveBeenCalled();
    expect(Notice).not.toHaveBeenCalled();
    consoleWarn.mockRestore();
  });

  it("초기 인덱스 Promise의 예기치 않은 rejection을 처리해야 한다", async () => {
    const error = new Error("unexpected initial build rejection");
    const buildSpy = vi
      .spyOn(MarkdownIndexService.prototype, "buildInitialIndex")
      .mockRejectedValue(error);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
      },
    } as unknown as App;
    const plugin = new LeafSearchPlugin(mockApp, {} as any);

    await plugin.onload();
    await Promise.resolve();
    await Promise.resolve();

    expect(consoleError).toHaveBeenCalledWith(
      "[leaf-search] 초기 인덱스 작업 실패:",
      error
    );
    buildSpy.mockRestore();
    consoleError.mockRestore();
  });

  it("switch-tab 커맨드가 등록되고 실행 시 tabs 모드로 SearchModal을 열어야 한다", async () => {
    const commands: any[] = [];
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
      },
    } as unknown as App;

    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    (plugin as any).addCommand = vi.fn((cmd) => commands.push(cmd));

    await plugin.onload();

    const switchCmd = commands.find((c) => c.id === "switch-tab");
    expect(switchCmd).toBeDefined();
    expect(switchCmd.name).toBe("Switch tab");

    switchCmd.callback();
    expect(plugin.activeModal).not.toBeNull();
    expect((plugin.activeModal as any).state.mode).toBe("tabs");
  });

  it("서로 다른 검색 커맨드를 연속 실행하면 항상 이전 모달을 닫아야 한다", async () => {
    const commands: any[] = [];
    const mockApp = {
      vault: {
        on: vi.fn().mockReturnValue({}),
        getMarkdownFiles: vi.fn().mockReturnValue([]),
      },
      metadataCache: {
        on: vi.fn().mockReturnValue({}),
      },
      workspace: {
        on: vi.fn().mockReturnValue({}),
        onLayoutReady: vi.fn((callback: () => void) => callback()),
      },
    } as unknown as App;
    const plugin = new LeafSearchPlugin(mockApp, {} as any);
    (plugin as any).addCommand = vi.fn((command) => commands.push(command));
    await plugin.onload();
    const open = commands.find((command) => command.id === "open");
    const alternate = commands.find(
      (command) => command.id === "open-alternate-mode"
    );
    const switchTab = commands.find((command) => command.id === "switch-tab");

    open.callback();
    const firstModal = plugin.activeModal!;
    const firstClose = vi.spyOn(firstModal, "close");
    alternate.callback();
    const secondModal = plugin.activeModal!;
    const secondClose = vi.spyOn(secondModal, "close");
    switchTab.callback();

    expect(firstClose).toHaveBeenCalledOnce();
    expect(secondClose).toHaveBeenCalledOnce();
    expect(plugin.activeModal).not.toBe(firstModal);
    expect(plugin.activeModal).not.toBe(secondModal);
  });
});
