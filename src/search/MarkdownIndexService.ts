import MiniSearch, { type SearchResult as MiniSearchResult } from "minisearch";
import type { MetadataCache, TFile, Vault } from "obsidian";
import { folderPrefix, isMarkdownFile } from "../utils/fileUtils";
import { extractSearchNote } from "./noteExtraction";
import type {
  IndexedNote,
  IndexState,
  MarkdownSearchResult,
  StoredNote,
} from "./searchTypes";

export type { MarkdownSearchResult } from "./searchTypes";

interface PendingIndexMutation {
  kind: "reindex" | "remove-prefix";
  path: string;
  sequence: number;
}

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
  private mutationSequence = 0;
  private pendingMutations = new Map<string, PendingIndexMutation>();
  private changedPathSequences = new Map<string, number>();
  private removedPrefixSequences = new Map<string, number>();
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

    const sequence = ++this.mutationSequence;
    this.changedPathSequences.set(path, sequence);
    this.pendingMutations.set(`reindex:${path}`, {
      kind: "reindex",
      path,
      sequence,
    });
  }

  /** Records a removed path tree that must be replayed after an active initial build. */
  markPathRemoved(path: string): void {
    if (this.activeBuildToken === null || this.isDisposed) {
      return;
    }

    const sequence = ++this.mutationSequence;
    this.removedPrefixSequences.set(path, sequence);
    this.pendingMutations.set(`remove-prefix:${path}`, {
      kind: "remove-prefix",
      path,
      sequence,
    });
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
    this.pendingMutations.clear();
    this.changedPathSequences.clear();
    this.removedPrefixSequences.clear();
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
    const query = rawQuery.normalize("NFC").trim();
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
    this.pendingMutations.clear();
    this.changedPathSequences.clear();
    this.removedPrefixSequences.clear();
    this.setState("building");
    try {
      const files = vault.getMarkdownFiles();
      const indexedNotes: IndexedNote[] = [];
      const storedNotes: StoredNote[] = [];

      for (let i = 0; i < files.length; i += chunkSize) {
        const chunk = files.slice(i, i + chunkSize);

        const chunkResults = await this.processFilesWithConcurrency(
          chunk,
          vault,
          metadataCache,
          concurrency,
          buildToken
        );

        if (!this.isBuildActive(buildToken)) {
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
        if (!this.isBuildActive(buildToken)) {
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
          if (!this.isBuildActive(buildToken)) {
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

      if (!this.isBuildActive(buildToken)) {
        if (this.state === "building" && this.activeBuildToken === null) {
          this.setState(this.documents.size > 0 ? "ready" : "idle");
        }
        return;
      }
      this.miniSearch = newMiniSearch;
      this.documents = newDocuments;

      const reconciled = await this.reconcileInitialMutations(
        vault,
        metadataCache,
        buildToken
      );
      if (!reconciled || !this.isBuildActive(buildToken)) {
        return;
      }

      this.activeBuildToken = null;
      this.pendingMutations.clear();
      this.changedPathSequences.clear();
      this.removedPrefixSequences.clear();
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

  private latestMutationSequenceForPath(path: string): number {
    let latest = this.changedPathSequences.get(path) ?? 0;
    for (const [prefix, sequence] of this.removedPrefixSequences) {
      const normalizedPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
      if (path === prefix || path.startsWith(normalizedPrefix)) {
        latest = Math.max(latest, sequence);
      }
    }
    return latest;
  }

  /** Replays the mutation journal until no changes remain for the initial build. */
  private async reconcileInitialMutations(
    vault: Vault,
    metadataCache: MetadataCache,
    buildToken: number
  ): Promise<boolean> {
    while (this.isBuildActive(buildToken)) {
      const mutations = Array.from(this.pendingMutations.values()).sort(
        (left, right) => left.sequence - right.sequence
      );
      if (mutations.length === 0) {
        return true;
      }

      for (const mutation of mutations) {
        const key = `${mutation.kind}:${mutation.path}`;
        const current = this.pendingMutations.get(key);
        if (current?.sequence === mutation.sequence) {
          this.pendingMutations.delete(key);
        }

        if (!this.isBuildActive(buildToken)) {
          return false;
        }

        if (mutation.kind === "remove-prefix") {
          this.removeByPathPrefixFrom(
            this.miniSearch,
            this.documents,
            mutation.path
          );
          continue;
        }

        const expectedSequence = this.latestMutationSequenceForPath(
          mutation.path
        );
        const file = vault.getAbstractFileByPath(mutation.path);
        if (!isMarkdownFile(file)) {
          this.removeFrom(this.miniSearch, this.documents, mutation.path);
          continue;
        }

        const item = await this.readFile(
          file,
          vault,
          metadataCache,
          buildToken
        );
        if (!this.isBuildActive(buildToken)) {
          return false;
        }
        if (
          this.latestMutationSequenceForPath(mutation.path) !==
          expectedSequence
        ) {
          continue;
        }
        if (!item) {
          this.removeFrom(this.miniSearch, this.documents, mutation.path);
          continue;
        }

        this.upsertInto(
          this.miniSearch,
          this.documents,
          item.indexed,
          item.stored
        );
      }
    }

    return false;
  }

  private async readFile(
    file: TFile,
    vault: Vault,
    metadataCache: MetadataCache,
    buildToken: number
  ): Promise<{ indexed: IndexedNote; stored: StoredNote } | null> {
    try {
      if (!this.isBuildActive(buildToken)) {
        return null;
      }
      const content = await vault.cachedRead(file);

      const cache = metadataCache.getFileCache(file);
      return extractSearchNote(file, content, cache);
    } catch (error) {
      if (this.isBuildActive(buildToken)) {
        console.warn(
          `[leaf-search] 파일 읽기 실패 건너뜀 (${file.path}):`,
          error
        );
      }
      return null;
    }
  }

  /** Reads a file batch with a fixed number of workers while preserving result order. */
  private async processFilesWithConcurrency(
    files: TFile[],
    vault: Vault,
    metadataCache: MetadataCache,
    concurrency: number,
    buildToken: number
  ): Promise<Array<{ indexed: IndexedNote; stored: StoredNote } | null>> {
    const results: Array<{ indexed: IndexedNote; stored: StoredNote } | null> = [];
    let currentIndex = 0;

    const worker = async (): Promise<void> => {
      while (currentIndex < files.length && this.isBuildActive(buildToken)) {
        const index = currentIndex++;
        const file = files[index];
        if (!file) continue;

        const item = await this.readFile(
          file,
          vault,
          metadataCache,
          buildToken
        );
        if (!this.isBuildActive(buildToken)) {
          return;
        }
        results[index] = item;
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, files.length) }, () => worker());
    await Promise.all(workers);
    return results;
  }
}
