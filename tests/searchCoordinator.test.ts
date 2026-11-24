import { describe, it, expect, beforeEach, vi } from "vitest";
import { SearchCoordinator } from "../src/search/SearchCoordinator";
import { MarkdownIndexService } from "../src/search/MarkdownIndexService";
import { OpenTabService } from "../src/search/OpenTabService";
import { ExcerptService } from "../src/search/ExcerptService";
import { FolderSearchService } from "../src/search/FolderSearchService";
import { extractSearchNote } from "../src/search/noteExtraction";
import type {
  CachedMetadata,
  TFile,
  TFolder,
  Workspace,
  Vault,
  WorkspaceLeaf,
} from "obsidian";
import type { NoteResult, OpenTabResult, SearchResult } from "../src/search/searchTypes";

vi.mock("obsidian", async () => {
  const { createFrontmatterApiTestDouble } = await import("./helpers/obsidianTestDouble");
  return createFrontmatterApiTestDouble();
});

function createMockLeaf(path: string, basename?: string): WorkspaceLeaf {
  return {
    view: {
      getViewType: () => "markdown",
      file: { path, basename: basename ?? path.replace(/\.md$/, ""), extension: "md" } as TFile,
    },
  } as unknown as WorkspaceLeaf;
}

function expectFileResult(item: SearchResult | undefined): NoteResult | OpenTabResult {
  if (!item || item.kind === "folder") {
    throw new Error("폴더 결과가 아닌 파일 결과를 기대했다");
  }
  return item;
}

describe("SearchCoordinator", () => {
  let coordinator: SearchCoordinator;
  let markdownIndexService: MarkdownIndexService;
  let openTabService: OpenTabService;
  let excerptService: ExcerptService;
  let folderSearchService: FolderSearchService;
  let fakeWorkspace: Workspace;
  let fakeVault: Vault;

  beforeEach(() => {
    markdownIndexService = new MarkdownIndexService();
    openTabService = new OpenTabService();
    excerptService = new ExcerptService();
    folderSearchService = new FolderSearchService();

    coordinator = new SearchCoordinator(
      markdownIndexService,
      openTabService,
      excerptService,
      folderSearchService
    );

    fakeWorkspace = {
      iterateAllLeaves: vi.fn(),
      getActiveViewOfType: vi.fn(),
    } as unknown as Workspace;

    fakeVault = {
      getAbstractFileByPath: vi.fn(),
    } as unknown as Vault;
  });

  it("빈 쿼리 입력 시 빈 결과를 반환한다", () => {
    const response = coordinator.searchUnified("", fakeWorkspace, fakeVault);
    expect(response.sections).toEqual([]);
    expect(response.totalHits).toBe(0);
    expect(response.indexState).toBe("idle");
  });

  it("열린 탭과 일반 문서를 단일 통합 목록으로 반환하며 열린 탭 문서는 뱃지/가중치와 함께 노출된다", () => {
    // Register one closed note and one note represented by an open leaf.
    markdownIndexService.addOrUpdate(
      { id: "opened.md", path: "opened.md", title: "opened note", frontmatterTitle: "", aliases: "", headings: "", content: "shared keyword" },
      { path: "opened.md", title: "opened note", frontmatterTitle: "", aliases: [], content: "shared keyword", headings: [] }
    );
    markdownIndexService.addOrUpdate(
      { id: "closed.md", path: "closed.md", title: "closed note", frontmatterTitle: "", aliases: "", headings: "", content: "shared keyword" },
      { path: "closed.md", title: "closed note", frontmatterTitle: "", aliases: [], content: "shared keyword", headings: [] }
    );

    // Mark opened.md as the open leaf.
    const mockLeaf = createMockLeaf("opened.md", "opened note");

    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      cb(mockLeaf);
    });

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      if (path === "opened.md") return { path: "opened.md", basename: "opened note", extension: "md" } as TFile;
      if (path === "closed.md") return { path: "closed.md", basename: "closed note", extension: "md" } as TFile;
      return null;
    });

    const response = coordinator.searchUnified("shared", fakeWorkspace, fakeVault);

    expect(response.sections).toHaveLength(1);
    const mainSection = response.sections[0]!;
    expect(mainSection.items).toHaveLength(2);

    // The open-tab bonus places opened.md first.
    expect(expectFileResult(mainSection.items[0]).path).toBe("opened.md");
    expect(mainSection.items[0]?.kind).toBe("open-tab");

    expect(expectFileResult(mainSection.items[1]).path).toBe("closed.md");
    expect(mainSection.items[1]?.kind).toBe("note");

    expect(response.totalHits).toBe(2);
  });

  it("동일 파일이 여러 탭에 열려 있을 때 가장 최근에 활성화된 탭을 대표로 1개만 매핑한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "multi.md", path: "multi.md", title: "multi tab note", frontmatterTitle: "", aliases: "", headings: "", content: "multitab search" },
      { path: "multi.md", title: "multi tab note", frontmatterTitle: "", aliases: [], content: "multitab search", headings: [] }
    );

    const leaf1 = createMockLeaf("multi.md", "multi tab note");
    const leaf2 = createMockLeaf("multi.md", "multi tab note");

    openTabService.trackActiveLeaf(leaf1, 1000);
    openTabService.trackActiveLeaf(leaf2, 3000); // leaf2 is more recent.

    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      cb(leaf1);
      cb(leaf2);
    });

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      if (path === "multi.md") return { path: "multi.md", basename: "multi tab note", extension: "md" } as TFile;
      return null;
    });

    const response = coordinator.searchUnified("multitab", fakeWorkspace, fakeVault);
    const section = response.sections[0];
    expect(section).toBeDefined();
    expect(section?.items).toHaveLength(1);



    const item = section?.items[0];
    expect(item).toBeDefined();
    expect(item?.kind).toBe("open-tab");
    if (item && item.kind === "open-tab") {
      expect(item.leaf).toBe(leaf2);
      expect(item.lastActivatedAt).toBe(3000);
    }

  });

  it("통합 검색 결과는 최대 50개 상한을 적용한다", () => {
    // Add enough documents to exceed the visible result limit.
    for (let i = 0; i < 60; i++) {
      const path = `note-${i}.md`;
      markdownIndexService.addOrUpdate(
        { id: path, path, title: `note ${i}`, frontmatterTitle: "", aliases: "", headings: "", content: "common keyword test" },
        { path, title: `note ${i}`, frontmatterTitle: "", aliases: [], content: "common keyword test", headings: [] }
      );
    }

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      return { path, basename: path.replace(".md", ""), extension: "md" } as TFile;
    });

    const response = coordinator.searchUnified("common", fakeWorkspace, fakeVault);
    expect(response.sections).toHaveLength(1);
    expect(response.sections[0]?.items.length).toBe(50);
    expect(response.sections[0]?.total).toBe(60);
  });


  it("searchTabs는 빈 쿼리 시 모든 열린 탭을 MRU(최근 활성화) 순으로 반환해야 한다", () => {
    const leaf1 = createMockLeaf("tab1.md");
    const leaf2 = createMockLeaf("tab2.md");

    openTabService.trackActiveLeaf(leaf1, 1000);
    openTabService.trackActiveLeaf(leaf2, 5000); // leaf2 is more recent.

    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      cb(leaf1);
      cb(leaf2);
    });

    const section = coordinator.searchTabs("", fakeWorkspace);
    expect(section.id).toBe("open-tabs");
    expect(section.items).toHaveLength(2);
    expect(section.items[0]?.path).toBe("tab2.md");
    expect(section.items[1]?.path).toBe("tab1.md");
  });

  it("searchTabs는 쿼리 입력 시 제목 및 경로를 매칭하여 fuzzy/MRU 정렬 결과를 반환해야 한다", () => {
    const leaf1 = createMockLeaf("docs/readme.md", "readme");
    const leaf2 = createMockLeaf("src/settings.md", "settings");

    openTabService.trackActiveLeaf(leaf1, 2000);
    openTabService.trackActiveLeaf(leaf2, 1000);

    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      cb(leaf1);
      cb(leaf2);
    });

    const section = coordinator.searchTabs("read", fakeWorkspace);
    expect(section.items).toHaveLength(1);
    expect(section.items[0]?.title).toBe("readme");
    expect(section.items[0]?.titleMatchRanges).toBeDefined();
  });

  it("searchTabs는 슬라이스 이전 총 개수를 total로 반환해야 한다", () => {
    const leaves: WorkspaceLeaf[] = [];
    for (let i = 0; i < 60; i += 1) {
      const leaf = createMockLeaf(`tab-${i}.md`);
      openTabService.trackActiveLeaf(leaf, i + 1);
      leaves.push(leaf);
    }

    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      leaves.forEach((leaf) => {
        cb(leaf);
      });
    });

    const section = coordinator.searchTabs("", fakeWorkspace);
    expect(section.items).toHaveLength(50);
    expect(section.total).toBe(60);
  });

  it("탭 검색 path 매칭 시 부모 경로에 pathMatchRanges가 생성되어야 한다", () => {
    const leaf1 = { view: { getViewType: () => "markdown", file: { path: "project/docs/note.md", basename: "note", extension: "md" } as TFile } } as unknown as WorkspaceLeaf;
    const leaf2 = { view: { getViewType: () => "markdown", file: { path: "other/note2.md", basename: "note2", extension: "md" } as TFile } } as unknown as WorkspaceLeaf;
    // leaf2 does not match, so only one result remains.
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => { cb(leaf1); cb(leaf2); });
    const section = coordinator.searchTabs("project", fakeWorkspace);
    expect(section.items).toHaveLength(1);
    expect(section.items[0]?.path).toBe("project/docs/note.md");
    expect(section.items[0]?.pathMatchRanges).toEqual([{ from: 0, to: 7 }]); // "project" in "project/docs"
  });

  it("탭 검색 제목만 매칭됐을 때는 pathMatchRanges가 없어야 한다", () => {
    const leaf = { view: { getViewType: () => "markdown", file: { path: "other/note.md", basename: "project", extension: "md" } as TFile } } as unknown as WorkspaceLeaf;
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => cb(leaf));
    const section = coordinator.searchTabs("project", fakeWorkspace);
    expect(section.items).toHaveLength(1);
    expect(section.items[0]?.pathMatchRanges).toBeUndefined();
  });

  it("탭 검색 루트 파일은 parentPath가 비어 pathMatchRanges가 없어야 한다", () => {
    const leaf = { view: { getViewType: () => "markdown", file: { path: "note.md", basename: "note", extension: "md" } as TFile } } as unknown as WorkspaceLeaf;
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => cb(leaf));
    const section = coordinator.searchTabs("note", fakeWorkspace);
    // The title matches, but an empty parent path cannot be highlighted.
    expect(section.items).toHaveLength(1);
    expect(section.items[0]?.pathMatchRanges).toBeUndefined();
  });

  it("탭 검색은 본문과 프론트매터 alias로도 매칭하고 excerpt를 반환해야 한다", () => {
    const file = { path: "docs/plan.md", basename: "plan", extension: "md" } as TFile;
    const rawContent = [
      "---",
      "aliases:",
      "  - Roadmap",
      "---",
      "",
      "쿼리 최적화에 대한 상세 본문이다.",
    ].join("\n");
    const extracted = extractSearchNote(file, rawContent, {
      frontmatter: { aliases: ["Roadmap"] },
    } as CachedMetadata);
    markdownIndexService.addOrUpdate(extracted.indexed, extracted.stored);

    const leaf = createMockLeaf("docs/plan.md", "plan");
    const other = createMockLeaf("docs/other.md", "other");
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      cb(leaf);
      cb(other);
    });

    const body = coordinator.searchTabs("최적화", fakeWorkspace);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.path).toBe("docs/plan.md");
    expect(body.items[0]?.excerpt).toContain("최적화");
    expect(body.items[0]?.excerptMatchRanges).toBeDefined();

    const alias = coordinator.searchTabs("roadmap", fakeWorkspace);
    expect(alias.items).toHaveLength(1);
    expect(alias.items[0]?.frontmatterMatch?.kind).toBe("alias");
  });

  it("searchFolders는 슬라이스 이전 총 개수를 total로 반환해야 한다", () => {
    // Exceed the 50-result limit to distinguish the visible slice from total.
    const folders: TFolder[] = [];
    for (let i = 0; i < 60; i += 1) {
      folders.push({
        name: `proj-folder-${i}`,
        path: `proj-folder-${i}`,
        parent: null,
        isRoot: () => false,
      } as unknown as TFolder);
    }

    const section = coordinator.searchFolders("proj", folders);
    expect(section.items).toHaveLength(50);
    expect(section.total).toBe(60);
  });

  it("빈 쿼리 시 getLastOpenFiles 순서대로 유효한 마크다운 파일을 최대 5개까지 최근 파일 섹션으로 반환해야 한다", () => {
    const mruPaths = ["n1.md", "deleted.md", "image.png", "n2.md", "n3.md", "n4.md", "n5.md", "n6.md"];
    (fakeWorkspace as unknown as { getLastOpenFiles: () => string[] }).getLastOpenFiles =
      vi.fn(() => mruPaths);

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      if (path === "deleted.md") return null;
      if (path === "image.png") {
        return { path: "image.png", basename: "image", extension: "png" } as unknown as TFile;
      }
      return { path, basename: path.replace(".md", ""), extension: "md" } as TFile;
    });

    const response = coordinator.searchUnified("", fakeWorkspace, fakeVault);

    expect(response.sections).toHaveLength(1);
    const section = response.sections[0]!;
    expect(section.id).toBe("notes");
    expect(section.isRecent).toBe(true);
    expect(section.items).toHaveLength(5);
    expect(section.items.map((item) => expectFileResult(item).path)).toEqual([
      "n1.md",
      "n2.md",
      "n3.md",
      "n4.md",
      "n5.md",
    ]);

    for (const item of section.items) {
      expect(item.kind).toBe("note");
      if (item.kind === "note") {
        expect(item.score).toBe(0);
        expect(item.excerpt).toBeUndefined();
        expect(item.titleMatchRanges).toBeUndefined();
        expect(item.excerptMatchRanges).toBeUndefined();
      }
    }
  });

  it("빈 쿼리 최근 파일 목록은 현재 활성 파일을 맨 앞으로 정렬해야 한다", () => {
    const mruPaths = ["n1.md", "n2.md", "n3.md", "n4.md", "n5.md"];
    (fakeWorkspace as unknown as { getLastOpenFiles: () => string[] }).getLastOpenFiles =
      vi.fn(() => mruPaths);
    (fakeWorkspace as unknown as { getActiveFile: () => TFile | null }).getActiveFile =
      vi.fn(() => ({ path: "n3.md", basename: "n3", extension: "md" }) as TFile);

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      return { path, basename: path.replace(".md", ""), extension: "md" } as TFile;
    });

    const response = coordinator.searchUnified("", fakeWorkspace, fakeVault);

    expect(response.sections).toHaveLength(1);
    expect(response.sections[0]!.items.map((item) => expectFileResult(item).path)).toEqual([
      "n3.md",
      "n1.md",
      "n2.md",
      "n4.md",
      "n5.md",
    ]);
  });

  it("getLastOpenFiles API가 없으면 빈 쿼리 시 기존처럼 빈 응답을 반환해야 한다", () => {
    const response = coordinator.searchUnified("", fakeWorkspace, fakeVault);
    expect(response.sections).toEqual([]);
    expect(response.totalHits).toBe(0);
  });

  it("빈 쿼리 최근 파일이 열린 탭과 매칭되면 open-tab 항목으로 반환해야 한다", () => {
    const leaf1 = createMockLeaf("n1.md");
    const leaf2 = createMockLeaf("n2.md");

    openTabService.trackActiveLeaf(leaf1, 1000);
    openTabService.trackActiveLeaf(leaf2, 5000);

    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      cb(leaf1);
      cb(leaf2);
    });

    (fakeWorkspace as unknown as { getLastOpenFiles: () => string[] }).getLastOpenFiles =
      vi.fn(() => ["n1.md", "n2.md", "n3.md"]);

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      return { path, basename: path.replace(".md", ""), extension: "md" } as TFile;
    });

    const response = coordinator.searchUnified("", fakeWorkspace, fakeVault);

    expect(response.sections).toHaveLength(1);
    const items = response.sections[0]!.items;
    expect(items.map((item) => [item.kind, expectFileResult(item).path])).toEqual([
      ["open-tab", "n1.md"],
      ["open-tab", "n2.md"],
      ["note", "n3.md"],
    ]);

    for (const item of items) {
      if (item.kind === "open-tab") {
        expect(item.score).toBe(0);
        expect(item.excerpt).toBeUndefined();
      }
    }
  });

  it("searchFolders는 폴더 검색 결과를 반환한다", () => {

    const folders = [
      { name: "Projects", path: "Projects", parent: null, isRoot: () => false } as unknown as TFolder,
      { name: "Archive", path: "Archive", parent: null, isRoot: () => false } as unknown as TFolder,
    ];

    const section = coordinator.searchFolders("proj", folders);
    expect(section.id).toBe("folders");
    expect(section.items).toHaveLength(1);
    expect(section.items[0]?.title).toBe("Projects");
  });

  it("통합 검색 시 제목 매칭 구간(titleMatchRanges)과 본문 발췌문 매칭 구간(excerptMatchRanges)을 분리 생성해야 한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "note1.md", path: "note1.md", title: "Keyword Title", frontmatterTitle: "", aliases: "", headings: "", content: "Body with keyword text" },
      { path: "note1.md", title: "Keyword Title", frontmatterTitle: "", aliases: [], content: "Body with keyword text", headings: [] }
    );

    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      if (path === "note1.md") return { path: "note1.md", basename: "Keyword Title", extension: "md" } as TFile;
      return null;
    });

    const response = coordinator.searchUnified("keyword", fakeWorkspace, fakeVault);
    const note = expectFileResult(response.sections[0]?.items[0]);

    // Match Keyword in the title.
    expect(note.titleMatchRanges).toEqual([{ from: 0, to: 7 }]);
    // Match Keyword in the excerpt.
    expect(note.excerptMatchRanges).toBeDefined();
    expect(note.excerptMatchRanges?.length).toBeGreaterThan(0);
  });

  it("제목만 매칭된 통합 검색 결과는 선행 공백을 제거하고 본문을 한 줄로 표시한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "filename.md", path: "filename.md", title: "Filename Match", frontmatterTitle: "", aliases: "", headings: "", content: "\n \nFirst body line\nSecond body line" },
      { path: "filename.md", title: "Filename Match", frontmatterTitle: "", aliases: [], content: "\n \nFirst body line\nSecond body line", headings: [] }
    );
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue({
      path: "filename.md",
      basename: "Filename Match",
      extension: "md",
    } as TFile);

    const response = coordinator.searchUnified("filename", fakeWorkspace, fakeVault);
    const note = expectFileResult(response.sections[0]?.items[0]);

    expect(note.excerpt).toBe("First body line Second body line");
    expect(note.excerptMatchRanges).toBeUndefined();
  });

  it("경로가 매칭되고 본문이 목록으로 시작해도 Markdown 본문 문맥을 표시한다", () => {
    const file = {
      path: "Projects/데이터베이스/실행 계획.md",
      basename: "실행 계획",
      extension: "md",
    } as TFile;
    const rawContent = [
      "---",
      "title: 실행 계획",
      "aliases:",
      "  - Execution Plan",
      "tags:",
      "  - database",
      "---",
      "",
      "## 실행 계획",
      "",
      "- 실행 계획은 쿼리가 데이터베이스 내부에서 어떤 단계를 거쳐 실행될지에 대한 처리 경로와 예상 비용을 보여주는 로드맵이다.",
      "- 실행 계획을 분석하면 성능 문제를 진단하고 최적화하는데 도움을 준다.",
    ].join("\n");
    const extracted = extractSearchNote(file, rawContent, {
      frontmatter: {
        title: "실행 계획",
        aliases: ["Execution Plan"],
        tags: ["database"],
      },
      headings: [
        {
          heading: "실행 계획",
          level: 2,
          position: {
            start: { line: 8, col: 0, offset: 80 },
            end: { line: 8, col: 8, offset: 88 },
          },
        },
      ],
    } as CachedMetadata);
    markdownIndexService.addOrUpdate(extracted.indexed, extracted.stored);
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);

    const response = coordinator.searchUnified("데이터베이스", fakeWorkspace, fakeVault);
    const note = expectFileResult(response.sections[0]?.items[0]);

    expect(note.excerpt).toContain("실행 계획은 쿼리가 데이터베이스 내부에서");
    expect(note.excerptMatchRanges).toBeDefined();
  });

  it("title만 매칭되고 본문이 헤딩들로만 구성돼도 Markdown 본문을 한 줄로 표시한다", () => {
    const file = {
      path: "Projects/Homeserver/21.06. Database 설치 및 설정.md",
      basename: "21.06. Database 설치 및 설정",
      extension: "md",
    } as TFile;
    const rawContent = [
      "---",
      "title: 21.06. Database 설치 및 설정",
      "date: 2026-06-02",
      "tags:",
      "  - dev",
      "  - linux",
      "---",
      "",
      "## Docker Compose를 이용한 설치",
      "",
      "### docker-compose.yml",
    ].join("\n");
    const extracted = extractSearchNote(file, rawContent, {
      frontmatter: {
        title: "21.06. Database 설치 및 설정",
        date: "2026-06-02",
        tags: ["dev", "linux"],
      },
      headings: [
        {
          heading: "Docker Compose를 이용한 설치",
          level: 2,
          position: {
            start: { line: 9, col: 0, offset: 100 },
            end: { line: 9, col: 24, offset: 124 },
          },
        },
        {
          heading: "docker-compose.yml",
          level: 3,
          position: {
            start: { line: 11, col: 0, offset: 126 },
            end: { line: 11, col: 22, offset: 148 },
          },
        },
      ],
    } as CachedMetadata);
    markdownIndexService.addOrUpdate(extracted.indexed, extracted.stored);
    vi.mocked(fakeVault.getAbstractFileByPath).mockReturnValue(file);

    const response = coordinator.searchUnified("database", fakeWorkspace, fakeVault);
    const note = expectFileResult(response.sections[0]?.items[0]);

    expect(note.excerpt).toBe(
      "## Docker Compose를 이용한 설치 ### docker-compose.yml"
    );
    expect(note.excerptMatchRanges).toBeUndefined();
  });

  it("노트와 대표 열린 탭 결과에 실제 frontmatter 매칭값을 포함한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "closed-frontmatter.md", path: "closed-frontmatter.md", title: "closed", frontmatterTitle: "Metadata Title", aliases: "", headings: "", content: "" },
      { path: "closed-frontmatter.md", title: "closed", frontmatterTitle: "Metadata Title", aliases: [], content: "", headings: [] }
    );
    markdownIndexService.addOrUpdate(
      { id: "opened-frontmatter.md", path: "opened-frontmatter.md", title: "opened", frontmatterTitle: "", aliases: "Metadata Alias", headings: "", content: "" },
      { path: "opened-frontmatter.md", title: "opened", frontmatterTitle: "", aliases: ["Metadata Alias"], content: "", headings: [] }
    );
    const openLeaf = createMockLeaf("opened-frontmatter.md", "opened");
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((callback) => {
      callback(openLeaf);
    });
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      if (path === "closed-frontmatter.md") {
        return { path, basename: "closed", extension: "md" } as TFile;
      }
      if (path === "opened-frontmatter.md") {
        return { path, basename: "opened", extension: "md" } as TFile;
      }
      return null;
    });

    const response = coordinator.searchUnified("metadata", fakeWorkspace, fakeVault);
    const results = response.sections[0]?.items.map(expectFileResult) ?? [];
    const closed = results.find((result) => result.path === "closed-frontmatter.md");
    const opened = results.find((result) => result.path === "opened-frontmatter.md");

    expect(closed?.frontmatterMatch).toEqual({
      kind: "title",
      text: "Metadata Title",
      matchRanges: [{ from: 0, to: 8 }],
    });
    expect(opened?.frontmatterMatch).toEqual({
      kind: "alias",
      text: "Metadata Alias",
      matchRanges: [{ from: 0, to: 8 }],
    });
  });

  it("지연 로딩(isDeferred) 탭도 searchTabs 및 searchUnified에서 정상 인식되어야 한다", () => {
    const deferredLeaf = {
      isDeferred: true,
      activeTime: 3000,
      view: { getViewType: () => "empty", file: null },
      getViewState: () => ({
        type: "markdown",
        state: { file: "deferred.md" },
      }),
    } as unknown as WorkspaceLeaf;

    markdownIndexService.addOrUpdate(
      { id: "deferred.md", path: "deferred.md", title: "deferred note", frontmatterTitle: "", aliases: "", headings: "", content: "some deferred content" },
      { path: "deferred.md", title: "deferred note", frontmatterTitle: "", aliases: [], content: "some deferred content", headings: [] }
    );

    const deferredFile = { path: "deferred.md", basename: "deferred note", extension: "md" } as TFile;
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => {
      if (path === "deferred.md") return deferredFile;
      return null;
    });

    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => {
      cb(deferredLeaf);
    });

    // Verify the tab-only path first.
    const tabSection = coordinator.searchTabs("deferred", fakeWorkspace, fakeVault);
    expect(tabSection.items).toHaveLength(1);
    expect(tabSection.items[0]?.path).toBe("deferred.md");
    expect(tabSection.items[0]?.kind).toBe("open-tab");

    // Verify unified search and its open-tab bonus.
    const unifiedResponse = coordinator.searchUnified("deferred", fakeWorkspace, fakeVault);
    expect(unifiedResponse.sections[0]?.items).toHaveLength(1);
    expect(unifiedResponse.sections[0]?.items[0]?.kind).toBe("open-tab");
    expect(expectFileResult(unifiedResponse.sections[0]?.items[0]).path).toBe("deferred.md");
  });

  it("path 매칭 시 부모 경로에 pathMatchRanges가 생성되어야 한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "project/docs/note.md", path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: "", headings: "", content: "hello" },
      { path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: [], content: "hello", headings: [] }
    );
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => ({ path, basename: "note", extension: "md" } as TFile));
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation(() => {});
    const response = coordinator.searchUnified("project", fakeWorkspace, fakeVault);
    const item = response.sections[0]?.items[0];
    expect(item).toBeDefined();
    if (item && item.kind !== "folder") {
      expect(item.pathMatchRanges).toBeDefined();
      expect(item.pathMatchRanges).toEqual([{ from: 0, to: 7 }]); // "project" in "project/docs"
    }
  });

  it("content만 매칭됐을 때는 pathMatchRanges가 없어야 한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "project/docs/note.md", path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: "", headings: "", content: "uniqueKeyword999" },
      { path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: [], content: "uniqueKeyword999", headings: [] }
    );
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => ({ path, basename: "note", extension: "md" } as TFile));
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation(() => {});
    const response = coordinator.searchUnified("uniqueKeyword999", fakeWorkspace, fakeVault);
    const item = response.sections[0]?.items[0];
    if (item && item.kind !== "folder") {
      expect(item.pathMatchRanges).toBeUndefined();
    }
  });

  it("루트 파일은 parentPath가 비어 하이라이트가 없어야 한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "project.md", path: "project.md", title: "project", frontmatterTitle: "", aliases: "", headings: "", content: "hello" },
      { path: "project.md", title: "project", frontmatterTitle: "", aliases: [], content: "hello", headings: [] }
    );
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => ({ path, basename: "project", extension: "md" } as TFile));
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation(() => {});
    const response = coordinator.searchUnified("project", fakeWorkspace, fakeVault);
    const item = response.sections[0]?.items[0];
    if (item && item.kind !== "folder") {
      expect(item.pathMatchRanges).toBeUndefined();
    }
  });

  it("열린 탭 결과에도 pathMatchRanges가 적용되어야 한다", () => {
    markdownIndexService.addOrUpdate(
      { id: "project/docs/note.md", path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: "", headings: "", content: "hello" },
      { path: "project/docs/note.md", title: "note", frontmatterTitle: "", aliases: [], content: "hello", headings: [] }
    );
    const leaf = { view: { getViewType: () => "markdown", file: { path: "project/docs/note.md", basename: "note", extension: "md" } as TFile } } as unknown as WorkspaceLeaf;
    vi.mocked(fakeWorkspace.iterateAllLeaves).mockImplementation((cb) => cb(leaf));
    vi.mocked(fakeVault.getAbstractFileByPath).mockImplementation((path) => ({ path, basename: "note", extension: "md" } as TFile));
    const response = coordinator.searchUnified("project", fakeWorkspace, fakeVault);
    const item = response.sections[0]?.items[0];
    expect(item?.kind).toBe("open-tab");
    if (item && item.kind === "open-tab") {
      expect(item.pathMatchRanges).toBeDefined();
      expect(item.pathMatchRanges).toEqual([{ from: 0, to: 7 }]);
    }
  });
});
