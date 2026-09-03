import { type App, Modal } from "obsidian";
import * as Obsidian from "obsidian";
import { t } from "../i18n/i18n";

// Access Platform safely even when the obsidian mock does not provide it.
let Platform: { isMobile?: boolean; isPhone?: boolean } | undefined;
try {
  Platform = (Obsidian as unknown as { Platform?: { isMobile?: boolean; isPhone?: boolean } }).Platform;
} catch {
  Platform = undefined;
}
import type { ExplorerRevealAdapter } from "../navigation/ExplorerRevealAdapter";
import type { NavigationService } from "../navigation/NavigationService";
import {
  reportNavigationFailure,
  reportRevealFailure,
} from "../navigation/revealFailure";
import type { SearchCoordinator } from "../search/SearchCoordinator";
import type { LeafSearchSettings } from "../settings/settingsTypes";
import { isMacPlatform } from "../utils/platform";
import type { ResultSection, SearchModalState, SearchMode, SearchResult } from "./modalTypes";
import { ResultRenderer } from "./ResultRenderer";

type SwitchableSearchMode = Exclude<SearchMode, "tabs">;

/** Owns search input, result state, keyboard control, and result execution. */
export class SearchModal extends Modal {
  private static queryHistory: string[] = [];
  private static lastQuery = "";
  private historyIndex = -1;
  private tempQuery = "";

  private state: SearchModalState;
  private inputEl: HTMLInputElement | null = null;
  private statusEl: HTMLElement | null = null;
  private resultsEl: HTMLElement | null = null;
  private footerEl: HTMLElement | null = null;
  private modeSwitchEl: HTMLElement | null = null;
  private mobileCloseButtonEl: HTMLButtonElement | null = null;
  private modeButtonEls: Partial<Record<SwitchableSearchMode, HTMLButtonElement>> = {};
  private resultRenderer: ResultRenderer;

  private isExecuting = false;
  private isOpen = false;
  private isClosing = false;
  private lastSearchedQuery: string | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private domEventDisposers: Array<() => void> = [];
  private unsubscribeIndexState: (() => void) | null = null;

  constructor(
    app: App,
    initialMode: SearchMode,
    private searchCoordinator: SearchCoordinator,
    private explorerRevealAdapter: ExplorerRevealAdapter,
    private navigationService: NavigationService,
    private onCloseCallback?: () => void,
    private settings?: LeafSearchSettings
  ) {
    super(app);
    this.resultRenderer = new ResultRenderer();
    this.state = {
      mode: initialMode,
      query: "",
      sections: [],
      flatSelectableItems: [],
      selectedIndex: -1,
      status: "idle",
      isComposing: false,
    };
  }

  /** Creates the modal UI, restores the last query, and starts the first search. */
  onOpen(): void {
    this.isOpen = true;
    this.isClosing = false;
    this.historyIndex = -1;
    this.tempQuery = "";
    this.lastSearchedQuery = null;
    const { contentEl, modalEl } = this;
    modalEl.addClass("leaf-search-modal");
    modalEl.addClass("prompt");
    contentEl.empty();

    // LeafSearch uses Escape and its own footer instead of Obsidian's close button.
    const defaultCloseBtn = modalEl.querySelector?.(
      ".modal-close-button, .modal-header-button"
    ) as HTMLElement | null | undefined;
    if (defaultCloseBtn) {
      defaultCloseBtn.style.display = "none";
    }

    const rootEl = contentEl.createDiv({ cls: "leaf-search" });

    const headerEl = rootEl.createDiv({ cls: "leaf-search-header" });

    this.inputEl = headerEl.createEl("input", {
      cls: "leaf-search-input prompt-input",
      type: "text",
      attr: {
        role: "combobox",
        "aria-autocomplete": "list",
        "aria-controls": "leaf-search-results",
        "aria-expanded": "false",
      },
    });
    this.updatePlaceholder();

    if (SearchModal.lastQuery) {
      this.inputEl.value = SearchModal.lastQuery;
      this.state.query = SearchModal.lastQuery;
    } else {
      this.inputEl.value = "";
      this.state.query = "";
    }

    if (Platform?.isMobile) {
      this.mobileCloseButtonEl = headerEl.createEl("button", {
        cls: "leaf-search-mobile-close",
        attr: {
          type: "button",
          "aria-label": t("modal.footer.close"),
        },
      }) as HTMLButtonElement;
      this.mobileCloseButtonEl.setText("×");
      this.addDomEvent(this.mobileCloseButtonEl, "click", () => {
        this.close();
      });
    }

    if (Platform?.isMobile && this.state.mode !== "tabs") {
      this.modeSwitchEl = rootEl.createDiv({
        cls: "leaf-search-mode-switch",
        attr: {
          role: "group",
          "aria-label": t("modal.modeSwitch.label"),
        },
      });
      for (const mode of ["unified", "folder"] as const) {
        const isActive = this.state.mode === mode;
        const label = mode === "unified" ? t("modal.modeSwitch.files") : t("modal.modeSwitch.folders");
        const buttonEl = this.modeSwitchEl.createEl("button", {
          cls: "leaf-search-mode-button",
          attr: {
            type: "button",
            "data-mode": mode,
            "aria-pressed": String(isActive),
          },
        }) as HTMLButtonElement;
        buttonEl.setText(label);
        if (isActive) {
          buttonEl.addClass("is-active");
        }
        this.modeButtonEls[mode] = buttonEl;
        this.addDomEvent(buttonEl, "pointerdown", (event) => {
          (event as PointerEvent).preventDefault();
        });
        this.addDomEvent(buttonEl, "click", () => {
          if (this.state.isComposing) {
            return;
          }
          this.setSearchMode(mode);
        });
      }
    }

    this.statusEl = rootEl.createDiv({
      cls: "leaf-search-status",
      attr: { "aria-live": "polite" },
    });

    this.resultsEl = rootEl.createDiv({
      cls: "leaf-search-results prompt-results",
      attr: {
        id: "leaf-search-results",
        role: "listbox",
      },
    });

    if (!Platform?.isPhone) {
      this.footerEl = rootEl.createDiv({ cls: "leaf-search-footer" });
      this.renderFooter();
    } else {
      this.footerEl = null;
    }

    this.registerInputEvents();
    this.registerKeyboardEvents();
    this.unsubscribeIndexState = this.searchCoordinator.subscribeIndexState?.(
      () => {
        if (!this.isOpen || this.state.mode !== "unified" || !this.inputEl) {
          return;
        }
        this.state.query = this.inputEl.value;
        this.performSearch();
      }
    ) ?? null;

    this.inputEl.focus();
    this.selectInputTextIfNonEmpty();
    this.performSearch();
  }

  /** Ends IME composition safely, records query history, and delegates closing. */
  override close(): void {
    if (this.isClosing) {
      return;
    }
    this.isClosing = true;
    // Release the plugin's modal reference before Obsidian runs onClose.
    this.notifyCloseOwner();

    // Capture the raw input before detaching it, including any composing text.
    if (this.inputEl) {
      SearchModal.lastQuery = this.inputEl.value;
      const currentQuery = SearchModal.lastQuery.trim();
      if (currentQuery.length > 0) {
        const history = SearchModal.queryHistory;
        const last = history[history.length - 1];
        if (last !== currentQuery) {
          history.push(currentQuery);
          if (history.length > 50) {
            history.shift();
          }
        }
      }
    }

    const ownerWindow =
      this.inputEl?.ownerDocument?.defaultView ??
      (typeof window !== "undefined" ? window : null);

    // Detaching the input clears the browser's active IME composition buffer.
    if (this.inputEl) {
      this.inputEl.remove?.();
      this.inputEl = null;
    }

    const requestFrame: (callback: FrameRequestCallback) => void =
      ownerWindow && typeof ownerWindow.requestAnimationFrame === "function"
        ? ownerWindow.requestAnimationFrame.bind(ownerWindow)
        : typeof requestAnimationFrame === "function"
          ? requestAnimationFrame
          : (cb: FrameRequestCallback) => setTimeout(cb, 0);

    let closeCompleted = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const completeClose = (): void => {
      if (closeCompleted) {
        return;
      }
      closeCompleted = true;
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      super.close();
    };

    const isDocumentHidden =
      ownerWindow?.document?.visibilityState === "hidden" ||
      (typeof document !== "undefined" && document.visibilityState === "hidden");
    if (isDocumentHidden) {
      completeClose();
      return;
    }

    requestFrame(completeClose);
    // Background Obsidian windows may pause animation frames indefinitely.
    fallbackTimer = setTimeout(completeClose, 50);
  }

  /** Clears modal-owned listeners, timers, state, and DOM references. */
  onClose(): void {
    this.isOpen = false;
    this.isClosing = false;
    if (this.inputEl) {
      SearchModal.lastQuery = this.inputEl.value;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.state.sections = [];
    this.state.flatSelectableItems = [];
    this.state.selectedIndex = -1;
    this.state.query = "";
    this.state.isComposing = false;
    this.historyIndex = -1;
    this.tempQuery = "";
    this.lastSearchedQuery = null;
    for (const dispose of this.domEventDisposers) {
      dispose();
    }
    this.domEventDisposers = [];
    this.unsubscribeIndexState?.();
    this.unsubscribeIndexState = null;
    const { contentEl } = this;
    contentEl.empty();
    this.inputEl = null;
    this.statusEl = null;
    this.resultsEl = null;
    this.footerEl = null;
    this.modeSwitchEl = null;
    this.mobileCloseButtonEl = null;
    this.modeButtonEls = {};
    this.isExecuting = false;
    this.notifyCloseOwner();
  }

  private notifyCloseOwner(): void {
    const onClose = this.onCloseCallback;
    this.onCloseCallback = undefined;
    onClose?.();
  }

  private registerInputEvents(): void {
    if (!this.inputEl) {
      return;
    }

    this.addDomEvent(this.inputEl, "compositionstart", () => {
      this.state.isComposing = true;
    });

    this.addDomEvent(this.inputEl, "compositionend", () => {
      this.state.isComposing = false;
      this.debounceSearch();
    });

    this.addDomEvent(this.inputEl, "input", () => {
      this.debounceSearch();
    });
  }

  private registerKeyboardEvents(): void {
    if (!this.inputEl) {
      return;
    }

    this.addDomEvent(this.inputEl, "keydown", (event) => {
      const e = event as KeyboardEvent;

      if (e.key === "Escape") {
        e.preventDefault();
        this.close();
        return;
      }

      const isComposing = Boolean(e.isComposing || this.state.isComposing);

      if (isComposing) {
        if (e.key === "Tab") {
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        // Let the IME consume navigation and command keys while composing text.
        return;
      }

      if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        this.navigateHistory(-1);
        return;
      }

      if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        this.navigateHistory(1);
        return;
      }

      if (e.key === "Tab") {
        e.preventDefault();
        this.toggleSearchMode();
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.navigateSelection(1);
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.navigateSelection(-1);
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        const isNewTab = Boolean(e.metaKey || e.ctrlKey);
        const isShift = Boolean(e.shiftKey);
        void this.executeSelectedItem({ isNewTab, isShift });
        return;
      }

      // Cmd/Ctrl plus 1-0 opens one of the first ten flat results.
      const isMod = Boolean(e.metaKey || e.ctrlKey);
      if (isMod && !e.altKey) {
        let targetIndex = -1;

        const digitMatch = e.code?.match(/^(?:Digit|Numpad)([0-9])$/);
        if (digitMatch && digitMatch[1]) {
          const num = parseInt(digitMatch[1], 10);
          targetIndex = num === 0 ? 9 : num - 1;
        } else if (e.key >= "1" && e.key <= "9") {
          targetIndex = parseInt(e.key, 10) - 1;
        } else if (e.key === "0") {
          targetIndex = 9;
        }

        if (
          targetIndex >= 0 &&
          targetIndex < this.state.flatSelectableItems.length
        ) {
          e.preventDefault();
          e.stopPropagation?.();
          this.state.selectedIndex = targetIndex;
          const isShift = Boolean(e.shiftKey);
          void this.executeSelectedItem({ isShift });
          return;
        }
      }
    });
  }

  private addDomEvent(
    target: HTMLElement,
    type: string,
    listener: EventListener,
    options?: boolean | AddEventListenerOptions
  ): void {
    target.addEventListener(type, listener, options);
    this.domEventDisposers.push(() => {
      target.removeEventListener?.(type, listener, options);
    });
  }

  /** Moves through query history as a ring that also contains the current draft. */
  private navigateHistory(direction: number): void {
    const history = SearchModal.queryHistory;
    if (history.length === 0 || !this.inputEl) return;

    // Position zero represents the draft; later positions run newest to oldest.
    const ringSize = history.length + 1;
    let pos = this.historyIndex + 1;
    if (pos === 0) {
      // Preserve the draft only when history navigation begins.
      this.tempQuery = this.inputEl.value;
    }

    const currentValue = this.inputEl.value;
    for (let step = 0; step < ringSize; step++) {
      // Modular movement keeps both directions symmetric around the same ring.
      pos = (((pos - direction) % ringSize) + ringSize) % ringSize;
      const candidate =
        pos === 0 ? this.tempQuery : history[history.length - pos]!;
      if (candidate !== currentValue) {
        this.historyIndex = pos - 1;
        this.inputEl.value = candidate;
        this.inputEl.setSelectionRange?.(
          this.inputEl.value.length,
          this.inputEl.value.length
        );
        this.state.query = candidate;
        this.performSearch();
        return;
      }
    }
    // Keep the current value when every position contains the same text.
  }

  private debounceSearch(): void {
    if (!this.inputEl) {
      return;
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      if (!this.isOpen || !this.inputEl) {
        return;
      }
      this.state.query = this.inputEl.value;
      this.historyIndex = -1;
      this.performSearch();
    }, 50);
  }

  private updateModeSwitchState(): void {
    for (const mode of ["unified", "folder"] as const) {
      const buttonEl = this.modeButtonEls[mode];
      if (!buttonEl) {
        continue;
      }
      const isActive = this.state.mode === mode;
      buttonEl.setAttribute("aria-pressed", String(isActive));
      buttonEl.removeClass("is-active");
      if (isActive) {
        buttonEl.addClass("is-active");
      }
    }
  }

  private setSearchMode(mode: SwitchableSearchMode): void {
    if (this.state.mode === "tabs" || !this.inputEl) {
      return;
    }

    if (this.state.mode === mode) {
      this.inputEl.focus();
      return;
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    this.historyIndex = -1;
    this.tempQuery = "";
    this.lastSearchedQuery = null;
    this.state.query = this.inputEl.value;
    this.state.mode = mode;
    this.updatePlaceholder();
    this.updateModeSwitchState();
    this.renderFooter();
    this.performSearch();
    this.inputEl.focus();
  }

  private toggleSearchMode(): void {
    if (this.state.mode === "tabs") {
      return;
    }

    const nextMode: SwitchableSearchMode = this.state.mode === "unified" ? "folder" : "unified";
    this.setSearchMode(nextMode);
    this.selectInputTextIfNonEmpty();
  }

  private renderFooter(): void {
    if (!this.footerEl) return;
    this.footerEl.empty();

    const isMac = isMacPlatform();
    const modKey = isMac ? "⌘" : "Ctrl";
    const altKey = isMac ? "⌥" : "Alt";

    const shortcuts: Array<{ key: string; desc: string }> = [
      { key: "↵", desc: t("modal.footer.open") },
      { key: `${modKey} 1-0`, desc: t("modal.footer.quickOpen") },
    ];

    if (this.state.mode === "folder") {
      shortcuts.push(
        { key: "Tab", desc: t("modal.footer.switchMode") },
        { key: `${altKey} ↑↓`, desc: t("modal.footer.history") },
        { key: "esc", desc: t("modal.footer.close") }
      );
    } else {
      if (this.state.mode !== "tabs") {
        shortcuts.push({ key: "Tab", desc: t("modal.footer.switchMode") });
      }

      shortcuts.push(
        { key: `${modKey} ↵`, desc: t("modal.footer.newTab") },
        { key: "⇧ ↵", desc: t("modal.footer.reveal") },
        { key: `${altKey} ↑↓`, desc: t("modal.footer.history") },
        { key: "esc", desc: t("modal.footer.close") }
      );
    }

    for (const item of shortcuts) {
      const itemEl = this.footerEl.createSpan({
        cls: "leaf-search-footer-item",
      });
      const kbdEl = itemEl.createSpan({ cls: "leaf-search-footer-key" });
      kbdEl.setText(item.key);
      const descEl = itemEl.createSpan({ cls: "leaf-search-footer-desc" });
      descEl.setText(item.desc);
    }
  }

  private updatePlaceholder(): void {
    if (!this.inputEl) {
      return;
    }

    if (this.state.mode === "folder") {
      this.inputEl.placeholder = t("modal.placeholders.folder");
    } else if (this.state.mode === "tabs") {
      this.inputEl.placeholder = t("modal.placeholders.tabs");
    } else {
      this.inputEl.placeholder = t("modal.placeholders.unified");
    }
  }

  /** Preserves selection for a repeated query when the old index is still valid. */
  private resolveSelectionIndex(
    itemCount: number,
    isSameQuery: boolean,
    prevSelectedIndex: number
  ): number {
    const preserveIndex =
      isSameQuery && prevSelectedIndex >= 0 && prevSelectedIndex < itemCount;
    return itemCount > 0 ? (preserveIndex ? prevSelectedIndex : 0) : -1;
  }

  /** Runs the active search mode and derives the modal's result and status state. */
  private performSearch(): void {
    const isSameQuery = this.lastSearchedQuery === this.state.query;
    this.lastSearchedQuery = this.state.query;
    const prevSelectedIndex = this.state.selectedIndex;

    if (this.state.mode === "tabs") {
      const section = this.searchCoordinator.searchTabs(
        this.state.query,
        this.app.workspace,
        this.app.vault
      );

      this.state.sections = section.items.length > 0 ? [section as ResultSection<SearchResult>] : [];
      this.state.flatSelectableItems = section.items;
      this.state.selectedIndex = this.resolveSelectionIndex(
        section.items.length,
        isSameQuery,
        prevSelectedIndex
      );
      this.state.status = section.items.length === 0 ? "empty" : "ready";
    } else if (this.state.mode === "folder") {
      const folders = this.app.vault.getAllFolders();
      const section = this.searchCoordinator.searchFolders(
        this.state.query,
        folders
      );

      this.state.sections = section.items.length > 0 ? [section as ResultSection<SearchResult>] : [];
      this.state.flatSelectableItems = section.items;
      this.state.selectedIndex = this.resolveSelectionIndex(
        section.items.length,
        isSameQuery,
        prevSelectedIndex
      );
      if (section.items.length === 0) {
        this.state.status = this.state.query.trim().length > 0 ? "empty" : "idle";
      } else {
        this.state.status = "ready";
      }
    } else {
      const response = this.searchCoordinator.searchUnified(
        this.state.query,
        this.app.workspace,
        this.app.vault
      );

      this.state.sections = response.sections;
      this.state.flatSelectableItems = response.sections.flatMap((s) => s.items);
      this.state.selectedIndex = this.resolveSelectionIndex(
        this.state.flatSelectableItems.length,
        isSameQuery,
        prevSelectedIndex
      );

      if (response.indexState === "failed") {
        this.state.status = "failed";
      } else if (response.indexState === "building") {
        this.state.status = "indexing";
      } else if (this.state.flatSelectableItems.length === 0) {
        this.state.status = this.state.query.trim().length > 0 ? "empty" : "idle";
      } else {
        this.state.status = "ready";
      }
    }

    this.render();
  }

  private navigateSelection(direction: number): void {
    const total = this.state.flatSelectableItems.length;
    if (total === 0) return;

    if (this.state.selectedIndex === -1) {
      this.state.selectedIndex = 0;
    } else {
      this.state.selectedIndex =
        (this.state.selectedIndex + direction + total) % total;
    }

    this.updateSelectionOnly(true);
  }

  /** Closes the modal, then performs the selected result's navigation action. */
  private async executeSelectedItem(options?: {
    isNewTab?: boolean;
    isShift?: boolean;
  }): Promise<void> {
    if (this.isExecuting) return;

    const selectedItem =
      this.state.flatSelectableItems[this.state.selectedIndex];
    if (!selectedItem) return;

    this.isExecuting = true;
    try {
      this.close();

      // Wait for modal focus restoration before moving focus to the destination.
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
          });
        } else {
          setTimeout(resolve, 0);
        }
      });

      const isShift = options?.isShift === true;
      const isNewTab = options?.isNewTab === true;

      if (selectedItem.kind === "folder") {
        const result = await this.explorerRevealAdapter.revealFolder(
          selectedItem.folder
        );
        if (result.cancelled) {
          return;
        }
        if (!result.revealed) {
          reportRevealFailure(
            result,
            t("notices.folderNotFound", { folder: selectedItem.title })
          );
        }
        return;
      }

      if (isShift) {
        // Shift+Enter reveals the file and keeps focus in File Explorer.
        const result = await this.explorerRevealAdapter.revealFile(
          selectedItem.file,
          { focusTarget: true }
        );
        if (result.cancelled) {
          return;
        }
        if (!result.revealed) {
          reportRevealFailure(
            result,
            t("notices.fileNotFound", { file: selectedItem.title })
          );
        }
        return;
      }

      if (isNewTab) {
        // Cmd/Ctrl+Enter always opens a new tab, even for an existing open file.
        await this.navigationService.openNote(selectedItem.file, "tab");
      } else if (selectedItem.kind === "open-tab") {
        await this.navigationService.activateOpenTab(selectedItem);
      } else if (selectedItem.kind === "note") {
        await this.navigationService.openNote(selectedItem.file);
      }

      // Optional reveal runs in the background so editor focus stays unchanged.
      if (this.settings?.revealInExplorerOnOpen) {
        void this.explorerRevealAdapter
          .revealFile(selectedItem.file, { focusTarget: false })
          .then((result) => {
            if (result.cancelled) {
              return;
            }
            if (!result.revealed) {
              reportRevealFailure(
                result,
                t("notices.fileNotFound", { file: selectedItem.title })
              );
            }
          })
          .catch((error: unknown) => {
            reportNavigationFailure(error);
          });
      }
    } catch (error) {
      reportNavigationFailure(error);
    }
  }

  /** Mirrors the current result selection to the input's ARIA relationship. */
  private updateAriaActiveDescendant(): void {
    if (!this.inputEl) {
      return;
    }
    const hasSelection =
      this.state.selectedIndex >= 0 &&
      this.state.selectedIndex < this.state.flatSelectableItems.length;
    if (hasSelection) {
      this.inputEl.setAttribute(
        "aria-activedescendant",
        `leaf-search-item-${this.state.selectedIndex}`
      );
    } else {
      this.inputEl.removeAttribute("aria-activedescendant");
    }
  }

  private render(): void {
    if (!this.inputEl || !this.resultsEl) {
      return;
    }

    this.renderStatus();

    const hasItems = this.state.flatSelectableItems.length > 0;
    this.inputEl.setAttribute("aria-expanded", hasItems ? "true" : "false");
    this.updateAriaActiveDescendant();

    this.resultsEl.removeClass("is-expanded", "is-compact");
    const isExpanded =
      this.state.mode === "unified" &&
      this.state.query.normalize("NFC").trim().length > 0;
    this.resultsEl.addClass(isExpanded ? "is-expanded" : "is-compact");

    this.resultRenderer.renderSections(
      this.resultsEl,
      this.state.sections,
      this.state.selectedIndex,
      (hoveredIndex) => {
        if (this.state.selectedIndex === hoveredIndex) return;
        this.state.selectedIndex = hoveredIndex;
        this.updateSelectionOnly(false);
      },
      (clickedIndex) => {
        this.state.selectedIndex = clickedIndex;
        void this.executeSelectedItem();
      }
    );
  }

  private renderStatus(): void {
    if (!this.statusEl) {
      return;
    }

    this.statusEl.empty();

    if (this.state.status === "failed") {
      this.statusEl.setText(t("modal.status.failed"));
      this.statusEl.style.display = "block";
    } else if (this.state.status === "indexing") {
      this.statusEl.setText(t("modal.status.indexing"));
      this.statusEl.style.display = "block";
    } else if (this.state.status === "empty") {
      if (this.state.mode === "tabs") {
        this.statusEl.setText(t("modal.status.emptyTabs"));
      } else if (this.state.mode === "unified") {
        this.statusEl.setText(t("modal.status.emptyUnified"));
      } else {
        this.statusEl.setText(t("modal.status.emptyFolders"));
      }
      this.statusEl.style.display = "block";
    } else if (this.state.status === "idle") {
      if (this.state.mode === "tabs") {
        this.statusEl.setText(t("modal.status.idleTabs"));
      } else if (this.state.mode === "unified") {
        this.statusEl.setText(
          Platform?.isMobile ? t("modal.status.idleUnifiedMobile") : t("modal.status.idleUnified")
        );
      } else {
        this.statusEl.setText(
          Platform?.isMobile ? t("modal.status.idleFoldersMobile") : t("modal.status.idleFolders")
        );
      }
      this.statusEl.style.display = "block";
    } else {
      this.statusEl.style.display = "none";
    }
  }

  private updateSelectionOnly(shouldScroll = true): void {
    if (!this.resultsEl || !this.inputEl) {
      return;
    }

    const items = this.resultsEl.querySelectorAll<HTMLElement>(".leaf-search-item");
    items.forEach((itemEl, idx) => {
      if (idx === this.state.selectedIndex) {
        itemEl.classList.add("is-selected");
        itemEl.setAttribute("aria-selected", "true");
        if (shouldScroll) {
          itemEl.scrollIntoView({ block: "nearest" });
        }
      } else {
        itemEl.classList.remove("is-selected");
        itemEl.setAttribute("aria-selected", "false");
      }
    });

    this.updateAriaActiveDescendant();
  }

  /** Selects a restored query so typing can replace it immediately. */
  private selectInputTextIfNonEmpty(): void {
    if (this.inputEl && this.inputEl.value.length > 0) {
      this.inputEl.select?.();
    }
  }
}
