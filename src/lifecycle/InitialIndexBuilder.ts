import type { MetadataCache, TFile, Vault } from "obsidian";
import { extractSearchNote } from "../search/noteExtraction";
import type { IndexedNote, StoredNote } from "../search/searchTypes";

export interface ParsedNoteItem {
  indexed: IndexedNote;
  stored: StoredNote;
}

/** Handles concurrent file reading and note parsing during initial index construction. */
export class InitialIndexBuilder {
  /** Reads a single Markdown file and extracts indexable note structures safely. */
  async readFile(
    file: TFile,
    vault: Vault,
    metadataCache: MetadataCache,
    isBuildActive: () => boolean
  ): Promise<ParsedNoteItem | null> {
    try {
      if (!isBuildActive()) {
        return null;
      }
      const content = await vault.cachedRead(file);

      const cache = metadataCache.getFileCache(file);
      return extractSearchNote(file, content, cache);
    } catch (error) {
      if (isBuildActive()) {
        console.warn(
          `[leaf-search] 파일 읽기 실패 건너뜀 (${file.path}):`,
          error
        );
      }
      return null;
    }
  }

  /** Reads a batch of Markdown files with bounded concurrency while preserving order. */
  async processFilesWithConcurrency(
    files: TFile[],
    vault: Vault,
    metadataCache: MetadataCache,
    concurrency: number,
    isBuildActive: () => boolean
  ): Promise<Array<ParsedNoteItem | null>> {
    const results: Array<ParsedNoteItem | null> = [];
    let currentIndex = 0;

    const worker = async (): Promise<void> => {
      while (currentIndex < files.length && isBuildActive()) {
        const index = currentIndex++;
        const file = files[index];
        if (!file) continue;

        const item = await this.readFile(
          file,
          vault,
          metadataCache,
          isBuildActive
        );
        if (!isBuildActive()) {
          return;
        }
        results[index] = item;
      }
    };

    const workers = Array.from(
      { length: Math.min(concurrency, files.length) },
      () => worker()
    );
    await Promise.all(workers);
    return results;
  }
}
