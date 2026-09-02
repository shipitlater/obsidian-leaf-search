import type { TFile, Vault, Workspace, WorkspaceLeaf } from "obsidian";
import { isMarkdownFile } from "../utils/fileUtils";
import type { OpenTabCandidate } from "./searchTypes";

export const MAX_OPEN_TABS = 15;

/** Resolves a Markdown file from either a loaded view or deferred view state. */
function getMarkdownFileFromLeaf(leaf: WorkspaceLeaf, vault?: Vault): TFile | null {
  if (!leaf) return null;

  // Prefer the live view because it already owns the resolved file.
  const view: unknown = leaf.view;
  if (
    typeof view === "object" &&
    view !== null &&
    "getViewType" in view &&
    typeof (view as { getViewType: unknown }).getViewType === "function" &&
    (view as { getViewType: () => string }).getViewType() === "markdown" &&
    "file" in view
  ) {
    const file = (view as { file: unknown }).file;
    if (isMarkdownFile(file)) {
      return file;
    }
  }

  // Deferred views expose only a file path through their saved view state.
  if (typeof leaf.getViewState === "function") {
    const viewState = leaf.getViewState();
    if (
      viewState &&
      typeof viewState === "object" &&
      viewState.type === "markdown" &&
      viewState.state &&
      typeof viewState.state === "object" &&
      typeof (viewState.state as { file?: unknown }).file === "string"
    ) {
      const filePath = (viewState.state as { file: string }).file;
      const targetVault =
        vault ??
        (leaf as unknown as { app?: { vault?: Vault } }).app?.vault;

      if (targetVault && typeof targetVault.getAbstractFileByPath === "function") {
        const file = targetVault.getAbstractFileByPath(filePath);
        if (isMarkdownFile(file)) {
          return file;
        }
      }
    }
  }

  return null;
}

function isSidePanelLeaf(workspace: Workspace, leaf: WorkspaceLeaf): boolean {
  if (typeof leaf.getRoot !== "function") return false;
  const root = leaf.getRoot();
  const ws = workspace as unknown as { leftSplit?: unknown; rightSplit?: unknown };
  if (ws.leftSplit && root === ws.leftSplit) return true;
  if (ws.rightSplit && root === ws.rightSplit) return true;
  return false;
}

/** Collects open Markdown leaves and tracks their most recent activation. */
export class OpenTabService {
  private activeLeafTimestamps = new WeakMap<WorkspaceLeaf, number>();

  /** Records when a leaf became active for MRU ordering. */
  trackActiveLeaf(leaf: WorkspaceLeaf, timestamp: number = Date.now()): void {
    this.activeLeafTimestamps.set(leaf, timestamp);
  }

  /** Collects every open Markdown leaf outside the side panels. */
  getOpenTabs(workspace: Workspace, vault?: Vault): OpenTabCandidate[] {
    const rawCandidates: Array<{
      leaf: WorkspaceLeaf;
      file: TFile;
      isPopout: boolean;
      isPinned?: boolean;
      lastActivatedAt: number;
    }> = [];

    workspace.iterateAllLeaves((leaf) => {
      if (isSidePanelLeaf(workspace, leaf)) return;

      const file = getMarkdownFileFromLeaf(leaf, vault);
      if (!file) return;

      const container = (leaf as { getContainer?: () => { win?: unknown } }).getContainer?.();
      const mainWindow = typeof window !== "undefined" ? window : globalThis;
      const isPopout =
        container?.win !== undefined && container.win !== mainWindow;
      const isPinned =
        (leaf as { pinned?: boolean }).pinned === true ||
        (typeof leaf.getViewState === "function" && leaf.getViewState()?.pinned === true);
      const lastActivatedAt =
        this.activeLeafTimestamps.get(leaf) ??
        (leaf as { activeTime?: number }).activeTime ??
        0;

      rawCandidates.push({
        leaf,
        file,
        isPopout,
        isPinned,
        lastActivatedAt,
      });
    });

    // Count paths separately so duplicate leaves can be marked in the UI.
    const pathCounts = new Map<string, number>();
    for (const item of rawCandidates) {
      pathCounts.set(item.file.path, (pathCounts.get(item.file.path) ?? 0) + 1);
    }

    const candidates: OpenTabCandidate[] = [];

    for (let i = 0; i < rawCandidates.length; i++) {
      const item = rawCandidates[i]!;
      const count = pathCounts.get(item.file.path) ?? 0;

      candidates.push({
        key: `open-tab-${i}`,
        leaf: item.leaf,
        file: item.file,
        path: item.file.path,
        title: item.file.basename,
        isDuplicated: count > 1,
        isPopout: item.isPopout,
        isPinned: item.isPinned,
        lastActivatedAt: item.lastActivatedAt,
      });
    }

    return candidates;
  }

  /** Checks that a leaf still exists and still points to the expected file. */
  isLeafAlive(
    workspace: Workspace,
    leaf: WorkspaceLeaf,
    file: TFile,
    vault?: Vault
  ): boolean {
    let exists = false;
    workspace.iterateAllLeaves((l) => {
      if (l === leaf) {
        exists = true;
      }
    });

    if (!exists) return false;

    const currentFile = getMarkdownFileFromLeaf(leaf, vault);
    return currentFile !== null && currentFile.path === file.path;
  }
}
