import type MiniSearch from "minisearch";
import type { MetadataCache, TFile, Vault } from "obsidian";
import { folderPrefix, isMarkdownFile } from "../utils/fileUtils";
import type { IndexedNote, StoredNote } from "./searchTypes";

export interface PendingIndexMutation {
  kind: "reindex" | "remove-prefix";
  path: string;
  sequence: number;
}

export interface ReconcileContext {
  vault: Vault;
  metadataCache: MetadataCache;
  isBuildActive: () => boolean;
  readFile: (file: TFile) => Promise<{ indexed: IndexedNote; stored: StoredNote } | null>;
  miniSearch: MiniSearch<IndexedNote>;
  documents: Map<string, StoredNote>;
  upsertInto: (
    miniSearch: MiniSearch<IndexedNote>,
    documents: Map<string, StoredNote>,
    note: IndexedNote,
    stored: StoredNote
  ) => void;
  removeFrom: (
    miniSearch: MiniSearch<IndexedNote>,
    documents: Map<string, StoredNote>,
    path: string
  ) => void;
  removeByPathPrefixFrom: (
    miniSearch: MiniSearch<IndexedNote>,
    documents: Map<string, StoredNote>,
    targetPath: string
  ) => void;
}

/** Tracks and reconciles mutations that occur while an initial index build is in progress. */
export class IndexMutationJournal {
  private mutationSequence = 0;
  private pendingMutations = new Map<string, PendingIndexMutation>();
  private changedPathSequences = new Map<string, number>();
  private removedPrefixSequences = new Map<string, number>();

  clear(): void {
    this.pendingMutations.clear();
    this.changedPathSequences.clear();
    this.removedPrefixSequences.clear();
  }

  markPathChanged(path: string): void {
    const sequence = ++this.mutationSequence;
    this.changedPathSequences.set(path, sequence);
    this.pendingMutations.set(`reindex:${path}`, {
      kind: "reindex",
      path,
      sequence,
    });
  }

  markPathRemoved(path: string): void {
    const sequence = ++this.mutationSequence;
    this.removedPrefixSequences.set(path, sequence);
    this.pendingMutations.set(`remove-prefix:${path}`, {
      kind: "remove-prefix",
      path,
      sequence,
    });
  }

  latestMutationSequenceForPath(path: string): number {
    let latest = this.changedPathSequences.get(path) ?? 0;
    for (const [prefix, sequence] of this.removedPrefixSequences) {
      const normalizedPrefix = folderPrefix(prefix);
      if (path === prefix || path.startsWith(normalizedPrefix)) {
        latest = Math.max(latest, sequence);
      }
    }
    return latest;
  }

  /**
   * Replays recorded changes against the target index and documents.
   * Continues until all mutations are exhausted or the active build is cancelled.
   */
  async reconcile(ctx: ReconcileContext): Promise<boolean> {
    while (ctx.isBuildActive()) {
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

        if (!ctx.isBuildActive()) {
          return false;
        }

        if (mutation.kind === "remove-prefix") {
          ctx.removeByPathPrefixFrom(ctx.miniSearch, ctx.documents, mutation.path);
          continue;
        }

        const expectedSequence = this.latestMutationSequenceForPath(mutation.path);
        const file = ctx.vault.getAbstractFileByPath(mutation.path);
        if (!isMarkdownFile(file)) {
          ctx.removeFrom(ctx.miniSearch, ctx.documents, mutation.path);
          continue;
        }

        const item = await ctx.readFile(file);
        if (!ctx.isBuildActive()) {
          return false;
        }
        if (this.latestMutationSequenceForPath(mutation.path) !== expectedSequence) {
          continue;
        }
        if (!item) {
          ctx.removeFrom(ctx.miniSearch, ctx.documents, mutation.path);
          continue;
        }

        ctx.upsertInto(ctx.miniSearch, ctx.documents, item.indexed, item.stored);
      }
    }

    return false;
  }
}
