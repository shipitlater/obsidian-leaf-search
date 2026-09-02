import { describe, it, expect, beforeEach, vi } from "vitest";
import { MarkdownIndexService } from "../src/search/MarkdownIndexService";
import { VaultIndexSynchronizer } from "../src/lifecycle/VaultIndexSynchronizer";
import type { IndexedNote, StoredNote } from "../src/search/searchTypes";
import type { TFile, Vault, MetadataCache } from "obsidian";

vi.mock("obsidian", async () => {
  const { createFrontmatterApiTestDouble } = await import("./helpers/obsidianTestDouble");
  return createFrontmatterApiTestDouble();
});

describe("MarkdownIndexService", () => {
  let service: MarkdownIndexService;

  beforeEach(() => {
    service = new MarkdownIndexService();
  });

  it("초기 상태는 idle이어야 한다", () => {
    expect(service.getState()).toBe("idle");
  });

  it("문서를 추가하고 검색할 수 있어야 한다", () => {
    const note: IndexedNote = {
      id: "note1.md",
      path: "note1.md",
      title: "note1",
      frontmatterTitle: "",
      aliases: "",
      headings: "Section One",
      content: "This is some sample content about apple pie.",
    };
    const stored: StoredNote = {
      path: "note1.md",
      title: "note1",
      frontmatterTitle: "",
      aliases: [],
      content: "This is some sample content about apple pie.",
      headings: ["Section One"],
    };

    service.addOrUpdate(note, stored);
    expect(service.getStoredNote("note1.md")).toEqual(stored);

    const results = service.search("apple");
    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe("note1.md");
  });

  it("가중치 순위를 검증한다 (title > frontmatterTitle > aliases > headings > path > content)", () => {
    // 1. Title match
    service.addOrUpdate(
      {
        id: "a.md",
        path: "a.md",
        title: "banana note",
        frontmatterTitle: "",
        aliases: "",
        headings: "",
        content: "something else",
      },
      { path: "a.md", title: "banana note", frontmatterTitle: "", aliases: [], content: "something else", headings: [] }
    );

    // 2. Frontmatter title match
    service.addOrUpdate(
      {
        id: "b.md",
        path: "b.md",
        title: "other title",
        frontmatterTitle: "banana note",
        aliases: "",
        headings: "",
        content: "something else",
      },
      { path: "b.md", title: "other title", frontmatterTitle: "banana note", aliases: [], content: "something else", headings: [] }
    );

    // 3. Alias match
    service.addOrUpdate(
      {
        id: "c.md",
        path: "c.md",
        title: "other title 2",
        frontmatterTitle: "",
        aliases: "banana note",
        headings: "",
        content: "something else",
      },
      { path: "c.md", title: "other title 2", frontmatterTitle: "", aliases: ["banana note"], content: "something else", headings: [] }
    );

    // 4. Heading match
    service.addOrUpdate(
      {
        id: "d.md",
        path: "d.md",
        title: "other title 3",
        frontmatterTitle: "",
        aliases: "",
        headings: "banana section",
        content: "something else",
      },
      { path: "d.md", title: "other title 3", frontmatterTitle: "", aliases: [], content: "something else", headings: ["banana section"] }
    );

    service.addOrUpdate(
      { id: "banana/e.md", path: "banana/e.md", title: "other title 4", frontmatterTitle: "", aliases: "", headings: "", content: "something else" },
      { path: "banana/e.md", title: "other title 4", frontmatterTitle: "", aliases: [], content: "something else", headings: [] }
    );

    service.addOrUpdate(
      { id: "f.md", path: "f.md", title: "other title 5", frontmatterTitle: "", aliases: "", headings: "", content: "this note contains banana in content" },
      { path: "f.md", title: "other title 5", frontmatterTitle: "", aliases: [], content: "this note contains banana in content", headings: [] }
    );

    const results = service.search("banana");
    expect(results.map((r) => r.id)).toEqual([
      "a.md",
      "b.md",
      "c.md",
      "d.md",
      "banana/e.md",
      "f.md",
    ]);
  });

  it("exact alias는 fuzzy 파일명보다 높은 점수를 받을 수 있다", () => {
    service.addOrUpdate(
      { id: "alias.md", path: "alias.md", title: "unrelated", frontmatterTitle: "", aliases: "projectalpha", headings: "", content: "" },
      { path: "alias.md", title: "unrelated", frontmatterTitle: "", aliases: ["projectalpha"], content: "", headings: [] }
    );
    service.addOrUpdate(
      { id: "filename.md", path: "filename.md", title: "projectalpa", frontmatterTitle: "", aliases: "", headings: "", content: "" },
      { path: "filename.md", title: "projectalpa", frontmatterTitle: "", aliases: [], content: "", headings: [] }
    );

    const results = service.search("projectalpha");

    expect(results.map((result) => result.id)).toEqual(["alias.md", "filename.md"]);
  });

  it("검색어 길이에 따른 fuzzy 정책을 검증한다 (3자 이상 시 fuzzy 동작, 1-2자 시 fuzzy 비동작)", () => {
    service.addOrUpdate(
      {
        id: "test.md",
        path: "test.md",
        title: "javascript",
        frontmatterTitle: "",
        aliases: "",
        headings: "",
        content: "programming",
      },
      { path: "test.md", title: "javascript", frontmatterTitle: "", aliases: [], content: "programming", headings: [] }
    );

    // A typo with at least three characters can use fuzzy matching.
    const fuzzyResults = service.search("javascrip");
    expect(fuzzyResults).toHaveLength(1);
    expect(fuzzyResults[0]?.id).toBe("test.md");

    // Two characters allow prefix matching but not fuzzy typo matching.
    const shortFuzzy = service.search("jx");
    expect(shortFuzzy).toHaveLength(0);
  });

  it("문서 수정 시 인덱스가 갱신되어야 한다", () => {
    service.addOrUpdate(
      { id: "edit.md", path: "edit.md", title: "edit", frontmatterTitle: "", aliases: "", headings: "", content: "version one" },
      { path: "edit.md", title: "edit", frontmatterTitle: "", aliases: [], content: "version one", headings: [] }
    );
    expect(service.search("version")).toHaveLength(1);
    expect(service.search("updated")).toHaveLength(0);

    service.addOrUpdate(
      { id: "edit.md", path: "edit.md", title: "edit", frontmatterTitle: "", aliases: "", headings: "", content: "updated two" },
      { path: "edit.md", title: "edit", frontmatterTitle: "", aliases: [], content: "updated two", headings: [] }
    );
    expect(service.search("version")).toHaveLength(0);
    expect(service.search("updated")).toHaveLength(1);
    expect(service.getStoredNote("edit.md")?.content).toBe("updated two");
  });

  it("문서 삭제 시 인덱스와 저장소에서 제거되어야 한다", () => {
    service.addOrUpdate(
      { id: "del.md", path: "del.md", title: "del", frontmatterTitle: "", aliases: "", headings: "", content: "delete me" },
      { path: "del.md", title: "del", frontmatterTitle: "", aliases: [], content: "delete me", headings: [] }
    );
    expect(service.search("delete")).toHaveLength(1);

    service.remove("del.md");
    expect(service.search("delete")).toHaveLength(0);
    expect(service.getStoredNote("del.md")).toBeUndefined();
  });

  it("폴더 경로 접두사 삭제 시 하위 문서들이 모두 제거되어야 한다", () => {
    service.addOrUpdate(
      { id: "FolderA/note1.md", path: "FolderA/note1.md", title: "note1", frontmatterTitle: "", aliases: "", headings: "", content: "content in folder" },
      { path: "FolderA/note1.md", title: "note1", frontmatterTitle: "", aliases: [], content: "content in folder", headings: [] }
    );
    service.addOrUpdate(
      { id: "FolderA/Sub/note2.md", path: "FolderA/Sub/note2.md", title: "note2", frontmatterTitle: "", aliases: "", headings: "", content: "nested content" },
      { path: "FolderA/Sub/note2.md", title: "note2", frontmatterTitle: "", aliases: [], content: "nested content", headings: [] }
    );
    service.addOrUpdate(
      { id: "FolderB/note3.md", path: "FolderB/note3.md", title: "note3", frontmatterTitle: "", aliases: "", headings: "", content: "other content" },
      { path: "FolderB/note3.md", title: "note3", frontmatterTitle: "", aliases: [], content: "other content", headings: [] }
    );

    expect(service.getStoredNote("FolderA/note1.md")).toBeDefined();
    expect(service.getStoredNote("FolderA/Sub/note2.md")).toBeDefined();

    service.removeByPathPrefix("FolderA");

    expect(service.getStoredNote("FolderA/note1.md")).toBeUndefined();
    expect(service.getStoredNote("FolderA/Sub/note2.md")).toBeUndefined();
    expect(service.getStoredNote("FolderB/note3.md")).toBeDefined();
  });

  it("buildInitialIndex 성공 시 상태가 ready가 되고 문서들이 인덱싱된다", async () => {
    const fakeFiles = [
      { path: "apple-note.md", basename: "apple-note" } as TFile,
      { path: "banana-note.md", basename: "banana-note" } as TFile,
    ];

    const fakeVault = {
      getMarkdownFiles: vi.fn().mockReturnValue(fakeFiles),
      cachedRead: vi.fn().mockImplementation(async (file: TFile) => `content for ${file.basename}`),
    } as unknown as Vault;

    const fakeMetadataCache = {
      getFileCache: vi.fn().mockImplementation((file: TFile) => ({
        headings: [{ heading: `Heading ${file.basename}` }],
      })),
    } as unknown as MetadataCache;

    await service.buildInitialIndex(fakeVault, fakeMetadataCache);

    expect(service.getState()).toBe("ready");
    expect(service.search("apple")).toHaveLength(1);
    expect(service.search("banana")).toHaveLength(1);
    expect(service.getStoredNote("apple-note.md")?.headings).toEqual(["Heading apple-note"]);
  });

  it("초기 파일 읽기가 300ms를 넘어도 빈 본문으로 확정하지 않는다", async () => {
    vi.useFakeTimers();

    try {
      const file = {
        path: "slow.md",
        basename: "slow",
        extension: "md",
      } as TFile;
      const fakeVault = {
        getMarkdownFiles: vi.fn().mockReturnValue([file]),
        cachedRead: vi.fn().mockImplementation(
          () =>
            new Promise<string>((resolve) => {
              setTimeout(() => resolve("slow but complete body"), 400);
            })
        ),
      } as unknown as Vault;
      const fakeMetadataCache = {
        getFileCache: vi.fn().mockReturnValue(null),
      } as unknown as MetadataCache;

      const build = service.buildInitialIndex(fakeVault, fakeMetadataCache);
      await vi.advanceTimersByTimeAsync(400);
      await build;

      expect(service.getStoredNote(file.path)?.content).toBe(
        "slow but complete body"
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("초기 파일 읽기 하나가 실패해도 나머지 문서를 인덱싱하고 ready가 된다", async () => {
    const failed = {
      path: "failed.md",
      basename: "failed",
      extension: "md",
    } as TFile;
    const healthy = {
      path: "healthy.md",
      basename: "healthy",
      extension: "md",
    } as TFile;
    const fakeVault = {
      getMarkdownFiles: vi.fn().mockReturnValue([failed, healthy]),
      cachedRead: vi.fn().mockImplementation((file: TFile) =>
        file.path === failed.path
          ? Promise.reject(new Error("read failed"))
          : Promise.resolve("healthy searchable body")
      ),
    } as unknown as Vault;
    const fakeMetadataCache = {
      getFileCache: vi.fn().mockReturnValue(null),
    } as unknown as MetadataCache;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      await service.buildInitialIndex(fakeVault, fakeMetadataCache);

      expect(service.getState()).toBe("ready");
      expect(service.getStoredNote(failed.path)).toBeUndefined();
      expect(service.getStoredNote(healthy.path)?.content).toBe(
        "healthy searchable body"
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("초기 인덱스 청크 전환이 지연된 매크로태스크 타이머에 의존하지 않아야 한다", async () => {
    const fakeFiles = Array.from(
      { length: 12 },
      (_, index) =>
        ({ path: `note-${index}.md`, basename: `note-${index}` }) as TFile
    );
    const fakeVault = {
      getMarkdownFiles: vi.fn().mockReturnValue(fakeFiles),
      cachedRead: vi.fn().mockResolvedValue("content"),
    } as unknown as Vault;
    const fakeMetadataCache = {
      getFileCache: vi.fn().mockReturnValue(null),
    } as unknown as MetadataCache;
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");

    try {
      await service.buildInitialIndex(fakeVault, fakeMetadataCache, 1, 1);

      const zeroDelayTimers = setTimeoutSpy.mock.calls.filter(([, delay]) => delay === 0);
      expect(zeroDelayTimers).toHaveLength(0);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("빈 쿼리나 공백 쿼리는 빈 결과를 반환해야 한다", () => {
    service.addOrUpdate(
      { id: "test.md", path: "test.md", title: "test", frontmatterTitle: "", aliases: "", headings: "", content: "test" },
      { path: "test.md", title: "test", frontmatterTitle: "", aliases: [], content: "test", headings: [] }
    );
    expect(service.search("")).toEqual([]);
    expect(service.search("   ")).toEqual([]);
  });

  it("초기 인덱싱 중 생성된 파일을 스왑 이후 최신 Vault 상태로 반영한다", async () => {
    vi.useFakeTimers();

    try {
      const blocker = { path: "blocker.md", basename: "blocker", extension: "md" } as TFile;
      const created = { path: "created.md", basename: "created", extension: "md" } as TFile;
      let resolveBlocker: (content: string) => void = () => {};
      const fakeVault = {
        getMarkdownFiles: vi.fn().mockReturnValue([blocker]),
        getAbstractFileByPath: vi.fn().mockImplementation((path: string) =>
          path === created.path ? created : blocker
        ),
        cachedRead: vi.fn().mockImplementation((file: TFile) => {
          if (file.path === blocker.path) {
            return new Promise<string>((resolve) => {
              resolveBlocker = resolve;
            });
          }
          return Promise.resolve("newly created content");
        }),
      } as unknown as Vault;
      const fakeMetadataCache = {
        getFileCache: vi.fn().mockReturnValue(null),
      } as unknown as MetadataCache;
      const synchronizer = new VaultIndexSynchronizer(
        fakeVault,
        fakeMetadataCache,
        service
      );

      const build = service.buildInitialIndex(fakeVault, fakeMetadataCache, 1, 1);
      synchronizer.scheduleReindex(created.path, 10_000);
      resolveBlocker("blocker content");
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      await build;

      expect(service.search("newly").map((result) => result.id)).toEqual([
        created.path,
      ]);
      synchronizer.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("초기 read 이후 수정된 파일은 수정된 본문만 유지한다", async () => {
    vi.useFakeTimers();

    try {
      const target = { path: "target.md", basename: "target", extension: "md" } as TFile;
      const blocker = { path: "blocker.md", basename: "blocker", extension: "md" } as TFile;
      let resolveBlocker: (content: string) => void = () => {};
      let targetContent = "old searchable content";
      const fakeVault = {
        getMarkdownFiles: vi.fn().mockReturnValue([target, blocker]),
        getAbstractFileByPath: vi.fn().mockImplementation((path: string) =>
          path === target.path ? target : blocker
        ),
        cachedRead: vi.fn().mockImplementation((file: TFile) => {
          if (file.path === blocker.path) {
            return new Promise<string>((resolve) => {
              resolveBlocker = resolve;
            });
          }
          return Promise.resolve(targetContent);
        }),
      } as unknown as Vault;
      const fakeMetadataCache = {
        getFileCache: vi.fn().mockReturnValue(null),
      } as unknown as MetadataCache;
      const synchronizer = new VaultIndexSynchronizer(
        fakeVault,
        fakeMetadataCache,
        service
      );

      const build = service.buildInitialIndex(fakeVault, fakeMetadataCache, 1, 1);
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      targetContent = "latest searchable content";
      synchronizer.scheduleReindex(target.path, 10_000);
      resolveBlocker("blocker content");
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      await build;

      expect(service.search("old")).toHaveLength(0);
      expect(service.search("latest").map((result) => result.id)).toEqual([
        target.path,
      ]);
      synchronizer.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("초기 reconciliation 도중 같은 경로가 다시 변경되면 마지막 본문을 반영한다", async () => {
    vi.useFakeTimers();

    try {
      const blocker = {
        path: "blocker.md",
        basename: "blocker",
        extension: "md",
      } as TFile;
      const target = {
        path: "target.md",
        basename: "target",
        extension: "md",
      } as TFile;
      let resolveBlocker: (content: string) => void = () => {};
      let resolveFirstReconciliation: (content: string) => void = () => {};
      let reconciliationReadStarted: () => void = () => {};
      const reconciliationStarted = new Promise<void>((resolve) => {
        reconciliationReadStarted = resolve;
      });
      let targetReadCount = 0;
      const fakeVault = {
        getMarkdownFiles: vi.fn().mockReturnValue([blocker]),
        getAbstractFileByPath: vi.fn().mockImplementation((path: string) =>
          path === target.path ? target : blocker
        ),
        cachedRead: vi.fn().mockImplementation((file: TFile) => {
          if (file.path === blocker.path) {
            return new Promise<string>((resolve) => {
              resolveBlocker = resolve;
            });
          }
          targetReadCount += 1;
          if (targetReadCount === 1) {
            reconciliationReadStarted();
            return new Promise<string>((resolve) => {
              resolveFirstReconciliation = resolve;
            });
          }
          return Promise.resolve("latest reconciliation content");
        }),
      } as unknown as Vault;
      const fakeMetadataCache = {
        getFileCache: vi.fn().mockReturnValue(null),
      } as unknown as MetadataCache;
      const synchronizer = new VaultIndexSynchronizer(
        fakeVault,
        fakeMetadataCache,
        service
      );

      const build = service.buildInitialIndex(fakeVault, fakeMetadataCache, 1, 1);
      synchronizer.scheduleReindex(target.path, 10_000);
      resolveBlocker("blocker content");
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      await reconciliationStarted;

      synchronizer.scheduleReindex(target.path, 10_000);
      resolveFirstReconciliation("stale reconciliation content");
      await build;

      expect(service.search("stale")).toHaveLength(0);
      expect(service.search("latest").map((result) => result.id)).toEqual([
        target.path,
      ]);
      expect(targetReadCount).toBe(2);
      synchronizer.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("초기 인덱싱 중 삭제 및 rename된 이전 경로를 스왑 이후 복원하지 않는다", async () => {
    vi.useFakeTimers();

    try {
      const deleted = { path: "deleted.md", basename: "deleted", extension: "md" } as TFile;
      const renamedOld = { path: "old.md", basename: "old", extension: "md" } as TFile;
      const blocker = { path: "blocker.md", basename: "blocker", extension: "md" } as TFile;
      const renamedNew = { path: "new.md", basename: "new", extension: "md" } as TFile;
      let resolveBlocker: (content: string) => void = () => {};
      const blockerRead = new Promise<string>((resolve) => {
        resolveBlocker = resolve;
      });
      const currentFiles = new Map<string, TFile>([
        [deleted.path, deleted],
        [renamedOld.path, renamedOld],
        [blocker.path, blocker],
      ]);
      const fakeVault = {
        getMarkdownFiles: vi.fn().mockReturnValue([deleted, renamedOld, blocker]),
        getAbstractFileByPath: vi.fn().mockImplementation((path: string) =>
          currentFiles.get(path) ?? null
        ),
        cachedRead: vi.fn().mockImplementation((file: TFile) => {
          if (file.path === blocker.path) {
            return blockerRead;
          }
          return Promise.resolve(`content ${file.path}`);
        }),
      } as unknown as Vault;
      const fakeMetadataCache = {
        getFileCache: vi.fn().mockReturnValue(null),
      } as unknown as MetadataCache;
      const synchronizer = new VaultIndexSynchronizer(
        fakeVault,
        fakeMetadataCache,
        service
      );

      const build = service.buildInitialIndex(fakeVault, fakeMetadataCache, 30, 3);
      await Promise.resolve();
      currentFiles.delete(deleted.path);
      synchronizer.onDelete(deleted.path);
      currentFiles.delete(renamedOld.path);
      currentFiles.set(renamedNew.path, renamedNew);
      synchronizer.onRename(renamedOld.path, renamedNew);
      synchronizer.dispose();
      resolveBlocker("blocker content");
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      await build;

      expect(service.getStoredNote(deleted.path)).toBeUndefined();
      expect(service.getStoredNote(renamedOld.path)).toBeUndefined();
      expect(service.search("new.md").map((result) => result.id)).toEqual([
        renamedNew.path,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clear로 초기 build를 취소하면 후속 파일 read와 상태 변경이 중단된다", async () => {
    const first = { path: "first.md", basename: "first", extension: "md" } as TFile;
    const second = { path: "second.md", basename: "second", extension: "md" } as TFile;
    let resolveFirst: (content: string) => void = () => {};
    const firstRead = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const fakeVault = {
      getMarkdownFiles: vi.fn().mockReturnValue([first, second]),
      cachedRead: vi.fn().mockImplementation((file: TFile) => {
        if (file.path === first.path) {
          return firstRead;
        }
        return Promise.resolve("second content");
      }),
    } as unknown as Vault;
    const fakeMetadataCache = {
      getFileCache: vi.fn().mockReturnValue(null),
    } as unknown as MetadataCache;

    const build = service.buildInitialIndex(fakeVault, fakeMetadataCache, 1, 1);
    service.clear();
    resolveFirst("first content");
    await build;

    expect(fakeVault.cachedRead).toHaveBeenCalledTimes(1);
    expect(service.getState()).toBe("idle");
    expect(service.getStoredNote(first.path)).toBeUndefined();
    expect(service.getStoredNote(second.path)).toBeUndefined();
  });

  it("dispose 이후 완료된 초기 read rejection은 경고를 남기지 않는다", async () => {
    const file = {
      path: "disposed-read.md",
      basename: "disposed-read",
      extension: "md",
    } as TFile;
    let rejectRead: (error: Error) => void = () => {};
    const fakeVault = {
      getMarkdownFiles: vi.fn().mockReturnValue([file]),
      cachedRead: vi.fn().mockImplementation(
        () =>
          new Promise<string>((_resolve, reject) => {
            rejectRead = reject;
          })
      ),
    } as unknown as Vault;
    const fakeMetadataCache = {
      getFileCache: vi.fn().mockReturnValue(null),
    } as unknown as MetadataCache;
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const build = service.buildInitialIndex(fakeVault, fakeMetadataCache, 1, 1);
    service.dispose();
    rejectRead(new Error("completed after dispose"));
    await build;

    expect(consoleWarn).not.toHaveBeenCalled();
    consoleWarn.mockRestore();
  });

  it("dispose 이후에는 새 초기 build를 시작하지 않는다", async () => {
    const file = {
      path: "after-dispose.md",
      basename: "after-dispose",
      extension: "md",
    } as TFile;
    const fakeVault = {
      getMarkdownFiles: vi.fn().mockReturnValue([file]),
      cachedRead: vi.fn().mockResolvedValue("must not read"),
    } as unknown as Vault;
    const fakeMetadataCache = {
      getFileCache: vi.fn().mockReturnValue(null),
    } as unknown as MetadataCache;

    service.dispose();
    await service.buildInitialIndex(fakeVault, fakeMetadataCache);

    expect(fakeVault.getMarkdownFiles).not.toHaveBeenCalled();
    expect(fakeVault.cachedRead).not.toHaveBeenCalled();
    expect(service.getState()).toBe("idle");
  });

  it("검색 결과에 match 정보를 포함해야 한다", () => {
    service.addOrUpdate(
      { id: "project/docs/note.md", path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: "", headings: "", content: "hello" },
      { path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: [], content: "hello", headings: [] }
    );
    const results = service.search("project");
    expect(results).toHaveLength(1);
    expect(results[0]?.terms).toContain("project");
    expect(results[0]?.match).toBeDefined();
    expect(results[0]?.match["project"]).toContain("path");
  });

  it("path가 아닌 content 매칭도 match를 정확히 구분해야 한다", () => {
    service.addOrUpdate(
      { id: "note.md", path: "note.md", title: "note", frontmatterTitle: "", aliases: "", headings: "", content: "uniqueContentXYZ" },
      { path: "note.md", title: "note", frontmatterTitle: "", aliases: [], content: "uniqueContentXYZ", headings: [] }
    );
    const results = service.search("uniqueContentXYZ");
    expect(results[0]?.match["uniquecontentxyz"]).toContain("content");
    expect(results[0]?.match["uniquecontentxyz"]).not.toContain("path");
  });
});
