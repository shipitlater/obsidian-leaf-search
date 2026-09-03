import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TFile, WorkspaceLeaf } from "obsidian";
import { setLocale } from "../src/i18n/i18n";
import { SearchModal } from "../src/modal/SearchModal";
import { createModalTestSetup } from "./helpers/modalTestSetup";
import type { OpenTabResult } from "../src/search/searchTypes";

vi.mock("obsidian", async () => {
  const { createObsidianModule } = await import("./helpers/obsidianTestDouble");
  return createObsidianModule();
});

interface SearchModalTestInternals {
  inputEl: {
    value: string;
    addEventListener: {
      mock: {
        calls: Array<[string, EventListener]>;
      };
    };
  };
  state: {
    isComposing: boolean;
  };
}

function getSearchModalInternals(modal: SearchModal): SearchModalTestInternals {
  return modal as unknown as SearchModalTestInternals;
}

function getRegisteredListener(
  inputEl: SearchModalTestInternals["inputEl"],
  type: string
): EventListener {
  const listener = inputEl.addEventListener.mock.calls.find(
    ([eventType]) => eventType === type
  )?.[1];
  if (!listener) {
    throw new Error(`${type} 이벤트 리스너를 찾을 수 없습니다.`);
  }
  return listener;
}

describe("SearchModal", () => {
  beforeEach(() => {
    setLocale("ko");
    (SearchModal as any).queryHistory = [];
    (SearchModal as any).lastQuery = "";
  });
  function createSetup() {
    return createModalTestSetup();
  }

  it("초기 모드가 올바르게 설정되어 생성되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "folder",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    expect((modal as unknown as { state: { mode: string } }).state.mode).toBe("folder");
  });

  it("close 요청 즉시 소유자 정리 콜백을 한 번 호출한다", () => {
    vi.useFakeTimers();
    try {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();
      const onClose = vi.fn();
      const modal = new SearchModal(
        mockApp,
        "folder",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
        onClose
      );

      modal.onOpen();
      modal.close();

      expect(onClose).toHaveBeenCalledOnce();
      vi.runAllTimers();
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("requestAnimationFrame이 중단되어도 close fallback으로 실제 모달을 닫는다", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    try {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();
      const modal = new SearchModal(
        mockApp,
        "folder",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );
      const onCloseSpy = vi.spyOn(modal, "onClose");

      modal.onOpen();
      modal.close();

      expect(onCloseSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(50);
      expect(onCloseSpy).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("백그라운드 문서에서는 requestAnimationFrame을 기다리지 않고 닫는다", () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    try {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();
      const modal = new SearchModal(
        mockApp,
        "folder",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );
      const onCloseSpy = vi.spyOn(modal, "onClose");

      modal.onOpen();
      const inputEl = (modal as any).inputEl as {
        ownerDocument: { defaultView: { document: { visibilityState: string } } };
      };
      inputEl.ownerDocument.defaultView.document = { visibilityState: "hidden" };
      modal.close();

      expect(onCloseSpy).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("folder 모드 onOpen 호출 시 searchCoordinator.searchFolders가 수행되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "folder",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();
    expect(mockSearchCoordinator.searchFolders).toHaveBeenCalledWith("", []);
  });

  it("unified 모드 onOpen 호출 시 searchCoordinator.searchUnified가 수행되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const mockTabResult: OpenTabResult = {
      kind: "open-tab",
      key: "tab-1",
      leaf: {} as WorkspaceLeaf,
      file: {} as TFile,
      score: 1000,
      title: "Test Note",
      path: "Test Note.md",
      lastActivatedAt: 1000,
    };

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "open-tabs", label: "Open Tabs", items: [mockTabResult] }],
      totalHits: 1,
      indexState: "ready",
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();
    expect(mockSearchCoordinator.searchUnified).toHaveBeenCalledWith("", mockApp.workspace, mockApp.vault);
  });

  it("검색어가 있는 통합 검색만 expanded class를 사용하고 나머지는 compact class를 사용한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();
    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );
    modal.onOpen();
    const resultsEl = (modal as any).resultsEl;

    expect(resultsEl.addClass).toHaveBeenCalledWith("is-compact");

    (modal as any).state.query = "  검색어  ";
    (modal as any).performSearch();
    expect(resultsEl.addClass).toHaveBeenCalledWith("is-expanded");

    (modal as any).state.mode = "folder";
    (modal as any).performSearch();
    expect(resultsEl.addClass).toHaveBeenLastCalledWith("is-compact");

    (modal as any).state.mode = "tabs";
    (modal as any).performSearch();
    expect(resultsEl.addClass).toHaveBeenLastCalledWith("is-compact");
  });

  it("한글 IME 조합 중에도 입력 필드의 전체 값으로 검색해야 한다", () => {
    vi.useFakeTimers();

    try {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      vi.mocked(mockSearchCoordinator.searchUnified).mockClear();

      const { inputEl, state } = getSearchModalInternals(modal);
      const compositionStartHandler = getRegisteredListener(
        inputEl,
        "compositionstart"
      );
      const inputHandler = getRegisteredListener(inputEl, "input");

      compositionStartHandler({} as Event);
      inputEl.value = "개선";
      inputHandler({} as Event);
      vi.advanceTimersByTime(50);

      expect(mockSearchCoordinator.searchUnified).toHaveBeenCalledWith(
        "개선",
        mockApp.workspace,
        mockApp.vault
      );
      expect(state.isComposing).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("한글 IME 조합 종료 시 최종 값으로 검색하고 조합 상태를 해제해야 한다", () => {
    vi.useFakeTimers();

    try {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      vi.mocked(mockSearchCoordinator.searchUnified).mockClear();

      const { inputEl, state } = getSearchModalInternals(modal);
      const compositionStartHandler = getRegisteredListener(
        inputEl,
        "compositionstart"
      );
      const compositionEndHandler = getRegisteredListener(
        inputEl,
        "compositionend"
      );

      compositionStartHandler({} as Event);
      inputEl.value = "개선";
      compositionEndHandler({} as Event);
      vi.advanceTimersByTime(50);

      expect(mockSearchCoordinator.searchUnified).toHaveBeenCalledWith(
        "개선",
        mockApp.workspace,
        mockApp.vault
      );
      expect(state.isComposing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("한글 IME 조합 중 Enter 입력은 결과를 실행하지 않아야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const mockNoteResult = {
      kind: "note" as const,
      key: "note:ime",
      file: { path: "개선.md" } as TFile,
      score: 100,
      title: "개선",
      path: "개선.md",
    };

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "notes", label: "Notes", items: [mockNoteResult] }],
      totalHits: 1,
      indexState: "ready",
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );
    const closeSpy = vi.spyOn(modal, "close");

    modal.onOpen();

    const { inputEl } = getSearchModalInternals(modal);
    const compositionStartHandler = getRegisteredListener(
      inputEl,
      "compositionstart"
    );
    const keydownHandler = getRegisteredListener(inputEl, "keydown");
    const enterEvent = {
      key: "Enter",
      isComposing: false,
      preventDefault: vi.fn(),
    } as unknown as Event;

    compositionStartHandler({} as Event);
    keydownHandler(enterEvent);

    expect(closeSpy).not.toHaveBeenCalled();
    expect(mockNavigationService.openNote).not.toHaveBeenCalled();
  });

  it("ESC 입력 시 inputEl이 즉시 DOM에서 분리되고 다음 프레임에 모달이 닫혀야 한다", async () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );
    const onCloseSpy = vi.spyOn(modal, "onClose");

    modal.onOpen();

    const { inputEl } = getSearchModalInternals(modal);
    const keydownHandler = getRegisteredListener(inputEl, "keydown");

    const escEvent = {
      key: "Escape",
      isComposing: false,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as KeyboardEvent;

    keydownHandler(escEvent);

    expect(escEvent.preventDefault).toHaveBeenCalled();
    // The input detaches immediately to end composition.
    expect((inputEl as any).remove).toHaveBeenCalledTimes(1);
    // onClose waits for the animation frame.
    expect(onCloseSpy).not.toHaveBeenCalled();

    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 10);
      }
    });

    expect(onCloseSpy).toHaveBeenCalledTimes(1);
  });

  it("modal.close() 직접 호출 시 inputEl이 먼저 detach되고 RAF 이후 닫혀야 한다", async () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );
    const onCloseSpy = vi.spyOn(modal, "onClose");

    modal.onOpen();

    const { inputEl } = getSearchModalInternals(modal);

    modal.close();

    expect((inputEl as any).remove).toHaveBeenCalledTimes(1);
    expect(onCloseSpy).not.toHaveBeenCalled();

    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 10);
      }
    });

    expect(onCloseSpy).toHaveBeenCalledTimes(1);
  });

  it("modal.onClose() 호출 시 isComposing이 false로 확실하게 초기화되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();
    (modal as any).state.isComposing = true;

    modal.onClose();

    expect((modal as any).state.isComposing).toBe(false);
  });

  it("폴더 검색 모드에서 일치하는 결과가 있을 때 status가 ready로 설정되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const mockFolderResult = {
      kind: "folder" as const,
      key: "folder:Projects",
      folder: {} as any,
      score: 100,
      title: "Projects",
      parentPath: "",
    };

    vi.mocked(mockSearchCoordinator.searchFolders).mockReturnValue({
      id: "folders",
      label: "Folders",
      items: [mockFolderResult],
    });

    const modal = new SearchModal(
      mockApp,
      "folder",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    expect((modal as any).state.status).toBe("ready");
    const statusEl = (modal as any).statusEl;
    expect(statusEl.style.display).toBe("none");
  });

  it("빈 쿼리로 최근 파일(MRU) 섹션이 반환될 때 status가 ready로 설정되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const recentResult = {
      kind: "note" as const,
      key: "note:mru-1",
      file: {} as any,
      score: 0,
      title: "Recent Note",
      path: "Notes/Recent Note.md",
    };

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [
        {
          id: "notes",
          label: "Files",
          items: [recentResult],
          total: 1,
          isRecent: true,
        },
      ],
      totalHits: 1,
      indexState: "ready" as const,
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    expect(mockSearchCoordinator.searchUnified).toHaveBeenCalled();
    expect((modal as any).state.status).toBe("ready");
    const statusEl = (modal as any).statusEl;
    expect(statusEl.style.display).toBe("none");
  });

  it("빈 쿼리에서 최근 파일 섹션이 비어 있으면 기존과 같이 idle 상태를 유지해야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [],
      totalHits: 0,
      indexState: "ready" as const,
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    expect((modal as any).state.status).toBe("idle");
    const statusEl = (modal as any).statusEl;
    expect(statusEl.style.display).not.toBe("none");
  });

  it("한글 IME 조합 중 ArrowDown/ArrowUp 입력 시 LeafSearch 탐색이 실행되지 않고 선택 인덱스가 유지되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const mockItems = [
      { kind: "note" as const, key: "note:1", file: {} as any, score: 100, title: "Note 1", path: "Note 1.md" },
      { kind: "note" as const, key: "note:2", file: {} as any, score: 90, title: "Note 2", path: "Note 2.md" },
      { kind: "note" as const, key: "note:3", file: {} as any, score: 80, title: "Note 3", path: "Note 3.md" },
    ];

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "notes", label: "Notes", items: mockItems }],
      totalHits: 3,
      indexState: "ready",
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();
    expect((modal as any).state.selectedIndex).toBe(0);

    const { inputEl } = getSearchModalInternals(modal);
    const compositionStartHandler = getRegisteredListener(
      inputEl,
      "compositionstart"
    );
    const keydownHandler = getRegisteredListener(inputEl, "keydown");

    // Start IME composition.
    compositionStartHandler({} as Event);

    const arrowDownEvent = {
      key: "ArrowDown",
      isComposing: true,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as KeyboardEvent;

    keydownHandler(arrowDownEvent);

    // Selection stays at zero while the IME owns the arrow key.
    expect((modal as any).state.selectedIndex).toBe(0);
    // The native IME can confirm text because default handling stays enabled.
    expect(arrowDownEvent.preventDefault).not.toHaveBeenCalled();
  });

  it("동일 검색어로 검색 재수행(compositionend 등) 시 이미 선택된 유효한 selectedIndex가 보존되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const mockItems = [
      { kind: "note" as const, key: "note:1", file: {} as any, score: 100, title: "Note 1", path: "Note 1.md" },
      { kind: "note" as const, key: "note:2", file: {} as any, score: 90, title: "Note 2", path: "Note 2.md" },
      { kind: "note" as const, key: "note:3", file: {} as any, score: 80, title: "Note 3", path: "Note 3.md" },
    ];

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "notes", label: "Notes", items: mockItems }],
      totalHits: 3,
      indexState: "ready",
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    const { inputEl } = getSearchModalInternals(modal);
    const keydownHandler = getRegisteredListener(inputEl, "keydown");

    // Move to index two with two ArrowDown presses outside composition.
    keydownHandler({ key: "ArrowDown", isComposing: false, preventDefault: vi.fn() } as unknown as KeyboardEvent);
    keydownHandler({ key: "ArrowDown", isComposing: false, preventDefault: vi.fn() } as unknown as KeyboardEvent);
    expect((modal as any).state.selectedIndex).toBe(2);

    // Repeat the same search as compositionend or an async state update would.
    (modal as any).performSearch();

    // The repeated search must preserve index two.
    expect((modal as any).state.selectedIndex).toBe(2);
  });

  it("디바운스 타이머 대기 중 Tab 키 입력 시 최신 inputEl.value로 즉시 동기화되어 전환된 모드로 검색되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();
    vi.mocked(mockSearchCoordinator.searchFolders).mockClear();
    vi.mocked(mockSearchCoordinator.searchUnified).mockClear();

    // Change the input while its debounced search is still pending.
    const inputEl = (modal as any).inputEl;
    inputEl.value = "my folder query";

    // Switch modes before the debounce fires.
    const tabEvent = {
      key: "Tab",
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;

    const keydownHandler = getRegisteredListener(inputEl, "keydown");

    keydownHandler(tabEvent);

    expect(tabEvent.preventDefault).toHaveBeenCalled();
    // Folder mode immediately searches with the current query.
    expect(mockSearchCoordinator.searchFolders).toHaveBeenCalledWith(
      "my folder query",
      expect.anything()
    );
    // Existing input is selected for quick replacement.
    expect(inputEl.select).toHaveBeenCalled();
  });

  it("항목 선택 시 모달이 먼저 닫히고 지연 후 대상 네비게이션이 실행되어야 한다", async () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    const mockNoteResult = {
      kind: "note" as const,
      key: "note:1",
      file: { path: "test.md", basename: "test", extension: "md" } as TFile,
      score: 100,
      title: "test",
      path: "test.md",
    };

    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "notes", label: "Notes", items: [mockNoteResult] }],
      totalHits: 1,
      indexState: "ready",
    });

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    const closeSpy = vi.spyOn(modal, "close");
    const executionOrder: string[] = [];

    closeSpy.mockImplementation(() => {
      executionOrder.push("modal.close");
    });

    vi.mocked(mockNavigationService.openNote).mockImplementation(async () => {
      executionOrder.push("navigationService.openNote");
    });

    modal.onOpen();

    const enterEvent = {
      key: "Enter",
      isComposing: false,
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;

    const inputEl = (modal as any).inputEl;
    const keydownHandler = getRegisteredListener(inputEl, "keydown");

    keydownHandler(enterEvent);

    // Let microtasks and animation frames settle.
    await new Promise((r) => setTimeout(r, 10));

    expect(executionOrder).toEqual(["modal.close", "navigationService.openNote"]);
  });

  it("tabs 모드로 열렸을 때 searchCoordinator.searchTabs가 호출되고 placeholder/badge가 올바르게 설정되어야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    (mockSearchCoordinator as any).searchTabs = vi.fn().mockReturnValue({
      id: "open-tabs",
      label: "Open Tabs",
      items: [],
    });

    const modal = new SearchModal(
      mockApp,
      "tabs",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    expect((mockSearchCoordinator as any).searchTabs).toHaveBeenCalledWith("", mockApp.workspace, mockApp.vault);
    const inputEl = (modal as any).inputEl;

    expect(inputEl.placeholder).toBe("열린 탭 검색...");
  });

  it("tabs 모드에서는 Tab 키를 눌러도 모드가 바뀌지 않아야 한다", () => {
    const {
      mockApp,
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService,
    } = createSetup();

    (mockSearchCoordinator as any).searchTabs = vi.fn().mockReturnValue({
      id: "open-tabs",
      label: "Open Tabs",
      items: [],
    });

    const modal = new SearchModal(
      mockApp,
      "tabs",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    const inputEl = (modal as any).inputEl;
    const tabEvent = {
      key: "Tab",
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;

    const keydownHandler = getRegisteredListener(inputEl, "keydown");

    keydownHandler(tabEvent);

    expect((modal as any).state.mode).toBe("tabs");
  });

  describe("Modifier 키 및 파일 열기 분기", () => {
    it("Cmd/Ctrl + Enter 입력 시 새 탭으로 문서를 열어야 한다", async () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockNoteResult = {
        kind: "note" as const,
        key: "note:1",
        file: { path: "test.md", basename: "test", extension: "md" } as TFile,
        score: 100,
        title: "test",
        path: "test.md",
      };

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: [mockNoteResult] }],
        totalHits: 1,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const cmdEnterEvent = {
        key: "Enter",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        isComposing: false,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      const inputEl = (modal as any).inputEl;
      const keydownHandler = getRegisteredListener(inputEl, "keydown");

      keydownHandler(cmdEnterEvent);

      await new Promise((r) => setTimeout(r, 10));

      expect(mockNavigationService.openNote).toHaveBeenCalledWith(mockNoteResult.file, "tab");
    });

    it("Shift + Enter 입력 시 문서를 여는 대신 File Explorer에서 reveal해야 한다", async () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockNoteResult = {
        kind: "note" as const,
        key: "note:1",
        file: { path: "test.md", basename: "test", extension: "md" } as TFile,
        score: 100,
        title: "test",
        path: "test.md",
      };

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: [mockNoteResult] }],
        totalHits: 1,
        indexState: "ready",
      });

      (mockRevealAdapter as any).revealFile = vi.fn().mockResolvedValue({
        revealed: true,
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const shiftEnterEvent = {
        key: "Enter",
        metaKey: false,
        ctrlKey: false,
        shiftKey: true,
        altKey: false,
        isComposing: false,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      const inputEl = (modal as any).inputEl;
      const keydownHandler = getRegisteredListener(inputEl, "keydown");

      keydownHandler(shiftEnterEvent);

      await new Promise((r) => setTimeout(r, 10));

      expect((mockRevealAdapter as any).revealFile).toHaveBeenCalledWith(mockNoteResult.file, {
        focusTarget: true,
      });
      expect(mockNavigationService.openNote).not.toHaveBeenCalled();
    });


    it("revealInExplorerOnOpen 설정이 true일 때 파일 열기 시 비동기로 revealFile이 함께 호출되어야 한다", async () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockNoteResult = {
        kind: "note" as const,
        key: "note:1",
        file: { path: "test.md", basename: "test", extension: "md" } as TFile,
        score: 100,
        title: "test",
        path: "test.md",
      };

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: [mockNoteResult] }],
        totalHits: 1,
        indexState: "ready",
      });

      (mockRevealAdapter as any).revealFile = vi.fn().mockResolvedValue({
        revealed: true,
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
        undefined,
        { language: "auto", defaultSearchMode: "unified", revealInExplorerOnOpen: true }
      );

      modal.onOpen();

      const enterEvent = {
        key: "Enter",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        isComposing: false,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent;

      const inputEl = (modal as any).inputEl;
      const keydownHandler = getRegisteredListener(inputEl, "keydown");

      keydownHandler(enterEvent);

      await new Promise((r) => setTimeout(r, 10));

      expect(mockNavigationService.openNote).toHaveBeenCalledWith(mockNoteResult.file);
      expect((mockRevealAdapter as any).revealFile).toHaveBeenCalledWith(mockNoteResult.file, {
        focusTarget: false,
      });
    });
  });


  describe("검색어 히스토리 (Alt + Up/Down)", () => {
    it("Alt + Up/Down을 통해 이전 검색어를 순환 탐색할 수 있어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;

      // Seed prior query history.
      (SearchModal as any).queryHistory = ["first query", "second query"];

      const keydownHandler = getRegisteredListener(inputEl, "keydown");

      // Alt+Up selects the most recent query.
      keydownHandler({
        key: "ArrowUp",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);

      expect(inputEl.value).toBe("second query");

      // Alt + Up: "first query"
      keydownHandler({
        key: "ArrowUp",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);

      expect(inputEl.value).toBe("first query");

      // Alt + Down: "second query"
      keydownHandler({
        key: "ArrowDown",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);

      expect(inputEl.value).toBe("second query");
    });

    it("Alt + Up으로 히스토리 탐색 후 Alt + Down으로 최신 히스토리를 지나면 원래의 빈 입력 상태로 되돌아와야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      inputEl.value = "";

      (SearchModal as any).queryHistory = ["query 1", "query 2"];

      const keydownHandler = getRegisteredListener(inputEl, "keydown");

      // 1. Alt + Up -> query 2
      keydownHandler({
        key: "ArrowUp",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      expect(inputEl.value).toBe("query 2");

      // 2. Alt + Up -> query 1
      keydownHandler({
        key: "ArrowUp",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      expect(inputEl.value).toBe("query 1");

      // 3. Alt + Down -> query 2
      keydownHandler({
        key: "ArrowDown",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      expect(inputEl.value).toBe("query 2");

      // Alt+Down past the newest entry restores the original empty draft.
      keydownHandler({
        key: "ArrowDown",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      expect(inputEl.value).toBe("");
      expect((modal as any).state.query).toBe("");
    });

    it("사용자가 작성 중이던 텍스트가 있을 때 Alt + Up 탐색 후 Alt + Down으로 끝까지 내려오면 작성 중이던 텍스트로 복원되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      inputEl.value = "작성 중인 검색어";

      (SearchModal as any).queryHistory = ["과거 1", "과거 2"];

      const keydownHandler = getRegisteredListener(inputEl, "keydown");

      // Alt + Up
      keydownHandler({
        key: "ArrowUp",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      expect(inputEl.value).toBe("과거 2");

      // Alt+Down restores the draft after the newest entry.
      keydownHandler({
        key: "ArrowDown",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);
      expect(inputEl.value).toBe("작성 중인 검색어");
      expect((modal as any).state.query).toBe("작성 중인 검색어");
    });

    it("Alt + Up으로 가장 오래된 히스토리를 지나면 다시 최신 히스토리로 순환해야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      inputEl.value = "";

      (SearchModal as any).queryHistory = ["first query", "second query"];

      const keydownHandler = getRegisteredListener(inputEl, "keydown");
      const pressAltUp = () =>
        keydownHandler({
          key: "ArrowUp",
          altKey: true,
          preventDefault: vi.fn(),
        } as unknown as KeyboardEvent);

      pressAltUp();
      expect(inputEl.value).toBe("second query");

      pressAltUp();
      expect(inputEl.value).toBe("first query");

      // Moving past the oldest entry wraps back to the draft.
      pressAltUp();
      expect(inputEl.value).toBe("");
    });

    it("탐색 시작 전 Alt + Down을 누르면 가장 오래된 히스토리로 이동해야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      inputEl.value = "";

      (SearchModal as any).queryHistory = ["query 1", "query 2"];

      const keydownHandler = getRegisteredListener(inputEl, "keydown");
      keydownHandler({
        key: "ArrowDown",
        altKey: true,
        preventDefault: vi.fn(),
      } as unknown as KeyboardEvent);

      expect(inputEl.value).toBe("query 1");
    });

    it("복원된 입력값이 최신 히스토리와 같으면 첫 Alt + Up이 그 이전 항목부터 표시되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      // Reopening restores a value equal to the newest history entry.
      (SearchModal as any).lastQuery = "third query";
      (SearchModal as any).queryHistory = [
        "first query",
        "second query",
        "third query",
      ];

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      expect(inputEl.value).toBe("third query");

      const keydownHandler = getRegisteredListener(inputEl, "keydown");
      const pressAltUp = () =>
        keydownHandler({
          key: "ArrowUp",
          altKey: true,
          preventDefault: vi.fn(),
        } as unknown as KeyboardEvent);

      // Duplicate skipping moves directly to the previous distinct entry.
      pressAltUp();
      expect(inputEl.value).toBe("second query");

      pressAltUp();
      expect(inputEl.value).toBe("first query");

      // Restore the original draft.
      pressAltUp();
      expect(inputEl.value).toBe("third query");

      // Continue navigation around the ring.
      pressAltUp();
      expect(inputEl.value).toBe("second query");
    });

    it("빈 입력에서 Alt + Down을 반복하면 draft 복원을 지나 다시 가장 오래된 히스토리로 순환해야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      inputEl.value = "";

      (SearchModal as any).queryHistory = ["query 1", "query 2"];

      const keydownHandler = getRegisteredListener(inputEl, "keydown");
      const pressAltDown = () =>
        keydownHandler({
          key: "ArrowDown",
          altKey: true,
          preventDefault: vi.fn(),
        } as unknown as KeyboardEvent);

      pressAltDown();
      expect(inputEl.value).toBe("query 1");

      pressAltDown();
      expect(inputEl.value).toBe("query 2");

      // Moving past the newest entry restores the draft.
      pressAltDown();
      expect(inputEl.value).toBe("");

      // Moving down from the draft wraps to the oldest entry.
      pressAltDown();
      expect(inputEl.value).toBe("query 1");
    });

    it("입력값이 최신 히스토리와 같으면 동일값 스킵으로 draft 없이 이전 항목부터 순환해야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      inputEl.value = "second query";

      (SearchModal as any).queryHistory = ["first query", "second query"];

      const keydownHandler = getRegisteredListener(inputEl, "keydown");
      const pressAltUp = () =>
        keydownHandler({
          key: "ArrowUp",
          altKey: true,
          preventDefault: vi.fn(),
        } as unknown as KeyboardEvent);

      // Skip the newest entry because it equals the current input.
      pressAltUp();
      expect(inputEl.value).toBe("first query");

      // Restore the draft that shares the newest value.
      pressAltUp();
      expect(inputEl.value).toBe("second query");

      // Resume the ring after skipping the duplicate.
      pressAltUp();
      expect(inputEl.value).toBe("first query");
    });

    it("탐색 중 입력값을 직접 수정하면 탐색이 종료되어 최신 항목부터 다시 시작하고 새 draft가 복원되어야 한다", () => {
      vi.useFakeTimers();

      try {
        const {
          mockApp,
          mockSearchCoordinator,
          mockRevealAdapter,
          mockNavigationService,
        } = createSetup();

        const modal = new SearchModal(
          mockApp,
          "unified",
          mockSearchCoordinator,
          mockRevealAdapter,
          mockNavigationService
        );

        modal.onOpen();
        const inputEl = (modal as any).inputEl;
        inputEl.value = "second query";

        (SearchModal as any).queryHistory = ["first query", "second query"];

        const keydownHandler = getRegisteredListener(inputEl, "keydown");
        const pressAltUp = () =>
          keydownHandler({
            key: "ArrowUp",
            altKey: true,
            preventDefault: vi.fn(),
          } as unknown as KeyboardEvent);

        // Duplicate skipping starts at the previous entry.
        pressAltUp();
        expect(inputEl.value).toBe("first query");

        // Direct input ends the current history navigation session.
        inputEl.value = "zzz";
        const inputHandler = getRegisteredListener(inputEl, "input");
        inputHandler({} as Event);
        vi.advanceTimersByTime(50);

        // A new history session starts from the newest entry.
        pressAltUp();
        expect(inputEl.value).toBe("second query");

        pressAltUp();
        expect(inputEl.value).toBe("first query");

        // Restore the new draft.
        pressAltUp();
        expect(inputEl.value).toBe("zzz");
      } finally {
        vi.useRealTimers();
      }
    });

    it("재오픈 후 입력을 직접 수정한 뒤 Up 탐색하면 draft 복원과 순환이 유지되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      (SearchModal as any).lastQuery = "third query";
      (SearchModal as any).queryHistory = [
        "first query",
        "second query",
        "third query",
      ];

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      const inputEl = (modal as any).inputEl;

      // Edit the draft before history navigation begins.
      inputEl.value = "ca";

      const keydownHandler = getRegisteredListener(inputEl, "keydown");
      const pressAltUp = () =>
        keydownHandler({
          key: "ArrowUp",
          altKey: true,
          preventDefault: vi.fn(),
        } as unknown as KeyboardEvent);

      pressAltUp();
      expect(inputEl.value).toBe("third query");

      pressAltUp();
      expect(inputEl.value).toBe("second query");

      pressAltUp();
      expect(inputEl.value).toBe("first query");

      // Restore the edited draft.
      pressAltUp();
      expect(inputEl.value).toBe("ca");

      // Moving past the draft wraps to the newest entry.
      pressAltUp();
      expect(inputEl.value).toBe("third query");
    });
  });

  describe("검색어 히스토리 저장", () => {
    it("모달을 닫으면 입력값이 히스토리에 저장되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      (modal as any).inputEl.value = "saved query";

      modal.close();

      const history = (SearchModal as any).queryHistory;
      expect(history[history.length - 1]).toBe("saved query");
    });

    it("결과를 Enter로 실행해 닫을 때도 히스토리에 저장되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = [
        {
          kind: "note" as const,
          key: "note:1",
          file: { path: "Note 1.md" } as any,
          score: 100,
          title: "Note 1",
          path: "Note 1.md",
        },
      ];
      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 1,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();
      (modal as any).inputEl.value = "executed query";
      (modal as any).performSearch();

      const keydownHandler = getRegisteredListener((modal as any).inputEl, "keydown");
      keydownHandler({
        key: "Enter",
        isComposing: false,
        preventDefault: vi.fn(),
      } as unknown as Event);

      const history = (SearchModal as any).queryHistory;
      expect(history[history.length - 1]).toBe("executed query");
    });

    it("빈 입력이나 직전 항목과 동일한 입력으로 닫으면 저장하지 않아야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      (SearchModal as any).queryHistory = ["existing"];

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      // Close with empty input.
      (modal as any).inputEl.value = "";
      modal.close();
      expect((SearchModal as any).queryHistory).toEqual(["existing"]);

      // Close with input equal to the latest history entry.
      const modal2 = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );
      modal2.onOpen();
      (modal2 as any).inputEl.value = "existing";
      modal2.close();
      expect((SearchModal as any).queryHistory).toEqual(["existing"]);
    });
  });

  describe("Footer 단축키 가이드", () => {
    it("통합 검색 모드에서는 열기, 모드 전환, 새 탭, 탐색기 보기, 히스토리, 닫기 가이드가 모두 표시되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const footerEl = (modal as any).footerEl;
      expect(footerEl).toBeDefined();

      // The unified footer exposes all seven supported actions.
      const itemEls = (footerEl.createSpan as any).mock.results.map(
        (r: any) => r.value
      );
      expect(itemEls.length).toBe(7);

      // Each action has separate key and description elements.
      for (const itemEl of itemEls) {
        const childCls = itemEl.createSpan.mock.calls.map(
          (c: any) => c[0]?.cls
        );
        expect(childCls).toEqual([
          "leaf-search-footer-key",
          "leaf-search-footer-desc",
        ]);
      }
    });

    it("폴더 검색 모드에서는 새 탭 및 탐색기 보기 modifier가 제외되고 열기, 빠른 열기, 모드 전환, 히스토리, 닫기만 표시되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "folder",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const footerEl = (modal as any).footerEl;
      expect(footerEl).toBeDefined();

      const spans = (footerEl.createSpan as any).mock.calls;
      const itemSpans = spans.filter(
        (c: any) => c[0]?.cls === "leaf-search-footer-item"
      );
      expect(itemSpans.length).toBe(5);
    });

    it("탭 전환 모드에서는 Tab 모드 전환이 제외되고 6개 단축키만 표시되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal = new SearchModal(
        mockApp,
        "tabs",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const footerEl = (modal as any).footerEl;
      const spans = (footerEl.createSpan as any).mock.calls;
      const itemSpans = spans.filter(
        (c: any) => c[0]?.cls === "leaf-search-footer-item"
      );
      expect(itemSpans.length).toBe(6);
    });
  });

  describe("마우스 호버 선택 최적화", () => {
    it("동일 인덱스로 onHoverItem 호출 시 updateSelectionOnly가 중복 실행되지 않아야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = [
        {
          kind: "note" as const,
          key: "note:1",
          file: {} as any,
          score: 100,
          title: "Note 1",
          path: "Note 1.md",
        },
        {
          kind: "note" as const,
          key: "note:2",
          file: {} as any,
          score: 90,
          title: "Note 2",
          path: "Note 2.md",
        },
      ];

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 2,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      // Selection starts at index zero.
      expect((modal as any).state.selectedIndex).toBe(0);

      const updateSelectionSpy = vi.spyOn(modal as any, "updateSelectionOnly");

      // Capture the hover callback passed to ResultRenderer.
      const renderSectionsSpy = vi.spyOn((modal as any).resultRenderer, "renderSections");
      modal.onOpen(); // Render again with the captured callback.
      const onHoverCallback = renderSectionsSpy.mock.calls[
        renderSectionsSpy.mock.calls.length - 1
      ]![3] as (index: number) => void;

      // Hovering the selected index should hit the no-op guard.
      onHoverCallback(0);
      expect(updateSelectionSpy).not.toHaveBeenCalled();

      // Hovering index one should update selection normally.
      onHoverCallback(1);
      expect((modal as any).state.selectedIndex).toBe(1);
      expect(updateSelectionSpy).toHaveBeenCalledWith(false);
    });
  });

  describe("결과 빠른 선택 단축키 (Cmd/Ctrl + 1-0)", () => {
    it("Cmd/Ctrl + 1을 누르면 1번째 결과(인덱스 0)가 바로 실행되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = Array.from({ length: 12 }, (_, i) => ({
        kind: "note" as const,
        key: `note:${i + 1}`,
        file: { path: `Note ${i + 1}.md` } as any,
        score: 100 - i,
        title: `Note ${i + 1}`,
        path: `Note ${i + 1}.md`,
      }));

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 12,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const executeSpy = vi.spyOn(modal as any, "executeSelectedItem");

      // Capture the input keydown listener.
      const keydownHandler = (modal as any).inputEl.addEventListener.mock.calls.find(
        (call: any) => call[0] === "keydown"
      )?.[1];

      expect(keydownHandler).toBeDefined();

      const event1 = {
        key: "1",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      };

      keydownHandler(event1);

      expect(event1.preventDefault).toHaveBeenCalled();
      expect((modal as any).state.selectedIndex).toBe(0);
      expect(executeSpy).toHaveBeenCalledWith({ isShift: false });
    });

    it("Cmd/Ctrl + 0을 누르면 10번째 결과(인덱스 9)가 바로 실행되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = Array.from({ length: 12 }, (_, i) => ({
        kind: "note" as const,
        key: `note:${i + 1}`,
        file: { path: `Note ${i + 1}.md` } as any,
        score: 100 - i,
        title: `Note ${i + 1}`,
        path: `Note ${i + 1}.md`,
      }));

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 12,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const executeSpy = vi.spyOn(modal as any, "executeSelectedItem");
      const keydownHandler = (modal as any).inputEl.addEventListener.mock.calls.find(
        (call: any) => call[0] === "keydown"
      )?.[1];

      const event0 = {
        key: "0",
        metaKey: false,
        ctrlKey: true, // Windows Ctrl
        altKey: false,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      };

      keydownHandler(event0);

      expect(event0.preventDefault).toHaveBeenCalled();
      expect((modal as any).state.selectedIndex).toBe(9);
      expect(executeSpy).toHaveBeenCalledWith({ isShift: false });
    });

    it("Cmd/Ctrl + Shift + 숫자 입력 시 isShift: true 옵션으로 실행되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = [
        {
          kind: "note" as const,
          key: "note:1",
          file: { path: "Note 1.md" } as any,
          score: 100,
          title: "Note 1",
          path: "Note 1.md",
        },
        {
          kind: "note" as const,
          key: "note:2",
          file: { path: "Note 2.md" } as any,
          score: 90,
          title: "Note 2",
          path: "Note 2.md",
        },
      ];

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 2,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const executeSpy = vi.spyOn(modal as any, "executeSelectedItem");
      const keydownHandler = (modal as any).inputEl.addEventListener.mock.calls.find(
        (call: any) => call[0] === "keydown"
      )?.[1];

      const eventShift2 = {
        key: "@", // Browsers report @ as the key for Shift+2.
        code: "Digit2",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: true,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      };

      keydownHandler(eventShift2);

      expect(eventShift2.preventDefault).toHaveBeenCalled();
      expect((modal as any).state.selectedIndex).toBe(1);
      expect(executeSpy).toHaveBeenCalledWith({ isShift: true });
    });

    it("Numpad 숫자 키패드 입력 시에도 해당 인덱스가 정상 실행되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = [
        {
          kind: "note" as const,
          key: "note:1",
          file: { path: "Note 1.md" } as any,
          score: 100,
          title: "Note 1",
          path: "Note 1.md",
        },
        {
          kind: "note" as const,
          key: "note:2",
          file: { path: "Note 2.md" } as any,
          score: 90,
          title: "Note 2",
          path: "Note 2.md",
        },
      ];

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 2,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const executeSpy = vi.spyOn(modal as any, "executeSelectedItem");
      const keydownHandler = (modal as any).inputEl.addEventListener.mock.calls.find(
        (call: any) => call[0] === "keydown"
      )?.[1];

      const eventNumpad1 = {
        key: "1",
        code: "Numpad1",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      };

      keydownHandler(eventNumpad1);

      expect(eventNumpad1.preventDefault).toHaveBeenCalled();
      expect((modal as any).state.selectedIndex).toBe(0);
      expect(executeSpy).toHaveBeenCalledWith({ isShift: false });
    });

    it("결과 개수를 초과하는 숫자 단축키 입력 시 무시되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = [
        {
          kind: "note" as const,
          key: "note:1",
          file: { path: "Note 1.md" } as any,
          score: 100,
          title: "Note 1",
          path: "Note 1.md",
        },
      ];

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 1,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const executeSpy = vi.spyOn(modal as any, "executeSelectedItem");
      const keydownHandler = (modal as any).inputEl.addEventListener.mock.calls.find(
        (call: any) => call[0] === "keydown"
      )?.[1];

      const eventOutOfRange = {
        key: "5",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      };

      keydownHandler(eventOutOfRange);

      expect(eventOutOfRange.preventDefault).not.toHaveBeenCalled();
      expect(executeSpy).not.toHaveBeenCalled();
    });

    it("IME 한글 조합 중이거나 Alt 키가 함께 눌린 경우 단축키가 실행되지 않아야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const mockItems = [
        {
          kind: "note" as const,
          key: "note:1",
          file: { path: "Note 1.md" } as any,
          score: 100,
          title: "Note 1",
          path: "Note 1.md",
        },
      ];

      vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({
        sections: [{ id: "notes", label: "Notes", items: mockItems }],
        totalHits: 1,
        indexState: "ready",
      });

      const modal = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal.onOpen();

      const executeSpy = vi.spyOn(modal as any, "executeSelectedItem");
      const keydownHandler = (modal as any).inputEl.addEventListener.mock.calls.find(
        (call: any) => call[0] === "keydown"
      )?.[1];

      // Keep IME composition active.
      (modal as any).state.isComposing = true;
      const eventComposing = {
        key: "1",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      };
      keydownHandler(eventComposing);
      expect(executeSpy).not.toHaveBeenCalled();

      // Include Alt in the composing key event.
      (modal as any).state.isComposing = false;
      const eventWithAlt = {
        key: "1",
        metaKey: true,
        ctrlKey: false,
        altKey: true,
        shiftKey: false,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      };
      keydownHandler(eventWithAlt);
      expect(executeSpy).not.toHaveBeenCalled();
    });
  });

  describe("마지막 검색어 보존 및 재오픈 텍스트 선택", () => {
    beforeEach(() => {
      (SearchModal as any).lastQuery = "";
    });

    it("모달을 닫았을 때 입력창의 검색어가 저장되고, 새 모달을 열었을 때 이전 검색어가 복원되고 select가 호출되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal1 = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal1.onOpen();
      const inputEl1 = (modal1 as any).inputEl;
      inputEl1.value = "이전 검색어";

      modal1.close();

      const modal2 = new SearchModal(
        mockApp,
        "folder",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal2.onOpen();
      const inputEl2 = (modal2 as any).inputEl;

      expect(inputEl2.value).toBe("이전 검색어");
      expect((modal2 as any).state.query).toBe("이전 검색어");
      expect(inputEl2.select).toHaveBeenCalled();
      expect(mockSearchCoordinator.searchFolders).toHaveBeenCalledWith("이전 검색어", expect.anything());
    });

    it("한글 조합 중 닫힌 경우에도 조합 중이던 텍스트가 다음 모달에 복원되어야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal1 = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal1.onOpen();
      const inputEl1 = (modal1 as any).inputEl;
      (modal1 as any).state.isComposing = true;
      inputEl1.value = "조합중인글자";

      modal1.close();

      const modal2 = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal2.onOpen();
      const inputEl2 = (modal2 as any).inputEl;

      expect(inputEl2.value).toBe("조합중인글자");
      expect((modal2 as any).state.query).toBe("조합중인글자");
      expect(inputEl2.select).toHaveBeenCalled();
      expect(mockSearchCoordinator.searchUnified).toHaveBeenCalledWith("조합중인글자", expect.anything(), expect.anything());
    });

    it("빈 검색어 상태로 닫힌 경우 다음 모달에서 빈 상태로 열리고 select가 호출되지 않아야 한다", () => {
      const {
        mockApp,
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService,
      } = createSetup();

      const modal1 = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal1.onOpen();
      const inputEl1 = (modal1 as any).inputEl;
      inputEl1.value = "";

      modal1.close();

      const modal2 = new SearchModal(
        mockApp,
        "unified",
        mockSearchCoordinator,
        mockRevealAdapter,
        mockNavigationService
      );

      modal2.onOpen();
      const inputEl2 = (modal2 as any).inputEl;

      expect(inputEl2.value).toBe("");
      expect((modal2 as any).state.query).toBe("");
      expect(inputEl2.select).not.toHaveBeenCalled();
    });
  });

  describe("prompt 레이아웃 병용", () => {
    it("onOpen 시 modalEl에 leaf-search-modal과 prompt를 함께 부여한다", () => {
      const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();
      const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
      modal.onOpen();
      const modalEl = (modal as any).modalEl;
      expect(modalEl.addClass).toHaveBeenCalledWith("leaf-search-modal");
      expect(modalEl.addClass).toHaveBeenCalledWith("prompt");
    });

    it("검색 input에 prompt-input을 병용한다", () => {
      const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();
      const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
      modal.onOpen();
      const inputEl = (modal as any).inputEl;
      // createEl 호출 시 cls에 prompt-input 포함 여부를 addClass 호출로 검증
      const calls: string[] = (inputEl.addClass as any).mock.calls.flat() as string[];
      const hasPromptInput = calls.some((cls) => typeof cls === "string" && cls.includes("prompt-input"));
      // headerEl.createEl에서 전달된 cls가 inputEl.addClass로 기록되므로 prompt-input 포함을 확인
      expect(hasPromptInput).toBe(true);
      // 추가 검증: inputEl에 leaf-search-input도 함께 포함
      const hasLeafInput = calls.some((cls) => typeof cls === "string" && cls.includes("leaf-search-input"));
      expect(hasLeafInput).toBe(true);
    });

    it("결과 영역에 prompt-results를 병용한다", () => {
      const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();
      const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
      modal.onOpen();
      const resultsEl = (modal as any).resultsEl;
      const calls: string[] = (resultsEl.addClass as any).mock.calls.flat() as string[];
      const hasPromptResults = calls.some((cls) => typeof cls === "string" && cls.includes("prompt-results"));
      expect(hasPromptResults).toBe(true);
      const hasLeafResults = calls.some((cls) => typeof cls === "string" && cls.includes("leaf-search-results"));
      expect(hasLeafResults).toBe(true);
    });
  });
});
