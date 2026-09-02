import type { MetadataCache, Plugin, TAbstractFile, TFile, TFolder, Vault } from "obsidian";
import type { MarkdownIndexService } from "../search/MarkdownIndexService";
import { extractSearchNote } from "../search/noteExtraction";
import { folderPrefix, isMarkdownFile } from "../utils/fileUtils";

interface PendingReindex {
  timer: ReturnType<typeof setTimeout>;
  generation: number;
}

function isFolder(file: unknown): file is TFolder {
  return (
    typeof file === "object" &&
    file !== null &&
    "path" in file &&
    "children" in file &&
    Array.isArray((file as { children: unknown }).children)
  );
}

/** Mirrors vault and metadata events into the in-memory Markdown index. */
export class VaultIndexSynchronizer {
  private pendingReindexes = new Map<string, PendingReindex>();
  private pathGenerations = new Map<string, number>();
  private operationSequence = 0;
  private isDisposed = false;

  constructor(
    private vault: Vault,
    private metadataCache: MetadataCache,
    private markdownIndexService: MarkdownIndexService
  ) {}

  /** Registers all event sources that can change searchable note data. */
  registerEvents(plugin: Plugin): void {
    plugin.registerEvent(
      this.vault.on("create", (file: TAbstractFile) => {
        if (isMarkdownFile(file)) {
          this.scheduleReindex(file.path, 300);
        }
      })
    );

    plugin.registerEvent(
      this.vault.on("modify", (file: TAbstractFile) => {
        if (isMarkdownFile(file)) {
          this.scheduleReindex(file.path, 300);
        }
      })
    );

    plugin.registerEvent(
      this.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
        this.onRename(oldPath, file);
      })
    );

    plugin.registerEvent(
      this.vault.on("delete", (file: TAbstractFile) => {
        this.onDelete(file.path);
      })
    );

    plugin.registerEvent(
      this.metadataCache.on("changed", (file: TFile) => {
        if (isMarkdownFile(file)) {
          this.scheduleReindex(file.path, 300);
        }
      })
    );
  }

  /** Debounces a path and invalidates any older read for the same file. */
  scheduleReindex(path: string, delayMs = 300): void {
    if (this.isDisposed) {
      return;
    }

    const existing = this.pendingReindexes.get(path);
    if (existing) {
      clearTimeout(existing.timer);
    }

    const nextGen = ++this.operationSequence;
    this.pathGenerations.set(path, nextGen);
    this.markdownIndexService.markPathChanged(path);

    const timer = setTimeout(() => {
      const pending = this.pendingReindexes.get(path);
      if (this.isDisposed || pending?.generation !== nextGen) {
        return;
      }
      this.pendingReindexes.delete(path);
      void this.executeReindex(path, nextGen);
    }, delayMs);

    this.pendingReindexes.set(path, { timer, generation: nextGen });
  }

  /** Reads and indexes one path only while its generation remains current. */
  private async executeReindex(path: string, generation: number): Promise<void> {
    if (!this.isCurrent(path, generation)) {
      return;
    }

    try {
      const file = this.vault.getAbstractFileByPath(path);
      if (!isMarkdownFile(file)) {
        this.markdownIndexService.remove(path);
        return;
      }

      const content = await this.vault.cachedRead(file);
      if (!this.isCurrent(path, generation)) {
        return;
      }

      const currentFile = this.vault.getAbstractFileByPath(path);
      if (!isMarkdownFile(currentFile)) {
        this.markdownIndexService.remove(path);
        return;
      }

      const extracted = extractSearchNote(
        file,
        content,
        this.metadataCache.getFileCache(file)
      );
      this.markdownIndexService.addOrUpdate(extracted.indexed, extracted.stored);
    } catch (err) {
      if (this.isCurrent(path, generation)) {
        console.warn(`[leaf-search] 파일 재인덱싱 실패 (${path}):`, err);
      }
    } finally {
      this.finishGeneration(path, generation);
    }
  }

  private isCurrent(path: string, generation: number): boolean {
    return !this.isDisposed && this.pathGenerations.get(path) === generation;
  }

  private finishGeneration(path: string, generation: number): void {
    if (this.pathGenerations.get(path) === generation) {
      this.pathGenerations.delete(path);
    }
  }

  private invalidateGenerations(path: string): void {
    const prefix = folderPrefix(path);
    for (const p of Array.from(this.pathGenerations.keys())) {
      if (p === path || p.startsWith(prefix)) {
        this.pathGenerations.delete(p);
      }
    }
  }

  /** Cancels pending work for a path and all of its descendants. */
  private cancelPendingFor(path: string): void {
    const prefix = folderPrefix(path);
    for (const [p, pending] of this.pendingReindexes.entries()) {
      if (p === path || p.startsWith(prefix)) {
        clearTimeout(pending.timer);
        this.pendingReindexes.delete(p);
      }
    }
  }

  /** Removes the old path tree and schedules the renamed target tree. */
  onRename(oldPath: string, file: TAbstractFile): void {
    if (this.isDisposed) {
      return;
    }

    // Invalidate old reads before removing their index entries.
    this.cancelPendingFor(oldPath);
    this.invalidateGenerations(oldPath);
    this.markdownIndexService.markPathRemoved(oldPath);

    // A folder rename also removes every indexed descendant under the old prefix.
    this.markdownIndexService.removeByPathPrefix(oldPath);

    // A single Markdown file can be scheduled directly.
    if (isMarkdownFile(file)) {
      this.scheduleReindex(file.path, 300);
      return;
    }

    // Folder events require walking their Markdown descendants.
    if (isFolder(file)) {
      this.reindexFolderChildren(file);
    }
  }

  private reindexFolderChildren(folder: TFolder): void {
    for (const child of folder.children) {
      if (isMarkdownFile(child)) {
        this.scheduleReindex(child.path, 300);
      } else if (isFolder(child)) {
        this.reindexFolderChildren(child);
      }
    }
  }

  /** Cancels pending work and removes a deleted path tree from the index. */
  onDelete(path: string): void {
    if (this.isDisposed) {
      return;
    }

    this.cancelPendingFor(path);
    this.invalidateGenerations(path);
    this.markdownIndexService.markPathRemoved(path);
    this.markdownIndexService.removeByPathPrefix(path);
  }

  /** Stops all pending work and prevents later reads from reaching the index. */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }

    this.isDisposed = true;
    for (const pending of this.pendingReindexes.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingReindexes.clear();
    this.pathGenerations.clear();
  }
}
