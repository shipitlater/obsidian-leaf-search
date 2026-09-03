import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import { setLocale } from "../src/i18n/i18n";
import { SearchModal } from "../src/modal/SearchModal";
import { createModalTestSetup } from "./helpers/modalTestSetup";
import { desktopPlatformDefaults } from "./helpers/obsidianTestDouble";

vi.mock("obsidian", async () => {
  const { createObsidianModule } = await import("./helpers/obsidianTestDouble");
  return createObsidianModule();
});

function getInputEl(modal: SearchModal): any {
  return (modal as any).inputEl;
}

function getState(modal: SearchModal): any {
  return (modal as any).state;
}

describe("SearchModal 모바일 모드 전환", () => {
  beforeEach(() => {
    setLocale("ko");
    (SearchModal as any).queryHistory = [];
    (SearchModal as any).lastQuery = "";
    Object.assign(Platform as any, desktopPlatformDefaults);
  });

  afterEach(() => {
    Object.assign(Platform as any, desktopPlatformDefaults);
    vi.useRealTimers();
  });

  it("desktop에서는 모바일 삭제 버튼과 segmented control을 만들지 않고 footer를 만든다", () => {
    Object.assign(Platform as any, { isMobile: false, isPhone: false, isTablet: false, isDesktop: true });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const mobileClear = (modal as any).mobileClearButtonEl;
    const modeSwitch = (modal as any).modeSwitchEl;
    const footer = (modal as any).footerEl;
    expect(mobileClear).toBeNull();
    expect(modeSwitch).toBeNull();
    expect(Object.keys((modal as any).modeButtonEls).length).toBe(0);
    expect(footer).not.toBeNull();
    modal.onClose();
  });

  it("tablet에서는 삭제 버튼과 segmented control 및 footer를 모두 만든다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false, isTablet: true, isDesktop: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    expect((modal as any).mobileClearButtonEl).not.toBeNull();
    expect((modal as any).modeSwitchEl).not.toBeNull();
    expect((modal as any).modeButtonEls["unified"]).toBeDefined();
    expect((modal as any).modeButtonEls["folder"]).toBeDefined();
    expect((modal as any).footerEl).not.toBeNull();
    modal.onClose();
  });

  it("phone에서는 삭제 버튼과 segmented control을 만들고 footer를 만들지 않는다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: true, isTablet: false, isDesktop: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    expect((modal as any).mobileClearButtonEl).not.toBeNull();
    expect((modal as any).modeSwitchEl).not.toBeNull();
    expect((modal as any).footerEl).toBeNull();
    modal.onClose();
  });

  it("mobile tabs 모드에서는 삭제 버튼만 만들고 segmented control은 만들지 않는다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: true, isTablet: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    (mockSearchCoordinator as any).searchTabs = vi.fn().mockReturnValue({ id: "open-tabs", label: "열린 탭", items: [] });
    const modal = new SearchModal(mockApp, "tabs", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    expect((modal as any).mobileClearButtonEl).not.toBeNull();
    expect((modal as any).modeSwitchEl).toBeNull();
    expect(Object.keys((modal as any).modeButtonEls).length).toBe(0);
    modal.onClose();
  });

  it("segmented control과 버튼에 접근성 속성이 설정된다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    setLocale("ko");
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const modeSwitchEl = (modal as any).modeSwitchEl;
    const unifiedBtn = (modal as any).modeButtonEls["unified"];
    const folderBtn = (modal as any).modeButtonEls["folder"];
    const clearBtn = (modal as any).mobileClearButtonEl;
    expect(modeSwitchEl.setAttribute).toHaveBeenCalledWith("role", "group");
    expect(modeSwitchEl.setAttribute).toHaveBeenCalledWith("aria-label", "검색 모드");
    expect(unifiedBtn.setAttribute).toHaveBeenCalledWith("aria-pressed", "true");
    expect(folderBtn.setAttribute).toHaveBeenCalledWith("aria-pressed", "false");
    expect(clearBtn.setAttribute).toHaveBeenCalledWith("aria-label", "검색어 삭제");
    expect(unifiedBtn.getAttribute("data-mode") ?? unifiedBtn.setAttribute).toBeDefined();
    expect(unifiedBtn.addClass).toHaveBeenCalledWith("is-active");
    modal.onClose();
  });

  it("pointerdown이 preventDefault를 호출한다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const folderBtn = (modal as any).modeButtonEls["folder"] as any;
    const pointerdownHandler = folderBtn.addEventListener.mock.calls.find((c: any) => c[0] === "pointerdown")?.[1];
    expect(pointerdownHandler).toBeDefined();
    const preventDefault = vi.fn();
    pointerdownHandler({ preventDefault } as unknown as Event);
    expect(preventDefault).toHaveBeenCalled();
    modal.onClose();
  });

  it("click으로 unified에서 folder로 직접 전환하고 최신 input 값으로 즉시 검색한다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    vi.mocked(mockSearchCoordinator.searchFolders).mockClear();
    const inputEl = getInputEl(modal);
    inputEl.value = "my query";
    inputEl.focus = vi.fn();
    inputEl.select = vi.fn();
    const folderBtn = (modal as any).modeButtonEls["folder"] as any;
    const clickHandler = folderBtn.addEventListener.mock.calls.find((c: any) => c[0] === "click")?.[1];
    clickHandler({} as Event);
    expect(getState(modal).mode).toBe("folder");
    expect(mockSearchCoordinator.searchFolders).toHaveBeenCalledWith("my query", expect.anything());
    expect(inputEl.focus).toHaveBeenCalled();
    expect(inputEl.select).not.toHaveBeenCalled();
    expect(folderBtn.setAttribute).toHaveBeenCalledWith("aria-pressed", "true");
    modal.onClose();
  });

  it("같은 모드 버튼 재클릭은 검색을 다시 실행하지 않는다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    vi.mocked(mockSearchCoordinator.searchUnified).mockClear();
    vi.mocked(mockSearchCoordinator.searchFolders).mockClear();
    const unifiedBtn = (modal as any).modeButtonEls["unified"] as any;
    const clickHandler = unifiedBtn.addEventListener.mock.calls.find((c: any) => c[0] === "click")?.[1];
    const inputEl = getInputEl(modal);
    inputEl.focus = vi.fn();
    clickHandler({} as Event);
    expect(mockSearchCoordinator.searchUnified).not.toHaveBeenCalled();
    expect(mockSearchCoordinator.searchFolders).not.toHaveBeenCalled();
    expect(inputEl.focus).toHaveBeenCalled();
    modal.onClose();
  });

  it("IME 조합 중 click은 mode와 검색 호출 횟수를 바꾸지 않는다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    (getState(modal) as any).isComposing = true;
    vi.mocked(mockSearchCoordinator.searchFolders).mockClear();
    const folderBtn = (modal as any).modeButtonEls["folder"] as any;
    const clickHandler = folderBtn.addEventListener.mock.calls.find((c: any) => c[0] === "click")?.[1];
    clickHandler({} as Event);
    expect(getState(modal).mode).toBe("unified");
    expect(mockSearchCoordinator.searchFolders).not.toHaveBeenCalled();
    modal.onClose();
  });

  it("모바일 삭제 버튼 click은 입력을 비우고 즉시 재검색하며 모달을 닫지 않는다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const closeSpy = vi.spyOn(modal, "close");
    const inputEl = getInputEl(modal);
    inputEl.value = "something";
    getState(modal).query = "something";
    const clearBtn = (modal as any).mobileClearButtonEl as any;
    inputEl.focus = vi.fn();
    vi.mocked(mockSearchCoordinator.searchUnified).mockClear();

    const clickHandler = clearBtn.addEventListener.mock.calls.find((c: any) => c[0] === "click")?.[1];
    expect(clickHandler).toBeDefined();
    clickHandler({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as Event);

    expect(inputEl.value).toBe("");
    expect(getState(modal).query).toBe("");
    expect(mockSearchCoordinator.searchUnified).toHaveBeenCalledWith("", expect.anything(), expect.anything());
    expect(inputEl.focus).toHaveBeenCalled();
    expect(closeSpy).not.toHaveBeenCalled();
    expect(clearBtn.style.display).toBe("none");
    modal.onClose();
  });

  it("모바일 삭제 버튼은 텍스트가 있을 때만 표시되고 빈 상태에서는 숨겨진다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const clearBtn = (modal as any).mobileClearButtonEl as any;
    const inputEl = getInputEl(modal);

    // Initial state with empty query
    expect(clearBtn.style.display).toBe("none");

    // After typing text
    inputEl.value = "hello";
    const inputHandler = inputEl.addEventListener.mock.calls.find((c: any) => c[0] === "input")?.[1];
    inputHandler({} as Event);
    expect(clearBtn.style.display).not.toBe("none");

    // After clearing text via input event
    inputEl.value = "";
    inputHandler({} as Event);
    expect(clearBtn.style.display).toBe("none");
    modal.onClose();
  });

  it("모바일 삭제 버튼 pointerdown은 preventDefault를 호출한다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const clearBtn = (modal as any).mobileClearButtonEl as any;
    const pointerdownHandler = clearBtn.addEventListener.mock.calls.find((c: any) => c[0] === "pointerdown")?.[1];
    expect(pointerdownHandler).toBeDefined();
    const preventDefault = vi.fn();
    pointerdownHandler({ preventDefault } as unknown as Event);
    expect(preventDefault).toHaveBeenCalled();
    modal.onClose();
  });

  it("pending debounce가 취소되고 최신 input 값으로 즉시 검색한다", () => {
    vi.useFakeTimers();
    Object.assign(Platform as any, { isMobile: true, isPhone: false });
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const inputEl = getInputEl(modal);
    inputEl.value = "debounced";
    const inputHandler = inputEl.addEventListener.mock.calls.find((c: any) => c[0] === "input")?.[1];
    inputHandler({} as Event);
    expect((modal as any).debounceTimer).not.toBeNull();
    inputEl.value = "latest";
    vi.mocked(mockSearchCoordinator.searchFolders).mockClear();
    const folderBtn = (modal as any).modeButtonEls["folder"] as any;
    const clickHandler = folderBtn.addEventListener.mock.calls.find((c: any) => c[0] === "click")?.[1];
    clickHandler({} as Event);
    expect((modal as any).debounceTimer).toBeNull();
    expect(mockSearchCoordinator.searchFolders).toHaveBeenCalledWith("latest", expect.anything());
    modal.onClose();
  });

  it("mobile idle 상태는 Tab 안내 없는 문구를 사용한다", () => {
    Object.assign(Platform as any, { isMobile: true, isPhone: true });
    setLocale("ko");
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createModalTestSetup();
    vi.mocked(mockSearchCoordinator.searchUnified).mockReturnValue({ sections: [], totalHits: 0, indexState: "ready" });
    const modal = new SearchModal(mockApp, "unified", mockSearchCoordinator, mockRevealAdapter, mockNavigationService);
    modal.onOpen();
    const statusEl = (modal as any).statusEl;
    const texts = statusEl.setText.mock.calls.map((c: any) => c[0]);
    expect(texts.some((t: string) => t.includes("파일 및 열린 탭 검색 모드입니다.") && !t.includes("Tab"))).toBe(true);
    modal.onClose();
  });
});
