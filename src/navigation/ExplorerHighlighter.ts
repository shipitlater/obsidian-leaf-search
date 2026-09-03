export const TARGET_HIGHLIGHT_CLASS = "leaf-search-folder-target";

/** Manages visual highlight and temporary focus on revealed explorer elements. */
export class ExplorerHighlighter {
  private currentHighlightedEl: HTMLElement | null = null;
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;

  /** Highlights a row, optionally focuses it, and removes the highlight after 2 seconds. */
  applyHighlight(
    el: HTMLElement,
    focus: boolean,
    isCurrent: () => boolean
  ): void {
    if (!isCurrent()) {
      return;
    }

    if (this.highlightTimer) {
      clearTimeout(this.highlightTimer);
      this.highlightTimer = null;
    }

    el.classList.add(TARGET_HIGHLIGHT_CLASS);
    this.currentHighlightedEl = el;

    if (focus && typeof el.focus === "function") {
      el.tabIndex = -1;
      el.focus({ preventScroll: true });
    }

    if (typeof setTimeout === "function") {
      this.highlightTimer = setTimeout(() => {
        this.highlightTimer = null;
        if (isCurrent()) {
          this.clearHighlight();
        }
      }, 2000);
    }
  }

  /** Removes every highlight owned by this adapter. */
  clearHighlight(): void {
    if (this.highlightTimer) {
      clearTimeout(this.highlightTimer);
      this.highlightTimer = null;
    }

    if (this.currentHighlightedEl) {
      this.currentHighlightedEl.classList.remove(TARGET_HIGHLIGHT_CLASS);
      this.currentHighlightedEl = null;
    }

    if (typeof document !== "undefined") {
      const highlighted = document.querySelectorAll(
        `.${TARGET_HIGHLIGHT_CLASS}`
      );
      highlighted.forEach((el) => el.classList.remove(TARGET_HIGHLIGHT_CLASS));
    }
  }

  dispose(): void {
    this.clearHighlight();
  }
}
