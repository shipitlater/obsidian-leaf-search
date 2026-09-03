import { beforeEach, describe, expect, it, vi } from "vitest";
import { Notice, type App, type TFile, type WorkspaceLeaf } from "obsidian";
import { setLocale } from "../src/i18n/i18n";
import { NavigationService } from "../src/navigation/NavigationService";
import { OpenTabService } from "../src/search/OpenTabService";
import type { OpenTabResult } from "../src/search/searchTypes";

vi.mock("obsidian", () => ({
  Notice: vi.fn(),
}));

describe("NavigationService", () => {
  beforeEach(() => {
    setLocale("ko");
  });

  function createMockApp(options?: {
    isLeafAlive?: boolean;
    getLeafReturns?: WorkspaceLeaf;
  }) {
    const focusFn = vi.fn();
    const openFileFn = vi.fn().mockResolvedValue(undefined);
    const setActiveLeafFn = vi.fn();
    const revealLeafFn = vi.fn().mockResolvedValue(undefined);

    const mockLeaf = {
      view: {
        getViewType: () => "markdown",
        file: { path: "Notes/sample.md", basename: "sample" } as TFile,
        editor: {
          focus: focusFn,
        },
      },
      openFile: openFileFn,
    } as unknown as WorkspaceLeaf;

    const fallbackLeaf = options?.getLeafReturns ?? ({
      view: {
        getViewType: () => "markdown",
        file: { path: "Notes/sample.md", basename: "sample" } as TFile,
        editor: {
          focus: vi.fn(),
        },
      },
      openFile: vi.fn().mockResolvedValue(undefined),
    } as unknown as WorkspaceLeaf);

    const workspace = {
      setActiveLeaf: setActiveLeafFn,
      revealLeaf: revealLeafFn,
      getLeaf: vi.fn().mockReturnValue(fallbackLeaf),
      iterateAllLeaves: (cb: (l: WorkspaceLeaf) => void) => {
        if (options?.isLeafAlive !== false) {
          cb(mockLeaf);
        }
      },
    };

    const vault = {
      getAbstractFileByPath: vi.fn().mockImplementation((path: string) => {
        return { path, basename: path.split("/").pop()?.replace(/\.md$/, "") } as TFile;
      }),
    };

    const app = {
      workspace,
      vault,
    } as unknown as App;

    return {
      app,
      mockLeaf,
      fallbackLeaf,
      focusFn,
      openFileFn,
      setActiveLeafFn,
      revealLeafFn,
    };
  }

  it("대상 leaf가 유효하면 revealLeaf 및 setActiveLeaf를 호출하고 에디터에 포커스를 부여한다", async () => {
    const { app, mockLeaf, focusFn, setActiveLeafFn, revealLeafFn } = createMockApp({ isLeafAlive: true });
    const openTabService = new OpenTabService();
    const navigationService = new NavigationService(app, openTabService);

    const result: OpenTabResult = {
      kind: "open-tab",
      key: "tab-1",
      leaf: mockLeaf,
      file: { path: "Notes/sample.md", basename: "sample" } as TFile,
      score: 1000,
      title: "sample",
      path: "Notes/sample.md",
      lastActivatedAt: 1000,
    };

    await navigationService.activateOpenTab(result);

    expect(revealLeafFn).toHaveBeenCalledWith(mockLeaf);
    expect(setActiveLeafFn).toHaveBeenCalledWith(mockLeaf, { focus: true });
    expect(focusFn).toHaveBeenCalled();
  });

  it("대상 leaf가 유효하지 않으면 fallback으로 새 leaf를 열어 파일을 연다", async () => {
    const { app, mockLeaf, fallbackLeaf, setActiveLeafFn } = createMockApp({ isLeafAlive: false });
    const openTabService = new OpenTabService();
    const navigationService = new NavigationService(app, openTabService);

    const result: OpenTabResult = {
      kind: "open-tab",
      key: "tab-1",
      leaf: mockLeaf,
      file: { path: "Notes/sample.md", basename: "sample" } as TFile,
      score: 1000,
      title: "sample",
      path: "Notes/sample.md",
      lastActivatedAt: 1000,
    };

    await navigationService.activateOpenTab(result);

    expect(fallbackLeaf.openFile).toHaveBeenCalledWith(result.file);
    expect(setActiveLeafFn).toHaveBeenCalledWith(fallbackLeaf, { focus: true });
  });

  it("openNote 호출 시 getLeaf로 새 leaf를 얻고 파일을 연 후 setActiveLeaf를 호출한다", async () => {
    const { app, fallbackLeaf, setActiveLeafFn } = createMockApp();
    const openTabService = new OpenTabService();
    const navigationService = new NavigationService(app, openTabService);

    const file = { path: "Notes/sample.md", basename: "sample" } as TFile;
    await navigationService.openNote(file);

    expect(fallbackLeaf.openFile).toHaveBeenCalledWith(file);
    expect(setActiveLeafFn).toHaveBeenCalledWith(fallbackLeaf, { focus: true });
  });


  it("openNote 호출 시 newLeaf가 true이면 getLeaf('tab') 또는 getLeaf(true)로 새 탭을 열어야 한다", async () => {
    const { app, fallbackLeaf, setActiveLeafFn } = createMockApp();
    const openTabService = new OpenTabService();
    const navigationService = new NavigationService(app, openTabService);

    const file = { path: "Notes/sample.md", basename: "sample" } as TFile;
    await navigationService.openNote(file, "tab");

    expect(app.workspace.getLeaf).toHaveBeenCalledWith("tab");
    expect(fallbackLeaf.openFile).toHaveBeenCalledWith(file);
    expect(setActiveLeafFn).toHaveBeenCalledWith(fallbackLeaf, { focus: true });
  });

  it("dispose 이후 지연 포커스 timer가 leaf를 다시 활성화하지 않는다", async () => {
    vi.useFakeTimers();

    try {
      const { app, fallbackLeaf, setActiveLeafFn } = createMockApp();
      const navigationService = new NavigationService(app, new OpenTabService());
      const file = { path: "Notes/sample.md", basename: "sample" } as TFile;

      await navigationService.openNote(file);
      expect(setActiveLeafFn).toHaveBeenCalledTimes(1);
      (navigationService as unknown as { dispose?: () => void }).dispose?.();
      await vi.advanceTimersByTimeAsync(30);

      expect(setActiveLeafFn).toHaveBeenCalledTimes(1);
      expect(fallbackLeaf.openFile).toHaveBeenCalledWith(file);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("새 포커스 요청은 이전 요청의 지연 포커스 timer를 취소한다", async () => {
    vi.useFakeTimers();

    try {
      const firstLeaf = {
        view: { getViewType: () => "markdown", editor: { focus: vi.fn() } },
        openFile: vi.fn().mockResolvedValue(undefined),
      } as unknown as WorkspaceLeaf;
      const secondLeaf = {
        view: { getViewType: () => "markdown", editor: { focus: vi.fn() } },
        openFile: vi.fn().mockResolvedValue(undefined),
      } as unknown as WorkspaceLeaf;
      const setActiveLeaf = vi.fn();
      const app = {
        vault: {
          getAbstractFileByPath: vi.fn().mockImplementation((path: string) => ({
            path,
            basename: path.replace(/\.md$/, ""),
          })),
        },
        workspace: {
          getLeaf: vi.fn()
            .mockReturnValueOnce(firstLeaf)
            .mockReturnValueOnce(secondLeaf),
          setActiveLeaf,
        },
      } as unknown as App;
      const navigationService = new NavigationService(app, new OpenTabService());
      const firstFile = { path: "first.md", basename: "first" } as TFile;
      const secondFile = { path: "second.md", basename: "second" } as TFile;

      await navigationService.openNote(firstFile);
      await navigationService.openNote(secondFile);
      await vi.advanceTimersByTimeAsync(30);

      expect(setActiveLeaf.mock.calls.filter(([leaf]) => leaf === firstLeaf)).toHaveLength(1);
      expect(setActiveLeaf.mock.calls.filter(([leaf]) => leaf === secondLeaf)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("openFile rejection을 로그와 Notice로 처리하고 호출자에게 전파하지 않는다", async () => {
    const error = new Error("open failed");
    const leaf = {
      view: {},
      openFile: vi.fn().mockRejectedValue(error),
    } as unknown as WorkspaceLeaf;
    const app = {
      vault: {
        getAbstractFileByPath: vi.fn().mockReturnValue({ path: "broken.md" }),
      },
      workspace: {
        getLeaf: vi.fn().mockReturnValue(leaf),
        setActiveLeaf: vi.fn(),
      },
    } as unknown as App;
    const navigationService = new NavigationService(app, new OpenTabService());
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      navigationService.openNote({ path: "broken.md", basename: "broken" } as TFile)
    ).resolves.toBeUndefined();

    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("[leaf-search]"),
      error
    );
    expect(Notice).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });

  it("존재하지 않는 파일을 openNote할 때 오류 없이 안전하게 Notice를 띄우고 종료한다", async () => {
    const app = {
      vault: {
        getAbstractFileByPath: vi.fn().mockReturnValue(null),
      },
      workspace: {
        getLeaf: vi.fn(),
      },
    } as unknown as App;

    const openTabService = new OpenTabService();
    const navigationService = new NavigationService(app, openTabService);

    const invalidFile = { path: "Deleted/non-existent.md", basename: "non-existent" } as TFile;
    await navigationService.openNote(invalidFile);

    expect(Notice).toHaveBeenCalledWith("파일을 찾을 수 없습니다: non-existent");
    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
  });
});
