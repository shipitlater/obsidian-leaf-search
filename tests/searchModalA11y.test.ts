import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TFile, WorkspaceLeaf } from "obsidian";
import { setLocale } from "../src/i18n/i18n";
import { SearchModal } from "../src/modal/SearchModal";
import type { OpenTabResult } from "../src/search/searchTypes";
import { createModalTestSetup } from "./helpers/modalTestSetup";

vi.mock("obsidian", async () => {
  const { createObsidianModule } = await import("./helpers/obsidianTestDouble");
  return createObsidianModule();
});

describe("SearchModal WAI-ARIA 접근성 속성", () => {
  beforeEach(() => {
    setLocale("ko");
  });

  function createSetup() {
    const setup = createModalTestSetup();

    const mockTabResult: OpenTabResult = {
      kind: "open-tab",
      key: "tab-1",
      leaf: {} as WorkspaceLeaf,
      file: {} as TFile,
      score: 1000,
      title: "Active Note",
      path: "Active Note.md",
      lastActivatedAt: 1000,
    };

    vi.mocked(setup.mockSearchCoordinator.searchUnified).mockReturnValue({
      sections: [{ id: "open-tabs", label: "Open Tabs", items: [mockTabResult] }],
      totalHits: 1,
      indexState: "ready",
    });

    return setup;
  }

  it("SearchModal onOpen 시 input과 results container에 WAI-ARIA 속성이 설정되어야 한다", () => {
    const { mockApp, mockSearchCoordinator, mockRevealAdapter, mockNavigationService } = createSetup();

    const modal = new SearchModal(
      mockApp,
      "unified",
      mockSearchCoordinator,
      mockRevealAdapter,
      mockNavigationService
    );

    modal.onOpen();

    const inputEl = (modal as any).inputEl;
    const resultsEl = (modal as any).resultsEl;

    expect(inputEl.setAttribute).toHaveBeenCalledWith("role", "combobox");
    expect(inputEl.setAttribute).toHaveBeenCalledWith("aria-autocomplete", "list");
    expect(inputEl.setAttribute).toHaveBeenCalledWith("aria-controls", "leaf-search-results");
    expect(inputEl.setAttribute).toHaveBeenCalledWith("aria-expanded", "true");
    expect(inputEl.setAttribute).toHaveBeenCalledWith("aria-activedescendant", "leaf-search-item-0");

    expect(resultsEl.setAttribute).toHaveBeenCalledWith("id", "leaf-search-results");
    expect(resultsEl.setAttribute).toHaveBeenCalledWith("role", "listbox");
    expect(resultsEl.setAttribute).not.toHaveBeenCalledWith("aria-label", expect.anything());
  });
});
