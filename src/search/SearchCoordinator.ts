import type { TFolder, Vault, Workspace } from "obsidian";
import { t } from "../i18n/i18n";
import type { ResultSection } from "../modal/modalTypes";
import { isMarkdownFile } from "../utils/fileUtils";
import type { ExcerptService } from "./ExcerptService";
import type { FolderSearchService } from "./FolderSearchService";
import { selectFrontmatterMatch } from "./frontmatterMatch";
import type { KeywordScore } from "./keywordScorer";
import { scoreKeywords } from "./keywordScorer";
import type { MarkdownIndexService } from "./MarkdownIndexService";
import type { OpenTabService } from "./OpenTabService";
import type {
  FolderResult,
  IndexState,
  MatchRange,
  NoteResult,
  OpenTabCandidate,
  OpenTabResult,
  SearchResult,
} from "./searchTypes";

export interface UnifiedSearchResponse {
  sections: ResultSection<SearchResult>[];
  totalHits: number;
  indexState: IndexState;
}

const MAX_UNIFIED_RESULTS = 50;
const MAX_TAB_RESULTS = 50;
const MAX_RECENT_FILES = 5;

/** Combines index, open-tab, excerpt, and folder sources into UI result sections. */
export class SearchCoordinator {
  constructor(
    private markdownIndexService: MarkdownIndexService,
    private openTabService: OpenTabService,
    private excerptService: ExcerptService,
    private folderSearchService: FolderSearchService
  ) {}

  subscribeIndexState(listener: (state: IndexState) => void): () => void {
    return this.markdownIndexService.subscribeState(listener);
  }

  /** Picks the most recently active leaf to represent each open file. */
  private mapBestOpenTabPerPath(openTabs: readonly OpenTabCandidate[]): Map<string, OpenTabCandidate> {
    const bestOpenTabByPath = new Map<string, OpenTabCandidate>();
    for (const tab of openTabs) {
      const existing = bestOpenTabByPath.get(tab.path);
      if (!existing || tab.lastActivatedAt > existing.lastActivatedAt) {
        bestOpenTabByPath.set(tab.path, tab);
      }
    }
    return bestOpenTabByPath;
  }

  /** Mirrors the renderer's display-path rule so highlight offsets stay aligned. */
  private extractParentDisplayPathForHighlight(path: string, title: string): string {
    const lastSlash = path.lastIndexOf("/");
    if (lastSlash === -1) {
      return "";
    }
    const directory = path.slice(0, lastSlash);
    const filename = path.slice(lastSlash + 1);
    const dotIndex = filename.lastIndexOf(".");
    const stem = dotIndex > 0 ? filename.slice(0, dotIndex) : filename;
    return stem === title ? directory : path;
  }

  /** Returns recent Markdown files, preserving open-tab behavior when possible. */
  private getRecentFileResults(
    workspace: Workspace,
    vault: Vault
  ): (NoteResult | OpenTabResult)[] {
    if (typeof workspace.getLastOpenFiles !== "function") {
      return [];
    }

    const openTabs = this.openTabService.getOpenTabs(workspace, vault);
    const bestOpenTabByPath = this.mapBestOpenTabPerPath(openTabs);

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

      if (results.length >= MAX_RECENT_FILES) break;
    }

    return results;
  }

  /** Merges indexed notes and representative open tabs into one ranked list. */
  searchUnified(
    rawQuery: string,
    workspace: Workspace,
    vault: Vault
  ): UnifiedSearchResponse {
    const query = rawQuery.normalize("NFC").trim();
    const indexState = this.markdownIndexService.getState();

    // An empty unified query shows recent files instead of searching the index.
    if (!query) {
      const recentResults = this.getRecentFileResults(workspace, vault);
      if (recentResults.length === 0) {
        return {
          sections: [],
          totalHits: 0,
          indexState,
        };
      }

      return {
        sections: [
          {
            id: "notes",
            label: t("sections.files"),
            items: recentResults,
            total: recentResults.length,
            isRecent: true,
          },
        ],
        totalHits: recentResults.length,
        indexState,
      };
    }

    const hits = this.markdownIndexService.search(query, 100);
    const openTabs = this.openTabService.getOpenTabs(workspace, vault);
    const bestOpenTabByPath = this.mapBestOpenTabPerPath(openTabs);

    const queryTerms = query.split(/\s+/).filter(Boolean);
    const combinedResults: (OpenTabResult | NoteResult)[] = [];

    for (const hit of hits) {
      const bestTab = bestOpenTabByPath.get(hit.id);
      const storedNote = this.markdownIndexService.getStoredNote(hit.id);
      const frontmatterMatch = storedNote
        ? selectFrontmatterMatch(storedNote, hit.terms, hit.match)
        : undefined;

      let excerpt: string | undefined;
      let excerptRanges: MatchRange[] = [];
      const effectiveTerms = hit.terms.length > 0 ? hit.terms : queryTerms;

      if (storedNote) {
        const gen = this.excerptService.generateExcerpt(
          storedNote,
          effectiveTerms
        );
        excerpt = gen.excerpt;
        excerptRanges = gen.matchRanges;
      }

      let pathMatchRanges: MatchRange[] | undefined;

      if (bestTab) {
        // Highlight only terms MiniSearch confirms were matched in the path field.
        if (storedNote && hit.match && hit.terms.length > 0) {
          const parentPathForHighlight = this.extractParentDisplayPathForHighlight(
            storedNote.path,
            bestTab.title
          );
          if (parentPathForHighlight) {
            const pathTerms = hit.terms.filter((term) => hit.match[term]?.includes("path"));
            if (pathTerms.length > 0) {
              const ranges = this.excerptService.calculateMatchRanges(
                parentPathForHighlight,
                pathTerms
              );
              if (ranges.length > 0) pathMatchRanges = ranges;
            }
          }
        }

        const titleMatchRanges = this.excerptService.calculateMatchRanges(
          bestTab.title,
          effectiveTerms
        );

        // Add a +0.5 open-tab bonus before sorting the combined results.
        combinedResults.push({
          kind: "open-tab",
          key: bestTab.key,
          leaf: bestTab.leaf,
          file: bestTab.file,
          score: hit.score + 0.5,
          title: bestTab.title,
          path: bestTab.path,
          isDuplicated: bestTab.isDuplicated,
          isPopout: bestTab.isPopout,
          isPinned: bestTab.isPinned,
          lastActivatedAt: bestTab.lastActivatedAt,
          excerpt,
          titleMatchRanges: titleMatchRanges.length > 0 ? titleMatchRanges : undefined,
          excerptMatchRanges: excerptRanges.length > 0 ? excerptRanges : undefined,
          pathMatchRanges,
          frontmatterMatch,
        });
      } else {
        const file = vault.getAbstractFileByPath(hit.id);
        if (!isMarkdownFile(file)) continue;

        // Use the same strict term-field check for closed note results.
        if (storedNote && hit.match && hit.terms.length > 0) {
          const parentPathForHighlight = this.extractParentDisplayPathForHighlight(
            storedNote.path,
            file.basename
          );
          if (parentPathForHighlight) {
            const pathTerms = hit.terms.filter((term) => hit.match[term]?.includes("path"));
            if (pathTerms.length > 0) {
              const ranges = this.excerptService.calculateMatchRanges(
                parentPathForHighlight,
                pathTerms
              );
              if (ranges.length > 0) pathMatchRanges = ranges;
            }
          }
        }

        const titleMatchRanges = this.excerptService.calculateMatchRanges(
          file.basename,
          effectiveTerms
        );

        combinedResults.push({
          kind: "note",
          key: `note:${hit.id}`,
          file,
          score: hit.score,
          title: file.basename,
          path: file.path,
          excerpt,
          titleMatchRanges: titleMatchRanges.length > 0 ? titleMatchRanges : undefined,
          excerptMatchRanges: excerptRanges.length > 0 ? excerptRanges : undefined,
          pathMatchRanges,
          frontmatterMatch,
        });
      }
    }

    const lowerQuery = query.toLowerCase();
    // Apply deterministic tie-breakers after the main search score.
    combinedResults.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aExact = a.title.toLowerCase() === lowerQuery;
      const bExact = b.title.toLowerCase() === lowerQuery;
      if (aExact !== bExact) return aExact ? -1 : 1;
      const aPrefix = a.title.toLowerCase().startsWith(lowerQuery);
      const bPrefix = b.title.toLowerCase().startsWith(lowerQuery);
      if (aPrefix !== bPrefix) return aPrefix ? -1 : 1;
      const aIsOpen = a.kind === "open-tab";
      const bIsOpen = b.kind === "open-tab";
      if (aIsOpen !== bIsOpen) return aIsOpen ? -1 : 1;
      const aActivated = a.kind === "open-tab" ? (a.lastActivatedAt ?? 0) : 0;
      const bActivated = b.kind === "open-tab" ? (b.lastActivatedAt ?? 0) : 0;
      if (bActivated !== aActivated) return bActivated - aActivated;
      return a.path.localeCompare(b.path);
    });

    const maxResults = MAX_UNIFIED_RESULTS;
    const finalResults = combinedResults.slice(0, maxResults);

    const sections: ResultSection<SearchResult>[] = [];
    if (finalResults.length > 0) {
      sections.push({
        id: "notes",
        label: t("sections.files"),
        items: finalResults,
        total: combinedResults.length,
      });
    }

    return {
      sections,
      totalHits: finalResults.length,
      indexState,
    };
  }

  /** Searches individual open leaves, keeping duplicate files as separate targets. */
  searchTabs(
    rawQuery: string,
    workspace: Workspace,
    vault?: Vault
  ): ResultSection<OpenTabResult> {
    const openTabs = this.openTabService.getOpenTabs(workspace, vault);
    const trimmedQuery = rawQuery.trim().normalize("NFC");

    // An empty tab query sorts open leaves by MRU before applying the result limit.
    if (trimmedQuery.length === 0) {
      const sorted = [...openTabs].sort((a, b) => {
        if (b.lastActivatedAt !== a.lastActivatedAt) {
          return b.lastActivatedAt - a.lastActivatedAt;
        }
        return a.path.localeCompare(b.path);
      });

      const items: OpenTabResult[] = sorted.map((tab) => ({
        kind: "open-tab",
        key: tab.key,
        leaf: tab.leaf,
        file: tab.file,
        score: 0,
        title: tab.title,
        path: tab.path,
        isDuplicated: tab.isDuplicated,
        isPopout: tab.isPopout,
        isPinned: tab.isPinned,
        lastActivatedAt: tab.lastActivatedAt,
      }));

      return {
        id: "open-tabs",
        label: t("sections.openTabs"),
        items: items.slice(0, MAX_TAB_RESULTS),
        total: items.length,
      };
    }

    const normalizedQuery = trimmedQuery.toLowerCase();
    const keywords = normalizedQuery.split(/\s+/).filter(Boolean);
    const scoredResults: OpenTabResult[] = [];

    for (const tab of openTabs) {
      const titleLower = tab.title.toLowerCase();
      const pathLower = tab.path.toLowerCase();

      const scored: KeywordScore | null = scoreKeywords(
        keywords,
        titleLower,
        tab.title.length,
        pathLower
      );

      if (scored) {
        // Prefer recently active tabs when their text scores are otherwise close.
        const mruBonus = tab.lastActivatedAt > 0 ? 10 : 0;
        const finalScore = scored.totalScore + mruBonus;

        let pathMatchRanges: MatchRange[] | undefined;
        const pathKeywords = scored.pathMatchedKeywords ?? [];
        if (pathKeywords.length > 0) {
          const parentPath = this.extractParentDisplayPathForHighlight(tab.path, tab.title);
          if (parentPath) {
            const ranges = this.excerptService.calculateMatchRanges(parentPath, pathKeywords);
            if (ranges.length > 0) pathMatchRanges = ranges;
          }
        }

        scoredResults.push({
          kind: "open-tab",
          key: tab.key,
          leaf: tab.leaf,
          file: tab.file,
          score: finalScore,
          title: tab.title,
          path: tab.path,
          isDuplicated: tab.isDuplicated,
          isPopout: tab.isPopout,
          isPinned: tab.isPinned,
          lastActivatedAt: tab.lastActivatedAt,
          titleMatchRanges:
            scored.mergedRanges.length > 0 ? scored.mergedRanges : undefined,
          pathMatchRanges,
        });
      }
    }

    scoredResults.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.lastActivatedAt !== a.lastActivatedAt) return b.lastActivatedAt - a.lastActivatedAt;
      return a.path.localeCompare(b.path);
    });

    return {
      id: "open-tabs",
      label: t("sections.openTabs"),
      items: scoredResults.slice(0, MAX_TAB_RESULTS),
      total: scoredResults.length,
    };
  }

  /** Wraps folder results in the section contract expected by the modal. */
  searchFolders(query: string, folders: TFolder[]): ResultSection<FolderResult> {
    const { items, total } = this.folderSearchService.search(query, folders);
    return {
      id: "folders",
      label: t("sections.folders"),
      items,
      total,
    };
  }
}
