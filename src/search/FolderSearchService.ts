import type { TFolder } from "obsidian";
import { normalizeQuery } from "../utils/fileUtils";
import { calculateMatchRanges } from "./fuzzyUtils";
import { scoreKeywords } from "./keywordScorer";
import type { FolderResult, MatchRange } from "./searchTypes";

export const MAX_FOLDER_RESULTS = 50;

export interface FolderSearchResponse {
  items: FolderResult[];
  total: number;
}

/** Searches vault folders with lightweight title and path scoring. */
export class FolderSearchService {
  /**
   * Searches the provided folders while excluding the vault root.
   * The total count is measured before the visible result limit is applied.
   */
  search(query: string, folders: readonly TFolder[]): FolderSearchResponse {
    const validFolders = folders.filter((folder) => !folder.isRoot());
    const trimmedQuery = normalizeQuery(query);

    if (trimmedQuery.length === 0) {
      const all = this.getAllSortedResults(validFolders);
      return { items: all.slice(0, MAX_FOLDER_RESULTS), total: all.length };
    }

    const normalizedQuery = trimmedQuery.toLowerCase();
    const keywords = normalizedQuery.split(/\s+/).filter(Boolean);

    const scoredResults: FolderResult[] = [];

    for (const folder of validFolders) {
      const folderName = folder.name.normalize("NFC").toLowerCase();
      const folderPath = folder.path.normalize("NFC").toLowerCase();

      const scored = scoreKeywords(keywords, folderName, folder.name.length, folderPath);

      if (scored) {
        // Slightly prefer shallow, shorter paths when text scores are close.
        const depth = folder.path.split("/").length;
        let totalScore = scored.totalScore - depth * 5;
        totalScore -= folder.path.length * 0.05;

        const parentPath = this.extractParentPath(folder);
        let pathMatchRanges: MatchRange[] | undefined;
        if (parentPath !== "/" && keywords.length > 0) {
          const ranges = calculateMatchRanges(parentPath, keywords);
          if (ranges.length > 0) {
            pathMatchRanges = ranges;
          }
        }

        scoredResults.push({
          kind: "folder",
          key: folder.path,
          folder,
          score: totalScore,
          title: folder.name,
          parentPath,
          titleMatchRanges: scored.mergedRanges.length > 0 ? scored.mergedRanges : undefined,
          pathMatchRanges,
        });
      }
    }

    // Rank by score, then use the full path for stable ordering.
    scoredResults.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.folder.path.localeCompare(b.folder.path);
    });

    return {
      items: scoredResults.slice(0, MAX_FOLDER_RESULTS),
      total: scoredResults.length,
    };
  }

  /** Returns all folders in path order for an empty query. */
  private getAllSortedResults(folders: readonly TFolder[]): FolderResult[] {
    const sorted = [...folders].sort((a, b) => a.path.localeCompare(b.path));
    return sorted.map((folder) => ({
      kind: "folder",
      key: folder.path,
      folder,
      score: 0,
      title: folder.name,
      parentPath: this.extractParentPath(folder),
    }));
  }

  /** Returns the parent path shown below a folder result. */
  private extractParentPath(folder: TFolder): string {
    if (!folder.parent || folder.parent.isRoot()) {
      return "/";
    }
    return folder.parent.path;
  }
}
