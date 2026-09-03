import type { Vault, Workspace } from "obsidian";
import { isMarkdownFile } from "../utils/fileUtils";
import type { OpenTabService } from "./OpenTabService";
import type { NoteResult, OpenTabCandidate, OpenTabResult } from "./searchTypes";

export const MAX_RECENT_FILES = 5;

/** Picks the most recently active leaf to represent each open file. */
export function mapBestOpenTabPerPath(
  openTabs: readonly OpenTabCandidate[]
): Map<string, OpenTabCandidate> {
  const bestOpenTabByPath = new Map<string, OpenTabCandidate>();
  for (const tab of openTabs) {
    const existing = bestOpenTabByPath.get(tab.path);
    if (!existing || tab.lastActivatedAt > existing.lastActivatedAt) {
      bestOpenTabByPath.set(tab.path, tab);
    }
  }
  return bestOpenTabByPath;
}

/** Returns recent Markdown files, preserving open-tab behavior when possible. */
export function getRecentFileResults(
  workspace: Workspace,
  vault: Vault,
  openTabService: OpenTabService,
  maxResults: number = MAX_RECENT_FILES
): (NoteResult | OpenTabResult)[] {
  if (typeof workspace.getLastOpenFiles !== "function") {
    return [];
  }

  const openTabs = openTabService.getOpenTabs(workspace, vault);
  const bestOpenTabByPath = mapBestOpenTabPerPath(openTabs);

  const results: (NoteResult | OpenTabResult)[] = [];

  // Obsidian updates its recent-file list later, so place the active file first.
  const activeFile =
    typeof workspace.getActiveFile === "function" ? workspace.getActiveFile() : null;
  const mruPaths = workspace.getLastOpenFiles();
  const orderedPaths = activeFile
    ? [activeFile.path, ...mruPaths.filter((path) => path !== activeFile.path)]
    : mruPaths;

  for (const path of orderedPaths) {
    const file = vault.getAbstractFileByPath(path);
    if (!isMarkdownFile(file)) continue;

    const bestTab = bestOpenTabByPath.get(path);
    if (bestTab) {
      results.push({
        kind: "open-tab",
        key: bestTab.key,
        leaf: bestTab.leaf,
        file: bestTab.file,
        score: 0,
        title: bestTab.title,
        path: bestTab.path,
        isDuplicated: bestTab.isDuplicated,
        isPopout: bestTab.isPopout,
        isPinned: bestTab.isPinned,
        lastActivatedAt: bestTab.lastActivatedAt,
      });
    } else {
      results.push({
        kind: "note",
        key: `note:${file.path}`,
        file,
        score: 0,
        title: file.basename,
        path: file.path,
      });
    }

    if (results.length >= maxResults) break;
  }

  return results;
}
