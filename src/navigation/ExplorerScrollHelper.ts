import type { FileExplorerViewInternal } from "./explorerInternalTypes";

/** Handles centered scrolling and layout correction timers for revealed tree nodes. */
export class ExplorerScrollHelper {
  correctionTimers = new Set<ReturnType<typeof setTimeout>>();

  /** Centers a row immediately and repeats after layout changes at 60 ms and 160 ms. */
  centerElementInContainer(
    view: FileExplorerViewInternal,
    targetEl: HTMLElement,
    isCurrent: () => boolean
  ): void {
    const performScroll = () => {
      if (!isCurrent()) {
        return;
      }
      // Start with the standard browser scroll behavior.
      if (typeof targetEl.scrollIntoView === "function") {
        targetEl.scrollIntoView({ block: "center", inline: "nearest" });
      }

      // Correct any remaining offset against the actual explorer scroll container.
      const container =
        view.navFileContainerEl ||
        (typeof targetEl.closest === "function"
          ? targetEl.closest<HTMLElement>(".nav-files-container")
          : null) ||
        (view.containerEl?.querySelector<HTMLElement>(".nav-files-container") ?? null);

      if (
        container &&
        typeof container.getBoundingClientRect === "function" &&
        typeof targetEl.getBoundingClientRect === "function"
      ) {
        const containerRect = container.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        if (containerRect.height > 0 && targetRect.height > 0) {
          const targetCenter = targetRect.top + targetRect.height / 2;
          const containerCenter = containerRect.top + containerRect.height / 2;
          const diff = targetCenter - containerCenter;

          if (Math.abs(diff) > 2) {
            container.scrollTop += diff;
          }
        }
      }
    };

    performScroll();

    // Recheck after both the sidebar animation and final layout pass.
    if (typeof setTimeout === "function") {
      this.scheduleCorrection(isCurrent, performScroll, 60);
      this.scheduleCorrection(isCurrent, performScroll, 160);
    }
  }

  private scheduleCorrection(
    isCurrent: () => boolean,
    callback: () => void,
    delayMs: number
  ): void {
    const timer = setTimeout(() => {
      this.correctionTimers.delete(timer);
      if (isCurrent()) {
        callback();
      }
    }, delayMs);
    this.correctionTimers.add(timer);
  }

  cancelCorrectionTimers(): void {
    for (const timer of this.correctionTimers) {
      clearTimeout(timer);
    }
    this.correctionTimers.clear();
  }
}
