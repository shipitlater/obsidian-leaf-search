import { beforeEach, describe, expect, it, vi } from "vitest";
import { Notice, type App, type TFile } from "obsidian";
import { setLocale } from "../src/i18n/i18n";
import { SearchModal } from "../src/modal/SearchModal";
import { NavigationService } from "../src/navigation/NavigationService";
import { OpenTabService } from "../src/search/OpenTabService";
import { createModalTestSetup } from "./helpers/modalTestSetup";

vi.mock("obsidian", async () => {
  const { createObsidianModule } = await import("./helpers/obsidianTestDouble");
  return createObsidianModule();
});

describe("SearchModal 상태 안내 및 오류 처리", () => {
  beforeEach(() => {
    setLocale("ko");
  });

  function createSetup() {
    return createModalTestSetup();
  }

  it("인덱싱 상태가 failed일 때 실패 안내 문구를 표시해야 한다", () => {
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [],
      totalHits: 0,
      indexState: "failed",
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    const statusEl = (modal as any).statusEl;
    expect(statusEl.setText).toHaveBeenCalledWith("인덱스 생성에 실패했습니다. 플러그인을 다시 로드해주세요.");
    expect(statusEl.style.display).toBe("block");
  });

  it("폴더 검색 모드에서 idle 상태일 때 모드 전환 힌트 안내를 표시해야 한다", () => {
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "folder",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    const statusEl = (modal as any).statusEl;
    expect(statusEl.setText).toHaveBeenCalledWith(
      "폴더 검색 모드입니다. (파일을 검색하려면 Tab 키를 누르세요)"
    );
    expect(statusEl.style.display).toBe("block");
  });

  it("인덱스 상태가 변경되면 현재 query로 다시 검색하고 닫힌 뒤에는 구독을 해제한다", () => {
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();
    let stateListener: (() => void) | undefined;
    const unsubscribe = vi.fn();
    (mockSearchCoordinator as unknown as {
      subscribeIndexState: (listener: () => void) => () => void;
    }).subscribeIndexState = vi.fn().mockImplementation((listener: () => void) => {
      stateListener = listener;
      return unsubscribe;
    });
    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [],
      totalHits: 0,
      indexState: "building",
    });
    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();
    const inputEl = (modal as any).inputEl;
    inputEl.value = "latest query";
    vi.mocked(mockSearchCoordinator.searchUnified).mockClear();
    stateListener?.();

    expect(mockSearchCoordinator.searchUnified).toHaveBeenCalledWith(
      "latest query",
      mockApp.workspace,
      mockApp.vault
    );

    modal.onClose();
    vi.mocked(mockSearchCoordinator.searchUnified).mockClear();
    stateListener?.();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(mockSearchCoordinator.searchUnified).not.toHaveBeenCalled();
  });

  it("navigation rejection을 최상위 경계에서 처리하고 Notice를 표시한다", async () => {
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();
    const note = {
      kind: "note" as const,
      key: "note:broken.md",
      file: { path: "broken.md", basename: "broken", extension: "md" } as TFile,
      score: 1,
      title: "broken",
      path: "broken.md",
    };
    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "notes", label: "Notes", items: [note] }],
      totalHits: 1,
      indexState: "ready",
    });
    const error = new Error("navigation failed");
    vi.mocked(mockNavigationService.openNote).mockRejectedValue(error);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );
    modal.onOpen();

    await expect(
      (modal as unknown as { executeSelectedItem: () => Promise<void> })
        .executeSelectedItem()
    ).resolves.toBeUndefined();

    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("[leaf-search]"),
      error
    );
    expect(Notice).toHaveBeenCalledWith("탐색 작업에 실패했습니다.");
    consoleError.mockRestore();
  });

  it("설정 기반 background reveal rejection을 처리하고 Notice를 표시한다", async () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();
    const note = {
      kind: "note" as const,
      key: "note:background.md",
      file: {
        path: "background.md",
        basename: "background",
        extension: "md",
      } as TFile,
      score: 1,
      title: "background",
      path: "background.md",
    };
    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "notes", label: "Notes", items: [note] }],
      totalHits: 1,
      indexState: "ready",
    });
    const error = new Error("background reveal failed");
    mockRevealAdapter.revealFile = vi.fn().mockRejectedValue(error);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
      undefined,
      {
        language: "ko",
        defaultSearchMode: "unified",
        revealInExplorerOnOpen: true,
      }
    );
    modal.onOpen();

    await (
      modal as unknown as { executeSelectedItem: () => Promise<void> }
    ).executeSelectedItem();
    await Promise.resolve();

    expect(mockRevealAdapter.revealFile).toHaveBeenCalledWith(note.file, {
      focusTarget: false,
    });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("[leaf-search]"),
      error
    );
    expect(Notice).toHaveBeenCalledWith("탐색 작업에 실패했습니다.");
    consoleError.mockRestore();
  });

  it("설정 기반 background reveal 취소는 로그와 Notice 없이 종료한다", async () => {
    vi.mocked(Notice).mockClear();
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();
    const note = {
      kind: "note" as const,
      key: "note:cancelled.md",
      file: {
        path: "cancelled.md",
        basename: "cancelled",
        extension: "md",
      } as TFile,
      score: 1,
      title: "cancelled",
      path: "cancelled.md",
    };
    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "notes", label: "Notes", items: [note] }],
      totalHits: 1,
      indexState: "ready",
    });
    mockRevealAdapter.revealFile = vi.fn().mockResolvedValue({
      revealed: false,
      cancelled: true,
      reason: "Reveal request was superseded",
    });
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
      undefined,
      {
        language: "ko",
        defaultSearchMode: "unified",
        revealInExplorerOnOpen: true,
      }
    );
    modal.onOpen();

    await (
      modal as unknown as { executeSelectedItem: () => Promise<void> }
    ).executeSelectedItem();
    await Promise.resolve();

    expect(consoleWarn).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(Notice).not.toHaveBeenCalled();
    consoleWarn.mockRestore();
    consoleError.mockRestore();
  });
});

describe("NavigationService 예외 및 fallback 안전 처리", () => {
  beforeEach(() => {
    setLocale("ko");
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
