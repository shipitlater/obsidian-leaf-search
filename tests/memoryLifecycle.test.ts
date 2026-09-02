import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  App,
  MetadataCache,
  TFile,
  Vault,
  WorkspaceLeaf,
} from "obsidian";
import LeafSearchPlugin from "../src/main";
import { ExplorerRevealAdapter } from "../src/navigation/ExplorerRevealAdapter";
import { MarkdownIndexService } from "../src/search/MarkdownIndexService";
import type { IndexedNote, StoredNote } from "../src/search/searchTypes";

const trackedResources = vi.hoisted(() => ({
  activeModals: new Set<object>(),
  domListeners: 0,
  commands: [] as Array<{ id: string; callback: () => void }>,
}));

vi.mock("obsidian", async () => {
  const { createFrontmatterApiTestDouble } = await import("./helpers/obsidianTestDouble");
  const createMockElement = (): any => {
    const attributes = new Map<string, string>();
    return {
      addClass: vi.fn(),
      removeClass: vi.fn(),
      empty: vi.fn(),
      setText: vi.fn(),
      style: {},
      addEventListener: vi.fn(() => {
        trackedResources.domListeners += 1;
      }),
      removeEventListener: vi.fn(() => {
        trackedResources.domListeners -= 1;
      }),
      focus: vi.fn(),
      remove: vi.fn(),
      scrollIntoView: vi.fn(),
      setAttribute: vi.fn((key: string, value: string) => {
        attributes.set(key, value);
      }),
      getAttribute: vi.fn((key: string) => attributes.get(key) ?? null),
      removeAttribute: vi.fn((key: string) => {
        attributes.delete(key);
      }),
      createDiv: vi.fn().mockImplementation(() => createMockElement()),
      createEl: vi.fn().mockImplementation(() => createMockElement()),
      createSpan: vi.fn().mockImplementation(() => createMockElement()),
      querySelector: vi.fn().mockReturnValue(null),
      querySelectorAll: vi.fn().mockReturnValue([]),
    };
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
    addCommand(command: { id: string; callback: () => void }) {
      trackedResources.commands.push(command);
    }
    loadData() {
      return Promise.resolve({});
    }
    saveData() {
      return Promise.resolve();
    }
  }

  class MockModal {
    app: any;
    modalEl: any;
    contentEl: any;

    constructor(app: any) {
      this.app = app;
      this.modalEl = createMockElement();
      this.contentEl = createMockElement();
    }

    open() {
      trackedResources.activeModals.add(this);
      (this as { onOpen?: () => void }).onOpen?.();
    }

    close() {
      if (!trackedResources.activeModals.delete(this)) {
        return;
      }
      (this as { onClose?: () => void }).onClose?.();
    }
  }

  class MockSettingTab {
    containerEl = createMockElement();
    constructor(
      public app: any,
      public plugin: any
    ) {}
  }

  class MockSetting {
    constructor(public containerEl: any) {}
    setName() { return this; }
    setDesc() { return this; }
    addDropdown(callback: (dropdown: object) => void) {
      callback({ addOption: () => {}, setValue: () => {}, onChange: () => {} });
      return this;
    }
    addToggle(callback: (toggle: object) => void) {
      callback({ setValue: () => {}, onChange: () => {} });
      return this;
    }
  }

  return {
    ...createFrontmatterApiTestDouble(),
    Plugin: MockPlugin,
    Modal: MockModal,
    PluginSettingTab: MockSettingTab,
    Setting: MockSetting,
    Notice: vi.fn(),
    setIcon: vi.fn(),
  };
});

function createPluginApp(): App {
  return {
    vault: {
      on: vi.fn().mockReturnValue({}),
      getMarkdownFiles: vi.fn().mockReturnValue([]),
      getAllFolders: vi.fn().mockReturnValue([]),
      getAbstractFileByPath: vi.fn().mockReturnValue(null),
    },
    metadataCache: {
      on: vi.fn().mockReturnValue({}),
    },
    workspace: {
      on: vi.fn().mockReturnValue({}),
      iterateAllLeaves: vi.fn(),
      getActiveFile: vi.fn().mockReturnValue(null),
    },
  } as unknown as App;
}

function createIndexedNote(path: string, content: string): {
  indexed: IndexedNote;
  stored: StoredNote;
} {
  const title = path.replace(/\.md$/, "");
  return {
    indexed: {
      id: path,
      path,
      title,
      frontmatterTitle: "",
      aliases: "",
      headings: "",
      content,
    },
    stored: {
      path,
      title,
      frontmatterTitle: "",
      aliases: [],
      headings: [],
      content,
    },
  };
}

afterEach(() => {
  trackedResources.activeModals.clear();
  trackedResources.domListeners = 0;
  trackedResources.commands.length = 0;
  vi.useRealTimers();
});

describe("반복 수명주기 메모리 및 리소스 검증", () => {
  it("모달 open-close 500회 후 활성 모달, DOM listener 및 timer가 기준값으로 돌아온다", async () => {
    vi.useFakeTimers();
    const plugin = new LeafSearchPlugin(createPluginApp(), {} as any);
    await plugin.onload();
    const openCommand = trackedResources.commands.find(
      (command) => command.id === "open"
    )!;

    for (let index = 0; index < 500; index += 1) {
      openCommand.callback();
      plugin.activeModal?.close();
      vi.runAllTimers();
    }

    expect(trackedResources.activeModals.size).toBe(0);
    expect(trackedResources.domListeners).toBe(0);
    expect(
      (
        plugin.markdownIndexService as unknown as {
          stateListeners: Set<unknown>;
        }
      ).stateListeners.size
    ).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    plugin.onunload();
  });

  it("검색 커맨드 100회 연속 실행 시 활성 모달은 하나이고 언로드 후 모두 정리된다", async () => {
    vi.useFakeTimers();
    const plugin = new LeafSearchPlugin(createPluginApp(), {} as any);
    await plugin.onload();
    const commandIds = ["open", "open-alternate-mode", "switch-tab"];

    for (let index = 0; index < 100; index += 1) {
      trackedResources.commands
        .find((command) => command.id === commandIds[index % commandIds.length])!
        .callback();
      vi.runAllTimers();
      expect(trackedResources.activeModals.size).toBe(1);
    }

    plugin.onunload();
    vi.runAllTimers();
    expect(trackedResources.activeModals.size).toBe(0);
    expect(trackedResources.domListeners).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("Explorer reveal-dispose 500회 후 추적 timer와 하이라이트가 남지 않는다", async () => {
    vi.useFakeTimers();

    for (let index = 0; index < 500; index += 1) {
      const element = {
        scrollIntoView: vi.fn(),
        classList: { add: vi.fn(), remove: vi.fn() },
        focus: vi.fn(),
      };
      const leaf = {
        view: {
          fileItems: {
            "target.md": { selfEl: element },
          },
        },
      } as unknown as WorkspaceLeaf;
      const app = {
        workspace: {
          getLeavesOfType: vi.fn().mockReturnValue([leaf]),
          revealLeaf: vi.fn().mockResolvedValue(undefined),
          getActiveFile: vi.fn().mockReturnValue(null),
        },
      } as unknown as App;
      const adapter = new ExplorerRevealAdapter(app);
      const file = {
        path: "target.md",
        basename: "target",
        extension: "md",
        parent: null,
      } as unknown as TFile;
      const reveal = adapter.revealFile(file);
      await vi.advanceTimersByTimeAsync(32);
      await reveal;
      adapter.dispose();

      const internals = adapter as unknown as {
        correctionTimers: Set<unknown>;
        pendingAnimationFrames: Map<unknown, unknown>;
        pendingFrameTimers: Map<unknown, unknown>;
      };

      expect(element.classList.remove).toHaveBeenCalledWith(
        "leaf-search-folder-target"
      );
      expect(internals.correctionTimers.size).toBe(0);
      expect(internals.pendingAnimationFrames.size).toBe(0);
      expect(internals.pendingFrameTimers.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("초기 인덱스 시작-취소 100회 후 후속 read와 문서 복원이 발생하지 않는다", async () => {
    for (let index = 0; index < 100; index += 1) {
      const first = {
        path: `first-${index}.md`,
        basename: `first-${index}`,
        extension: "md",
      } as TFile;
      const second = {
        path: `second-${index}.md`,
        basename: `second-${index}`,
        extension: "md",
      } as TFile;
      let resolveFirst: (content: string) => void = () => {};
      const firstRead = new Promise<string>((resolve) => {
        resolveFirst = resolve;
      });
      const vault = {
        getMarkdownFiles: vi.fn().mockReturnValue([first, second]),
        cachedRead: vi.fn().mockImplementation((file: TFile) =>
          file.path === first.path ? firstRead : Promise.resolve("second")
        ),
      } as unknown as Vault;
      const metadataCache = {
        getFileCache: vi.fn().mockReturnValue(null),
      } as unknown as MetadataCache;
      const service = new MarkdownIndexService();
      const build = service.buildInitialIndex(vault, metadataCache, 1, 1);

      service.clear();
      resolveFirst("first");
      await build;

      expect(vault.cachedRead).toHaveBeenCalledTimes(1);
      expect(service.getState()).toBe("idle");
      expect(service.getStoredNote(first.path)).toBeUndefined();
      expect(service.getStoredNote(second.path)).toBeUndefined();
    }
  });

  it("2,000개 문서의 modify-search-remove 순환 후 저장소가 현재 문서 집합과 일치한다", () => {
    const service = new MarkdownIndexService();
    const currentPaths = new Set<string>();

    for (let index = 0; index < 2_000; index += 1) {
      const path = `note-${index}.md`;
      const note = createIndexedNote(path, `initial token-${index}`);
      service.addOrUpdate(note.indexed, note.stored);
      currentPaths.add(path);
    }

    for (let round = 2; round <= 6; round += 1) {
      for (let index = 0; index < 500; index += 1) {
        const path = `note-${index}.md`;
        const note = createIndexedNote(path, `round-${round} stable`);
        service.addOrUpdate(note.indexed, note.stored);
      }
      expect(service.search(`round-${round}`, 500)).toHaveLength(500);

      for (let index = 1_900; index < 1_950; index += 1) {
        const path = `note-${index}.md`;
        service.remove(path);
        currentPaths.delete(path);
      }
      for (let index = 1_950; index < 2_000; index += 1) {
        const path = `note-${index}.md`;
        const note = createIndexedNote(path, `restored-${round}`);
        service.addOrUpdate(note.indexed, note.stored);
        currentPaths.add(path);
      }
    }

    const internals = service as unknown as {
      documents: Map<string, StoredNote>;
      miniSearch: { has: (path: string) => boolean };
    };
    expect(new Set(internals.documents.keys())).toEqual(currentPaths);
    expect(internals.documents.size).toBe(1_950);
    for (const path of currentPaths) {
      expect(internals.miniSearch.has(path)).toBe(true);
    }
    for (let index = 1_900; index < 1_950; index += 1) {
      expect(internals.miniSearch.has(`note-${index}.md`)).toBe(false);
    }
    expect(service.search("round-6", 500)).toHaveLength(500);
    expect(service.search("restored-6", 100)).toHaveLength(50);
  });
});
