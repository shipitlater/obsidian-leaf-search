import MiniSearch, { type SearchResult as MiniSearchResult } from "minisearch";
import type { MetadataCache, Vault } from "obsidian";
import { InitialIndexBuilder } from "../lifecycle/InitialIndexBuilder";
import { folderPrefix, normalizeQuery } from "../utils/fileUtils";
import { IndexMutationJournal } from "./IndexMutationJournal";
import type {
  IndexedNote,
  IndexState,
  MarkdownSearchResult,
  StoredNote,
} from "./searchTypes";

export type { MarkdownSearchResult } from "./searchTypes";

type IndexStateListener = (state: IndexState) => void;

export const SEARCH_FIELD_BOOSTS = {
  title: 8,
  frontmatterTitle: 6,
  aliases: 5,
  headings: 4,
  path: 3,
  content: 1,
} as const;

/** Owns the searchable note index, stored note data, and initial-build lifecycle. */
export class MarkdownIndexService {
  private miniSearch: MiniSearch<IndexedNote>;
  private documents = new Map<string, StoredNote>();
  private state: IndexState = "idle";
  private stateListeners = new Set<IndexStateListener>();
  private buildSequence = 0;
  private activeBuildToken: number | null = null;
  private journal = new IndexMutationJournal();
  private builder = new InitialIndexBuilder();
  private isDisposed = false;

  constructor() {
    this.miniSearch = this.createMiniSearch();
  }

  private createMiniSearch(): MiniSearch<IndexedNote> {
    return new MiniSearch<IndexedNote>({
      idField: "id",
      fields: [
        "title",
        "frontmatterTitle",
        "aliases",
        "headings",
        "path",
        "content",
      ],
      storeFields: ["path", "title"],
      searchOptions: {
        boost: SEARCH_FIELD_BOOSTS,
        prefix: true,
        combineWith: "AND",
      },
    });
  }

  getState(): IndexState {
    return this.state;
  }

  /** Subscribes to index state changes and returns an unsubscribe function. */
  subscribeState(listener: IndexStateListener): () => void {
    if (this.isDisposed) {
      return () => {};
    }

    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  getStoredNote(path: string): StoredNote | undefined {
    return this.documents.get(path);
  }

  addOrUpdate(note: IndexedNote, stored: StoredNote): void {
    this.upsertInto(this.miniSearch, this.documents, note, stored);
    this.markPathChanged(stored.path);
  }

  remove(path: string): void {
    this.removeFrom(this.miniSearch, this.documents, path);
    this.markPathRemoved(path);
  }

  removeByPathPrefix(targetPath: string): void {
    this.removeByPathPrefixFrom(this.miniSearch, this.documents, targetPath);
    this.markPathRemoved(targetPath);
  }

  /** Records a path change that must be replayed after an active initial build. */
  markPathChanged(path: string): void {
    if (this.activeBuildToken === null || this.isDisposed) {
      return;
    }
    this.journal.markPathChanged(path);
  }

  /** Records a removed path tree that must be replayed after an active initial build. */
  markPathRemoved(path: string): void {
    if (this.activeBuildToken === null || this.isDisposed) {
      return;
    }
    this.journal.markPathRemoved(path);
  }

  private upsertInto(
    miniSearch: MiniSearch<IndexedNote>,
    documents: Map<string, StoredNote>,
    note: IndexedNote,
    stored: StoredNote
  ): void {
    if (miniSearch.has(note.id)) {
      miniSearch.discard(note.id);
    }
    miniSearch.add(note);
    documents.set(stored.path, stored);
  }

  private removeFrom(
    miniSearch: MiniSearch<IndexedNote>,
    documents: Map<string, StoredNote>,
    path: string
  ): void {
    if (miniSearch.has(path)) {
      miniSearch.discard(path);
    }
    documents.delete(path);
  }

  private removeByPathPrefixFrom(
    miniSearch: MiniSearch<IndexedNote>,
    documents: Map<string, StoredNote>,
    targetPath: string
  ): void {
    const normalizedPrefix = folderPrefix(targetPath);
    const pathsToRemove: string[] = [];

    for (const path of documents.keys()) {
      if (path === targetPath || path.startsWith(normalizedPrefix)) {
        pathsToRemove.push(path);
      }
    }

    for (const path of pathsToRemove) {
      if (miniSearch.has(path)) {
        miniSearch.discard(path);
      }
      documents.delete(path);
    }
  }

  clear(): void {
    this.buildSequence += 1;
    this.activeBuildToken = null;
    this.journal.clear();
    this.miniSearch = this.createMiniSearch();
    this.documents.clear();
    this.setState("idle");
  }

  dispose(): void {
    if (this.isDisposed) {
      return;
    }

    this.clear();
    this.isDisposed = true;
    this.stateListeners.clear();
  }

  /** Searches the current index and exposes the match metadata used by the UI. */
  search(rawQuery: string, limit = 100): MarkdownSearchResult[] {
    const query = normalizeQuery(rawQuery);
    if (!query) {
      return [];
    }

    // Avoid noisy fuzzy matches for queries shorter than three characters.
    const fuzzy = query.length >= 3 ? 0.2 : false;
    const rawResults: MiniSearchResult[] = this.miniSearch.search(query, {
      boost: SEARCH_FIELD_BOOSTS,
      prefix: true,
      fuzzy,
      combineWith: "AND",
    });

    const sliced = rawResults.slice(0, limit);
    // MiniSearch keys match metadata by its normalized lowercase terms.
    return sliced.map((hit) => ({
      id: String(hit.id),
      score: hit.score,
      terms: hit.terms,
      match: hit.match as Record<string, string[]>,
    }));
  }

  /**
   * Builds a replacement index in chunks, then replays changes received during the build.
   */
  async buildInitialIndex(
    vault: Vault,
    metadataCache: MetadataCache,
    chunkSize = 100,
    concurrency = 6
  ): Promise<void> {
    if (this.isDisposed) {
      return;
    }

    const buildToken = ++this.buildSequence;
    this.activeBuildToken = buildToken;
    this.journal.clear();
    this.setState("building");
    try {
      const files = vault.getMarkdownFiles();
      const indexedNotes: IndexedNote[] = [];
      const storedNotes: StoredNote[] = [];

      const isBuildActive = (): boolean => this.isBuildActive(buildToken);

      for (let i = 0; i < files.length; i += chunkSize) {
        const chunk = files.slice(i, i + chunkSize);

        const chunkResults = await this.builder.processFilesWithConcurrency(
          chunk,
          vault,
          metadataCache,
          concurrency,
          isBuildActive
        );

        if (!isBuildActive()) {
          if (this.state === "building" && this.activeBuildToken === null) {
            this.setState(this.documents.size > 0 ? "ready" : "idle");
          }
          return;
        }

        for (const item of chunkResults) {
          if (item) {
            indexedNotes.push(item.indexed);
            storedNotes.push(item.stored);
          }
        }

        // Yield between chunks so Obsidian can keep processing UI and vault work.
        await Promise.resolve();
        if (!isBuildActive()) {
          if (this.state === "building" && this.activeBuildToken === null) {
            this.setState(this.documents.size > 0 ? "ready" : "idle");
          }
          return;
        }
      }

      // Populate a separate index before swapping it into live search.
      const newMiniSearch = this.createMiniSearch();
      const newDocuments = new Map<string, StoredNote>();

      if (indexedNotes.length > 0) {
        const miniSearchChunkSize = 100;
        for (let i = 0; i < indexedNotes.length; i += miniSearchChunkSize) {
          newMiniSearch.addAll(indexedNotes.slice(i, i + miniSearchChunkSize));
          await Promise.resolve();
          if (!isBuildActive()) {
            if (this.state === "building" && this.activeBuildToken === null) {
              this.setState(this.documents.size > 0 ? "ready" : "idle");
            }
            return;
          }
        }
        for (const stored of storedNotes) {
          newDocuments.set(stored.path, stored);
        }
      }

      if (!isBuildActive()) {
        if (this.state === "building" && this.activeBuildToken === null) {
          this.setState(this.documents.size > 0 ? "ready" : "idle");
        }
        return;
      }
      this.miniSearch = newMiniSearch;
      this.documents = newDocuments;

      const reconciled = await this.journal.reconcile({
        vault,
        metadataCache,
        isBuildActive,
        readFile: (file) => this.builder.readFile(file, vault, metadataCache, isBuildActive),
        miniSearch: this.miniSearch,
        documents: this.documents,
        upsertInto: this.upsertInto.bind(this),
        removeFrom: this.removeFrom.bind(this),
        removeByPathPrefixFrom: this.removeByPathPrefixFrom.bind(this),
      });
      if (!reconciled || !isBuildActive()) {
        return;
      }

      this.activeBuildToken = null;
      this.journal.clear();
      this.setState("ready");
    } catch (error) {
      if (!this.isBuildActive(buildToken)) {
        return;
      }
      this.activeBuildToken = null;
      this.setState("failed");
      console.error("[leaf-search] 초기 인덱스 생성 실패:", error);
    }
  }

  private setState(state: IndexState): void {
    if (this.state === state) {
      return;
    }

    this.state = state;
    for (const listener of this.stateListeners) {
      listener(state);
    }
  }

  private isBuildActive(buildToken: number): boolean {
    return this.activeBuildToken === buildToken && !this.isDisposed;
  }
}

