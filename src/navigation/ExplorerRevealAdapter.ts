import type { App, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import {
  expandFolderItem,
  findFileTitleElement,
  findFolderTitleElement,
} from "./explorerDomResolver";
import { ExplorerHighlighter } from "./ExplorerHighlighter";
import type {
  ExtendedAppInternal,
  ExplorerRevealResult,
  FileExplorerPluginInstance,
  FileExplorerViewInternal,
} from "./explorerInternalTypes";
import { ExplorerScrollHelper } from "./ExplorerScrollHelper";

/** Isolates File Explorer internals used to reveal, center, and highlight paths. */
export class ExplorerRevealAdapter {
  private highlighter = new ExplorerHighlighter();
  private scrollHelper = new ExplorerScrollHelper();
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

  get correctionTimers(): Set<ReturnType<typeof setTimeout>> {
    return this.scrollHelper.correctionTimers;
  }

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
        findFolderTitleElement(view, folder.path),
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
      findTargetElement: (view) => findFileTitleElement(view, file.path),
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
        expandFolderItem(view, ancestor.path);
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

      const isCurrent = (): boolean => this.isOperationCurrent(operation);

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

        this.scrollHelper.centerElementInContainer(view, targetEl, isCurrent);
        this.highlighter.applyHighlight(targetEl, shouldFocus, isCurrent);

        return {
          revealed: true,
        };
      }

      // If the target never appears, show the closest visible ancestor.
      for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        const parentFolder = ancestors[i]!;
        const parentEl = findFolderTitleElement(view, parentFolder.path);
        if (parentEl) {
          this.scrollHelper.centerElementInContainer(view, parentEl, isCurrent);
          this.highlighter.applyHighlight(parentEl, shouldFocus, isCurrent);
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

  /** Removes every highlight owned by this adapter. */
  clearHighlight(): void {
    this.highlighter.clearHighlight();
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
    this.scrollHelper.cancelCorrectionTimers();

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

