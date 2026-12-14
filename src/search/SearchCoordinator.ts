import type { TFolder, Vault, Workspace } from "obsidian";
import { t } from "../i18n/i18n";
import type { ResultSection } from "../modal/modalTypes";
import { getParentDisplayPath, isMarkdownFile, normalizeQuery } from "../utils/fileUtils";
import type { ExcerptService } from "./ExcerptService";
import type { FolderSearchService } from "./FolderSearchService";
import { selectFrontmatterMatch } from "./frontmatterMatch";
import type { KeywordScore } from "./keywordScorer";
import { scoreKeywords } from "./keywordScorer";
import type { MarkdownIndexService, MarkdownSearchResult } from "./MarkdownIndexService";
import type { OpenTabService } from "./OpenTabService";
import { getRecentFileResults, mapBestOpenTabPerPath } from "./recentFilesProvider";
import type {
  FolderResult,
  IndexState,
  MatchRange,
  NoteResult,
  OpenTabResult,
  SearchResult,
  StoredNote,
} from "./searchTypes";

export interface UnifiedSearchResponse {
  sections: ResultSection<SearchResult>[];
  totalHits: number;
  indexState: IndexState;
}

const MAX_UNIFIED_RESULTS = 50;
const MAX_TAB_RESULTS = 50;

/** Resolves highlighting match ranges for the parent path if MiniSearch matched the path field. */
function resolvePathMatchRanges(
  storedNote: StoredNote | undefined,
  title: string,
  hit: MarkdownSearchResult,
  excerptService: ExcerptService
): MatchRange[] | undefined {
  if (!storedNote || !hit.match || hit.terms.length === 0) {
    return undefined;
  }
  const parentPathForHighlight = getParentDisplayPath(storedNote.path, title);
  if (!parentPathForHighlight) {
    return undefined;
  }
  const pathTerms = hit.terms.filter((term) => hit.match[term]?.includes("path"));
  if (pathTerms.length === 0) {
    return undefined;
  }
  const ranges = excerptService.calculateMatchRanges(parentPathForHighlight, pathTerms);
  return ranges.length > 0 ? ranges : undefined;
}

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

  /** Merges indexed notes and representative open tabs into one ranked list. */
  searchUnified(
    rawQuery: string,
    workspace: Workspace,
    vault: Vault
  ): UnifiedSearchResponse {
    const query = normalizeQuery(rawQuery);
    const indexState = this.markdownIndexService.getState();

    // An empty unified query shows recent files instead of searching the index.
    if (!query) {
      const recentResults = getRecentFileResults(
        workspace,
        vault,
        this.openTabService
      );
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
    const bestOpenTabByPath = mapBestOpenTabPerPath(openTabs);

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

      if (bestTab) {
        const pathMatchRanges = resolvePathMatchRanges(
          storedNote,
          bestTab.title,
          hit,
          this.excerptService
        );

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

        const pathMatchRanges = resolvePathMatchRanges(
          storedNote,
          file.basename,
          hit,
          this.excerptService
        );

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
    const trimmedQuery = normalizeQuery(rawQuery);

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

    // Tabs use the same index search as files (title, frontmatter, headings, body, path).
    const hitsByPath = new Map<string, MarkdownSearchResult>();
    for (const hit of this.markdownIndexService.search(trimmedQuery, Infinity)) {
      hitsByPath.set(hit.id, hit);
    }

    const normalizedQuery = trimmedQuery.toLowerCase();
    const queryTerms = normalizedQuery.split(/\s+/).filter(Boolean);
    const indexedResults: OpenTabResult[] = [];
    const titleOnlyResults: OpenTabResult[] = [];

    for (const tab of openTabs) {
      const hit = hitsByPath.get(tab.path);
      if (hit) {
        const storedNote = this.markdownIndexService.getStoredNote(hit.id);
        const effectiveTerms = hit.terms.length > 0 ? hit.terms : queryTerms;
        const gen = storedNote
          ? this.excerptService.generateExcerpt(storedNote, effectiveTerms)
          : undefined;
        const titleMatchRanges = this.excerptService.calculateMatchRanges(
          tab.title,
          effectiveTerms
        );

        indexedResults.push({
          kind: "open-tab",
          key: tab.key,
          leaf: tab.leaf,
          file: tab.file,
          score: hit.score,
          title: tab.title,
          path: tab.path,
          isDuplicated: tab.isDuplicated,
          isPopout: tab.isPopout,
          isPinned: tab.isPinned,
          lastActivatedAt: tab.lastActivatedAt,
          excerpt: gen?.excerpt,
          titleMatchRanges: titleMatchRanges.length > 0 ? titleMatchRanges : undefined,
          excerptMatchRanges:
            gen && gen.matchRanges.length > 0 ? gen.matchRanges : undefined,
          pathMatchRanges: resolvePathMatchRanges(
            storedNote,
            tab.title,
            hit,
            this.excerptService
          ),
          frontmatterMatch: storedNote
            ? selectFrontmatterMatch(storedNote, hit.terms, hit.match)
            : undefined,
        });
        continue;
      }

      // Tabs the index does not return still match by substring on title or path.
      const scored: KeywordScore | null = scoreKeywords(
        queryTerms,
        tab.title.toLowerCase(),
        tab.title.length,
        tab.path.toLowerCase()
      );
      if (!scored) continue;

      let pathMatchRanges: MatchRange[] | undefined;
      const pathKeywords = scored.pathMatchedKeywords ?? [];
      if (pathKeywords.length > 0) {
        const parentPath = getParentDisplayPath(tab.path, tab.title);
        if (parentPath) {
          const ranges = this.excerptService.calculateMatchRanges(parentPath, pathKeywords);
          if (ranges.length > 0) pathMatchRanges = ranges;
        }
      }

      titleOnlyResults.push({
        kind: "open-tab",
        key: tab.key,
        leaf: tab.leaf,
        file: tab.file,
        score: scored.totalScore,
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

    // Index scores and keyword scores use different scales, so rank them as separate groups.
    const compare = (a: OpenTabResult, b: OpenTabResult): number => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.lastActivatedAt !== a.lastActivatedAt) return b.lastActivatedAt - a.lastActivatedAt;
      return a.path.localeCompare(b.path);
    };
    const scoredResults = [
      ...indexedResults.sort(compare),
      ...titleOnlyResults.sort(compare),
    ];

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
