import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { VaultIndexSynchronizer } from "../src/lifecycle/VaultIndexSynchronizer";
import { MarkdownIndexService } from "../src/search/MarkdownIndexService";
import type { TFile, TFolder, Vault, MetadataCache, Plugin } from "obsidian";

vi.mock("obsidian", async () => {
  const { createFrontmatterApiTestDouble } = await import("./helpers/obsidianTestDouble");
  return createFrontmatterApiTestDouble();
});

describe("VaultIndexSynchronizer", () => {
  let synchronizer: VaultIndexSynchronizer;
  let markdownIndexService: MarkdownIndexService;
  let fakeVault: Vault;
  let fakeMetadataCache: MetadataCache;
  let fakePlugin: Plugin;
  let registeredEvents: Array<{ name: string; handler: (...args: unknown[]) => void }>;

  beforeEach(() => {
    vi.useFakeTimers();
    registeredEvents = [];
    markdownIndexService = new MarkdownIndexService();

    fakeVault = {
      getAbstractFileByPath: vi.fn(),
      cachedRead: vi.fn(),
      on: vi.fn().mockImplementation((name, handler) => {
        registeredEvents.push({ name, handler });
        return { name, handler };
      }),
    } as unknown as Vault;

    fakeMetadataCache = {
      getFileCache: vi.fn(),
      on: vi.fn().mockImplementation((name, handler) => {
        registeredEvents.push({ name, handler });
        return { name, handler };
      }),
    } as unknown as MetadataCache;

    fakePlugin = {
      registerEvent: vi.fn(),
    } as unknown as Plugin;

    synchronizer = new VaultIndexSynchronizer(
      fakeVault,
      fakeMetadataCache,
      markdownIndexService
    );
  });

  afterEach(() => {
    synchronizer.dispose();
    vi.useRealTimers();
  });

  it("Vault 및 MetadataCache 이벤트를 정상적으로 등록한다", () => {
    synchronizer.registerEvents(fakePlugin);
    expect(fakePlugin.registerEvent).toHaveBeenCalledTimes(5);
  });

  it("metadata changed 후 frontmatter title과 aliases의 추가, 수정, 삭제를 반영한다", async () => {
    const file = { path: "metadata.md", basename: "metadata", extension: "md" } as TFile;
    let frontmatter: Record<string, unknown> | undefined = {
      title: "첫 제목",
      aliases: ["첫 별칭"],
    };
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);
    vi.mocked(fakeVault.cachedRead).mockResolvedValue("---\ntitle: value\n---\n본문");
    vi.mocked(fakeMetadataCache.getFileCache).mockImplementation(() => ({
      frontmatter,
      headings: [],
    }));
    synchronizer.registerEvents(fakePlugin);
    const metadataChanged = registeredEvents.find(({ name }) => name === "changed")?.handler;
    expect(metadataChanged).toBeDefined();

    metadataChanged?.(file);
    await vi.advanceTimersByTimeAsync(300);
    expect(markdownIndexService.getStoredNote(file.path)).toMatchObject({
      frontmatterTitle: "첫 제목",
      aliases: ["첫 별칭"],
    });
    expect(markdownIndexService.search("첫 별칭")).toHaveLength(1);

    frontmatter = { title: "수정 제목", alias: "수정 별칭" };
    metadataChanged?.(file);
    await vi.advanceTimersByTimeAsync(300);
    expect(markdownIndexService.getStoredNote(file.path)).toMatchObject({
      frontmatterTitle: "수정 제목",
      aliases: ["수정 별칭"],
    });
    expect(markdownIndexService.search("첫 별칭")).toHaveLength(0);
    expect(markdownIndexService.search("수정 별칭")).toHaveLength(1);

    frontmatter = undefined;
    metadataChanged?.(file);
    await vi.advanceTimersByTimeAsync(300);
    expect(markdownIndexService.getStoredNote(file.path)).toMatchObject({
      frontmatterTitle: "",
      aliases: [],
    });
    expect(markdownIndexService.search("수정 별칭")).toHaveLength(0);
  });

  it("초기 구축과 증분 재인덱싱이 같은 검색 저장 데이터를 만든다", async () => {
    const file = { path: "same.md", basename: "same", extension: "md" } as TFile;
    const rawContent = "---\ntitle: Frontmatter\n---\n동일 본문";
    const cache = {
      frontmatter: { title: "Frontmatter", aliases: ["Same Alias"] },
      headings: [],
    };
    const initialService = new MarkdownIndexService();
    const initialVault = {
      getMarkdownFiles: vi.fn(() => [file]),
      cachedRead: vi.fn(async () => rawContent),
    } as unknown as Vault;
    const initialMetadata = {
      getFileCache: vi.fn(() => cache),
    } as unknown as MetadataCache;
    await initialService.buildInitialIndex(initialVault, initialMetadata);

    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);
    vi.mocked(fakeVault.cachedRead).mockResolvedValue(rawContent);
    vi.mocked(fakeMetadataCache.getFileCache).mockReturnValue(cache);
    synchronizer.scheduleReindex(file.path, 0);
    await vi.advanceTimersByTimeAsync(0);

    expect(markdownIndexService.getStoredNote(file.path)).toEqual(
      initialService.getStoredNote(file.path)
    );
    expect(markdownIndexService.search("Same Alias")).toEqual(
      initialService.search("Same Alias")
    );
  });

  it("파일 수정 시 debounce(300ms) 후 인덱스가 갱신된다", async () => {
    const file = { path: "test.md", basename: "test", extension: "md" } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);
    vi.mocked(fakeVault.cachedRead).mockResolvedValue("updated content");
    vi.mocked(fakeMetadataCache.getFileCache).mockReturnValue({
      headings: [
        {
          heading: "Heading 1",
          level: 1,
          position: {
            start: { line: 0, col: 0, offset: 0 },
            end: { line: 0, col: 9, offset: 9 },
          },
        },
      ],
    });

    synchronizer.scheduleReindex("test.md", 300);

    // The debounce has not elapsed after 200 ms.
    vi.advanceTimersByTime(200);
    expect(markdownIndexService.getStoredNote("test.md")).toBeUndefined();

    // The final 100 ms starts the timer callback and asynchronous work.
    await vi.advanceTimersByTimeAsync(100);

    expect(fakeVault.cachedRead).toHaveBeenCalledWith(file);
    expect(markdownIndexService.getStoredNote("test.md")?.content).toBe("updated content");
    expect(markdownIndexService.getStoredNote("test.md")?.headings).toEqual(["Heading 1"]);
  });

  it("증분 파일 읽기가 500ms를 넘어도 빈 본문으로 갱신하지 않는다", async () => {
    const file = {
      path: "slow-update.md",
      basename: "slow-update",
      extension: "md",
    } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);
    vi.mocked(fakeVault.cachedRead).mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => resolve("slow updated body"), 600);
        })
    );
    vi.mocked(fakeMetadataCache.getFileCache).mockReturnValue(null);

    synchronizer.scheduleReindex(file.path, 0);
    await vi.advanceTimersByTimeAsync(600);

    expect(markdownIndexService.getStoredNote(file.path)?.content).toBe(
      "slow updated body"
    );
  });

  it("동일 경로에 대해 연속 변경 요청이 올 경우 단일 요청으로 병합된다", async () => {
    const file = { path: "test.md", basename: "test", extension: "md" } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);
    vi.mocked(fakeVault.cachedRead).mockResolvedValue("final content");

    synchronizer.scheduleReindex("test.md", 300);
    await vi.advanceTimersByTimeAsync(200);
    synchronizer.scheduleReindex("test.md", 300); // Reset the debounce timer.
    await vi.advanceTimersByTimeAsync(200);
    expect(fakeVault.cachedRead).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    expect(fakeVault.cachedRead).toHaveBeenCalledTimes(1);
  });

  it("generation mismatch 시 오래된 비동기 인덱싱 결과를 폐기한다", async () => {
    const file = { path: "race.md", basename: "race", extension: "md" } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);

    let resolveFirstRead: (val: string) => void = () => {};
    vi.mocked(fakeVault.cachedRead)
      .mockImplementationOnce(() => new Promise((res) => { resolveFirstRead = res; }))
      .mockResolvedValueOnce("second content");

    synchronizer.scheduleReindex("race.md", 300);
    await vi.advanceTimersByTimeAsync(300); // Start the first read.

    // Schedule another update before the first read completes.
    synchronizer.scheduleReindex("race.md", 300);
    await vi.advanceTimersByTimeAsync(300); // Start and finish the second read.

    expect(markdownIndexService.getStoredNote("race.md")?.content).toBe("second content");

    // Finish the stale first read afterward.
    resolveFirstRead("first slow content");
    await Promise.resolve();

    // The second read must remain authoritative.
    expect(markdownIndexService.getStoredNote("race.md")?.content).toBe("second content");
  });

  it("rename 이벤트 시 이전 경로를 제거하고 신규 경로를 인덱싱한다", async () => {
    const oldPath = "old/path.md";
    const newFile = { path: "new/path.md", basename: "path", extension: "md" } as TFile;

    // Index the old path before renaming it.
    markdownIndexService.addOrUpdate(
      { id: oldPath, path: oldPath, title: "old", frontmatterTitle: "", aliases: "", headings: "", content: "hello" },
      { path: oldPath, title: "old", frontmatterTitle: "", aliases: [], content: "hello", headings: [] }
    );
    expect(markdownIndexService.getStoredNote(oldPath)).toBeDefined();

    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(newFile);
    vi.mocked(fakeVault.cachedRead).mockResolvedValue("hello renamed");

    synchronizer.onRename(oldPath, newFile);
    expect(markdownIndexService.getStoredNote(oldPath)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(300);

    expect(markdownIndexService.getStoredNote("new/path.md")?.content).toBe("hello renamed");
  });

  it("delete 이벤트 시 인덱스와 보조 저장소에서 즉시 제거한다", () => {
    const filePath = "deleted.md";
    markdownIndexService.addOrUpdate(
      { id: filePath, path: filePath, title: "deleted", frontmatterTitle: "", aliases: "", headings: "", content: "hello" },
      { path: filePath, title: "deleted", frontmatterTitle: "", aliases: [], content: "hello", headings: [] }
    );
    expect(markdownIndexService.getStoredNote(filePath)).toBeDefined();

    synchronizer.onDelete(filePath);
    expect(markdownIndexService.getStoredNote(filePath)).toBeUndefined();
  });

  it("폴더 rename 이벤트 시 이전 폴더의 하위 경로를 제거하고 신규 폴더 하위 파일들을 재인덱싱한다", async () => {
    const oldChildPath = "OldFolder/child.md";
    markdownIndexService.addOrUpdate(
      { id: oldChildPath, path: oldChildPath, title: "child", frontmatterTitle: "", aliases: "", headings: "", content: "child content" },
      { path: oldChildPath, title: "child", frontmatterTitle: "", aliases: [], content: "child content", headings: [] }
    );

    const newChildFile = { path: "NewFolder/child.md", basename: "child", extension: "md" } as TFile;
    const newFolder = {
      path: "NewFolder",
      name: "NewFolder",
      children: [newChildFile],
    } as unknown as TFolder;

    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(newChildFile);
    vi.mocked(fakeVault.cachedRead).mockResolvedValue("child content in new folder");

    synchronizer.onRename("OldFolder", newFolder);

    expect(markdownIndexService.getStoredNote(oldChildPath)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(300);

    expect(markdownIndexService.getStoredNote("NewFolder/child.md")?.content).toBe("child content in new folder");
  });

  it("폴더 delete 이벤트 시 이전 폴더의 모든 하위 파일이 제거된다", () => {
    const child1 = "DeletedFolder/note1.md";
    const child2 = "DeletedFolder/sub/note2.md";

    markdownIndexService.addOrUpdate(
      { id: child1, path: child1, title: "note1", frontmatterTitle: "", aliases: "", headings: "", content: "1" },
      { path: child1, title: "note1", frontmatterTitle: "", aliases: [], content: "1", headings: [] }
    );
    markdownIndexService.addOrUpdate(
      { id: child2, path: child2, title: "note2", frontmatterTitle: "", aliases: "", headings: "", content: "2" },
      { path: child2, title: "note2", frontmatterTitle: "", aliases: [], content: "2", headings: [] }
    );

    synchronizer.onDelete("DeletedFolder");

    expect(markdownIndexService.getStoredNote(child1)).toBeUndefined();
    expect(markdownIndexService.getStoredNote(child2)).toBeUndefined();
  });

  it("cachedRead 비동기 I/O 도중 onDelete가 발생하면 읽기가 끝나도 인덱스에 재등록되지 않아야 한다", async () => {
    const file = { path: "race-del.md", basename: "race-del", extension: "md" } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);

    let resolveRead: (val: string) => void = () => {};
    vi.mocked(fakeVault.cachedRead).mockImplementation(() => new Promise((res) => { resolveRead = res; }));

    synchronizer.scheduleReindex("race-del.md", 300);
    await vi.advanceTimersByTimeAsync(300); // Enter executeReindex and pause in cachedRead.

    // Delete the file while its read is pending.
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(null);
    synchronizer.onDelete("race-del.md");

    // Complete the stale cachedRead afterward.
    resolveRead("stale content after delete");
    await Promise.resolve();

    expect(markdownIndexService.getStoredNote("race-del.md")).toBeUndefined();
  });

  it("cachedRead 비동기 I/O 도중 onRename이 발생하면 이전 파일이 인덱스에 재등록되지 않아야 한다", async () => {
    const oldPath = "race-old.md";
    const oldFile = { path: oldPath, basename: "race-old", extension: "md" } as TFile;
    const newFile = { path: "race-new.md", basename: "race-new", extension: "md" } as TFile;

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((p) => {
      if (p === oldPath) return oldFile;
      if (p === "race-new.md") return newFile;
      return null;
    });

    let resolveOldRead: (val: string) => void = () => {};
    vi.mocked(fakeVault.cachedRead).mockImplementation((f) => {
      if (f.path === oldPath) {
        return new Promise((res) => { resolveOldRead = res; });
      }
      return Promise.resolve("new content");
    });

    synchronizer.scheduleReindex(oldPath, 300);
    await vi.advanceTimersByTimeAsync(300); // Begin reading oldPath and pause in cachedRead.

    // Rename the file while its old-path read is pending.
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((p) => {
      if (p === "race-new.md") return newFile;
      return null;
    });
    synchronizer.onRename(oldPath, newFile);

    // Complete the stale old-path read afterward.
    resolveOldRead("stale old content");
    await Promise.resolve();

    expect(markdownIndexService.getStoredNote(oldPath)).toBeUndefined();
  });

  it("폴더 하위 파일 인덱싱 비동기 I/O 도중 상위 폴더 onDelete 발생 시 인덱스에 재등록되지 않아야 한다", async () => {
    const childPath = "ParentFolder/child.md";
    const childFile = { path: childPath, basename: "child", extension: "md" } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(childFile);

    let resolveRead: (val: string) => void = () => {};
    vi.mocked(fakeVault.cachedRead).mockImplementation(() => new Promise((res) => { resolveRead = res; }));

    synchronizer.scheduleReindex(childPath, 300);
    await vi.advanceTimersByTimeAsync(300);

    // Delete the parent folder while child reads are pending.
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(null);
    synchronizer.onDelete("ParentFolder");

    // Complete the stale I/O afterward.
    resolveRead("child content");
    await Promise.resolve();

    expect(markdownIndexService.getStoredNote(childPath)).toBeUndefined();
  });

  it("삭제 후 같은 경로를 재사용해도 이전 read 결과가 새 파일을 덮어쓰지 않는다", async () => {
    const path = "reused.md";
    const oldFile = { path, basename: "reused", extension: "md" } as TFile;
    const newFile = { path, basename: "reused", extension: "md" } as TFile;
    let currentFile: TFile | null = oldFile;
    let resolveOldRead: (content: string) => void = () => {};

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation(() => currentFile);
    vi.mocked(fakeVault.cachedRead)
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveOldRead = resolve;
          })
      )
      .mockResolvedValueOnce("new content wins");

    synchronizer.scheduleReindex(path, 0);
    await vi.advanceTimersByTimeAsync(0);
    currentFile = null;
    synchronizer.onDelete(path);
    currentFile = newFile;
    synchronizer.scheduleReindex(path, 0);
    await vi.advanceTimersByTimeAsync(0);

    expect(markdownIndexService.getStoredNote(path)?.content).toBe(
      "new content wins"
    );

    resolveOldRead("stale old content");
    await Promise.resolve();

    expect(markdownIndexService.getStoredNote(path)?.content).toBe(
      "new content wins"
    );
  });

  it("dispose 이후 새 reindex를 예약하거나 진행 중 read 결과를 반영하지 않는다", async () => {
    const file = { path: "disposed.md", basename: "disposed", extension: "md" } as TFile;
    let resolveRead: (content: string) => void = () => {};
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);
    vi.mocked(fakeVault.cachedRead).mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveRead = resolve;
        })
    );

    synchronizer.scheduleReindex(file.path, 0);
    await vi.advanceTimersByTimeAsync(0);
    synchronizer.dispose();
    synchronizer.scheduleReindex(file.path, 0);
    resolveRead("late content");
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(markdownIndexService.getStoredNote(file.path)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("완료, 실패, 삭제, rename 및 dispose 후 작업 Map을 정리한다", async () => {
    const internals = synchronizer as unknown as {
      pendingReindexes: Map<string, unknown>;
      pathGenerations: Map<string, number>;
    };
    const success = {
      path: "success.md",
      basename: "success",
      extension: "md",
    } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(success);
    vi.mocked(fakeVault.cachedRead).mockResolvedValueOnce("success content");
    synchronizer.scheduleReindex(success.path, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(internals.pendingReindexes.size).toBe(0);
    expect(internals.pathGenerations.size).toBe(0);

    const failed = {
      path: "failed.md",
      basename: "failed",
      extension: "md",
    } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(failed);
    vi.mocked(fakeVault.cachedRead).mockRejectedValueOnce(new Error("read failed"));
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    synchronizer.scheduleReindex(failed.path, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(internals.pendingReindexes.size).toBe(0);
    expect(internals.pathGenerations.size).toBe(0);
    consoleWarn.mockRestore();

    synchronizer.scheduleReindex("deleted.md", 1_000);
    synchronizer.onDelete("deleted.md");
    expect(internals.pendingReindexes.size).toBe(0);
    expect(internals.pathGenerations.size).toBe(0);

    synchronizer.scheduleReindex("old.md", 1_000);
    synchronizer.onRename("old.md", {
      path: "new.txt",
      extension: "txt",
    } as TFile);
    expect(internals.pendingReindexes.size).toBe(0);
    expect(internals.pathGenerations.size).toBe(0);

    synchronizer.scheduleReindex("disposed.md", 1_000);
    synchronizer.dispose();
    expect(internals.pendingReindexes.size).toBe(0);
    expect(internals.pathGenerations.size).toBe(0);
  });

  it("Vault 조회의 동기 예외를 처리하고 generation을 정리한다", async () => {
    const error = new Error("vault lookup failed");
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation(() => {
      throw error;
    });
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});

    synchronizer.scheduleReindex("lookup-error.md", 0);
    await vi.advanceTimersByTimeAsync(0);

    expect(consoleWarn).toHaveBeenCalledWith(
      "[leaf-search] 파일 재인덱싱 실패 (lookup-error.md):",
      error
    );
    expect(
      (
        synchronizer as unknown as {
          pendingReindexes: Map<string, unknown>;
          pathGenerations: Map<string, number>;
        }
      ).pendingReindexes.size
    ).toBe(0);
    expect(
      (
        synchronizer as unknown as {
          pendingReindexes: Map<string, unknown>;
          pathGenerations: Map<string, number>;
        }
      ).pathGenerations.size
    ).toBe(0);
    consoleWarn.mockRestore();
  });
});
