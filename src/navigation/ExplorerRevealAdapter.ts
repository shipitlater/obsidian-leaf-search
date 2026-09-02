import type { App, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import type {
  ExtendedAppInternal,
  ExplorerRevealResult,
  FileExplorerPluginInstance,
  FileExplorerViewInternal,
} from "./explorerInternalTypes";

const TARGET_HIGHLIGHT_CLASS = "leaf-search-folder-target";

/** Isolates File Explorer internals used to reveal, center, and highlight paths. */
export class ExplorerRevealAdapter {
  private currentHighlightedEl: HTMLElement | null = null;
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;
  private correctionTimers = new Set<ReturnType<typeof setTimeout>>();
  private pendingAnimationFrames = new Map<
    number,
    (isCurrent: boolean) => void
  >();
  private pendingFrameTimers = new Map<
    ReturnType<typeof setTimeout>,
    (isCurrent: boolean) => void
  >();
  private operationSequence = 0;
  private activeOperation = 0;
  private isDisposed = false;

  constructor(private app: App) {}

  /**
   * Returns non-root ancestors from highest to lowest.
   * Includes the supplied folder only when includeSelf is true.
   */
  getAncestorsRootToLeaf(folder: TFolder | null, includeSelf = false): TFolder[] {
    const ancestors: TFolder[] = [];
    if (!folder) return ancestors;

    let curr: TFolder | null = includeSelf ? folder : folder.parent;

    while (curr && !curr.isRoot()) {
      ancestors.unshift(curr);
      curr = curr.parent;
    }

    return ancestors;
  }

  /** Reads the internal File Explorer plugin through guarded host APIs. */
  private getFileExplorer(): FileExplorerPluginInstance | null {
    try {
      const appInternal = this.app as unknown as ExtendedAppInternal;
      if (appInternal.internalPlugins?.getPluginById) {
        const plugin = appInternal.internalPlugins.getPluginById("file-explorer");
        if (plugin?.instance) {
          return plugin.instance;
        }
      }
      if (appInternal.internalPlugins?.plugins?.["file-explorer"]?.instance) {
        return appInternal.internalPlugins.plugins["file-explorer"].instance;
      }
      return null;
    } catch {
      return null;
    }
  }

  /** Returns an existing File Explorer leaf or creates one in the left sidebar. */
  private async getExplorerLeaf(): Promise<WorkspaceLeaf | null> {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    if (leaves.length > 0 && leaves[0]) {
      return leaves[0];
    }

    const leftLeaf = this.app.workspace.getLeftLeaf?.(false);
    if (leftLeaf) {
      await leftLeaf.setViewState({ type: "file-explorer" });
      return leftLeaf;
    }

    return null;
  }

  /** Reveals a folder after expanding its parents, then centers and highlights it. */
  async revealFolder(
    folder: TFolder,
    options?: { focusTarget?: boolean }
  ): Promise<ExplorerRevealResult> {
    return this.revealTarget(folder, options, {
      collectAncestors: () => this.getAncestorsRootToLeaf(folder, false),
      findTargetElement: (view) =>
        this.findFolderTitleElement(view, folder.path),
      ancestorFallbackReason:
        "Target folder element not materialized, highlighted closest ancestor",
      targetNotFoundReason: "Folder elements could not be located in DOM",
    });
  }

  /** Reveals a file after expanding its parent folders, then centers and highlights it. */
  async revealFile(
    file: TFile,
    options?: { focusTarget?: boolean }
  ): Promise<ExplorerRevealResult> {
    return this.revealTarget(file, options, {
      collectAncestors: () => this.getAncestorsRootToLeaf(file.parent, true),
      findTargetElement: (view) => this.findFileTitleElement(view, file.path),
      runBeforeFrameWait: () => {
        // The host command helps materialize an active file before the DOM lookup.
        if (options?.focusTarget === false) return;
        const activeFile = this.app.workspace.getActiveFile?.();
        if (activeFile && activeFile.path === file.path) {
          const appAny = this.app as unknown as {
            commands?: { executeCommandById?: (id: string) => unknown };
          };
          if (appAny.commands?.executeCommandById) {
            appAny.commands.executeCommandById("file-explorer:reveal-active-file");
          }
        }
      },
      ancestorFallbackReason:
        "Target file element not materialized, highlighted closest ancestor folder",
      targetNotFoundReason: "File element could not be located in DOM",
    });
  }

  /**
   * Runs the shared folder and file reveal flow.
   * It expands parents, waits for rendering, locates the target, and falls back to an ancestor.
   */
  private async revealTarget(
    target: TFolder | TFile,
    options: { focusTarget?: boolean } | undefined,
    specifics: {
      collectAncestors: () => TFolder[];
      findTargetElement: (
        view: FileExplorerViewInternal
      ) => HTMLElement | null;
      runBeforeFrameWait?: () => void;
      ancestorFallbackReason: string;
      targetNotFoundReason: string;
    }
  ): Promise<ExplorerRevealResult> {
    const operation = this.beginOperation();
    if (operation === null) {
      return this.cancelledResult("Explorer reveal adapter is disposed");
    }

    const shouldFocus = options?.focusTarget !== false;
    try {
      const leaf = await this.getExplorerLeaf();
      if (!this.isOperationCurrent(operation)) {
        return this.cancelledResult("Reveal request was superseded");
      }
      if (!leaf) {
        return {
          revealed: false,
          reason: "File Explorer leaf not found",
        };
      }

      // Make the sidebar visible before touching its view or DOM.
      await this.app.workspace.revealLeaf(leaf);
      if (!this.isOperationCurrent(operation)) {
        return this.cancelledResult("Reveal request was superseded");
      }
      if (shouldFocus) {
        this.app.workspace.setActiveLeaf?.(leaf, { focus: true });
      }


      const view = leaf.view as unknown as FileExplorerViewInternal;
      const fileExplorer = this.getFileExplorer();

      // Prefer Obsidian's internal reveal because it can materialize virtual tree rows.
      if (fileExplorer && typeof fileExplorer.revealInFolder === "function") {
        try {
          fileExplorer.revealInFolder(target);
        } catch {
          // Parent expansion below provides a best-effort fallback.
        }
      }

      // Expand parents from the top down so each child row can appear.
      const ancestors = specifics.collectAncestors();
      for (const ancestor of ancestors) {
        if (!this.isOperationCurrent(operation)) {
          return this.cancelledResult("Reveal request was superseded");
        }
        this.expandFolderItem(view, ancestor.path);
      }

      specifics.runBeforeFrameWait?.();

      // Two frames allow expansion and layout work to settle.
      if (!(await this.nextFrame(operation)) || !(await this.nextFrame(operation))) {
        return this.cancelledResult("Reveal request was superseded");
      }

      // Virtualized rows may need several more frames before they exist.
      const targetEl = await this.waitForElement(
        () => specifics.findTargetElement(view),
        operation
      );
      if (!this.isOperationCurrent(operation)) {
        return this.cancelledResult("Reveal request was superseded");
      }

      if (targetEl) {
        // Keep the explorer's internal focus state aligned with the DOM focus.
        if (shouldFocus) {
          const item = view.fileItems?.[target.path];
          if (item) {
            if (typeof view.setFocusedItem === "function") {
              view.setFocusedItem(item);
            } else {
              view.focusedItem = item;
            }
          }
        }

        this.centerElementInContainer(view, targetEl, operation);
        this.applyHighlight(targetEl, shouldFocus, operation);

        return {
          revealed: true,
        };
      }

      // If the target never appears, show the closest visible ancestor.
      for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        const parentFolder = ancestors[i]!;
        const parentEl = this.findFolderTitleElement(view, parentFolder.path);
        if (parentEl) {
          this.centerElementInContainer(view, parentEl, operation);
          this.applyHighlight(parentEl, shouldFocus, operation);
          return {
            revealed: true,
            reason: specifics.ancestorFallbackReason,
          };
        }
      }

      return {
        revealed: false,
        reason: specifics.targetNotFoundReason,
      };
    } catch (error) {
      if (!this.isOperationCurrent(operation)) {
        return this.cancelledResult("Reveal request was superseded");
      }
      return {
        revealed: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** Centers a row immediately and repeats after layout changes at 60 ms and 160 ms. */
  private centerElementInContainer(
    view: FileExplorerViewInternal,
    targetEl: HTMLElement,
    operation: number
  ): void {
    const performScroll = () => {
      if (!this.isOperationCurrent(operation)) {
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
      this.scheduleCorrection(operation, performScroll, 60);

      this.scheduleCorrection(operation, performScroll, 160);
    }
  }

  private scheduleCorrection(
    operation: number,
    callback: () => void,
    delayMs: number
  ): void {
    const timer = setTimeout(() => {
      this.correctionTimers.delete(timer);
      if (this.isOperationCurrent(operation)) {
        callback();
      }
    }, delayMs);
    this.correctionTimers.add(timer);
  }



  /** Expands a folder through the internal item API or a DOM click fallback. */
  private expandFolderItem(
    view: FileExplorerViewInternal,
    folderPath: string
  ): void {
    const item = view.fileItems?.[folderPath];
    if (item && typeof item.setCollapsed === "function") {
      item.setCollapsed(false);
      return;
    }

    // Use the visible row when the internal item API is unavailable.
    const folderTitle = this.findFolderTitleElement(
      view,
      folderPath
    );
    if (folderTitle) {
      const folderContainer = folderTitle.closest(".nav-folder");
      if (folderContainer?.classList.contains("is-collapsed")) {
        folderTitle.click();
      }
    }
  }

  /** Finds a file or folder title through internal items before querying the DOM. */
  private findTreeTitleElement(
    view: FileExplorerViewInternal,
    path: string,
    kind: "file" | "folder"
  ): HTMLElement | null {
    const selector = kind === "folder" ? ".nav-folder-title" : ".nav-file-title";

    // Internal items are more reliable when the row has already been mounted.
    const item = view.fileItems?.[path];
    if (item) {
      if (item.selfEl) return item.selfEl;
      if (kind === "folder" && item.titleEl) return item.titleEl;
      if (item.el) {
        const title = item.el.querySelector<HTMLElement>(selector);
        if (title) return title;
        return item.el;
      }
    }

    // Fall back to data-path selectors across supported explorer DOM shapes.
    const rootContainer =
      view.navFileContainerEl ||
      view.containerEl ||
      null;

    if (!rootContainer) {
      return null;
    }

    const escapedPath = this.escapeSelector(path);

    if (kind === "folder") {
      const pathEl = rootContainer.querySelector<HTMLElement>(
        `[data-path="${escapedPath}"] ${selector}, ${selector}[data-path="${escapedPath}"], [data-path="${escapedPath}"]`
      );
      if (pathEl) {
        if (pathEl.classList.contains(selector.slice(1))) return pathEl;
        const innerTitle = pathEl.querySelector<HTMLElement>(selector);
        if (innerTitle) return innerTitle;
        return pathEl;
      }
      return null;
    }

    return rootContainer.querySelector<HTMLElement>(
      `[data-path="${escapedPath}"] ${selector}, ${selector}[data-path="${escapedPath}"]`
    );
  }

  /** Finds a file title element for a vault path. */
  private findFileTitleElement(
    view: FileExplorerViewInternal,
    filePath: string
  ): HTMLElement | null {
    return this.findTreeTitleElement(view, filePath, "file");
  }

  /** Finds a folder title element for a vault path. */
  private findFolderTitleElement(
    view: FileExplorerViewInternal,
    folderPath: string
  ): HTMLElement | null {
    return this.findTreeTitleElement(view, folderPath, "folder");
  }


  /** Escapes path characters that can break an attribute selector. */
  private escapeSelector(selector: string): string {
    return selector.replace(/["\\]/g, "\\$&");
  }

  /** Polls once per frame until a virtualized explorer row is rendered. */
  private async waitForElement(
    lookup: () => HTMLElement | null,
    operation: number,
    maxFrames = 12
  ): Promise<HTMLElement | null> {
    for (let i = 0; i < maxFrames; i += 1) {
      if (!this.isOperationCurrent(operation)) {
        return null;
      }
      const el = lookup();
      if (el) return el;
      if (!(await this.nextFrame(operation))) {
        return null;
      }
    }
    return this.isOperationCurrent(operation) ? lookup() : null;
  }

  private nextFrame(operation: number): Promise<boolean> {
    if (!this.isOperationCurrent(operation)) {
      return Promise.resolve(false);
    }

    return new Promise((resolve) => {
      if (typeof requestAnimationFrame === "function") {
        const frame = requestAnimationFrame(() => {
          this.pendingAnimationFrames.delete(frame);
          resolve(this.isOperationCurrent(operation));
        });
        this.pendingAnimationFrames.set(frame, resolve);
      } else {
        const timer = setTimeout(() => {
          this.pendingFrameTimers.delete(timer);
          resolve(this.isOperationCurrent(operation));
        }, 16);
        this.pendingFrameTimers.set(timer, resolve);
      }
    });
  }

  /** Highlights a row, optionally focuses it, and removes the highlight after 2 seconds. */
  private applyHighlight(
    el: HTMLElement,
    focus: boolean,
    operation: number
  ): void {
    if (!this.isOperationCurrent(operation)) {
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
        if (this.isOperationCurrent(operation)) {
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

  /** Cancels pending reveal work and removes any active highlight. */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }

    this.isDisposed = true;
    this.activeOperation = ++this.operationSequence;
    this.cancelPendingAsyncResources();
    this.clearHighlight();
  }

  /** Starts a reveal request and cancels resources from the previous request. */
  private beginOperation(): number | null {
    if (this.isDisposed) {
      return null;
    }

    const operation = ++this.operationSequence;
    this.activeOperation = operation;
    this.cancelPendingAsyncResources();
    this.clearHighlight();
    return operation;
  }

  private isOperationCurrent(operation: number): boolean {
    return !this.isDisposed && this.activeOperation === operation;
  }

  private cancelPendingAsyncResources(): void {
    for (const timer of this.correctionTimers) {
      clearTimeout(timer);
    }
    this.correctionTimers.clear();

    for (const [frame, resolve] of this.pendingAnimationFrames) {
      if (typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frame);
      }
      resolve(false);
    }
    this.pendingAnimationFrames.clear();

    for (const [timer, resolve] of this.pendingFrameTimers) {
      clearTimeout(timer);
      resolve(false);
    }
    this.pendingFrameTimers.clear();
  }

  private cancelledResult(reason: string): ExplorerRevealResult {
    return {
      revealed: false,
      cancelled: true,
      reason,
    };
  }
}
