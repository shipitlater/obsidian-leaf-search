import { describe, expect, it } from "vitest";
import type { TFolder } from "obsidian";
import { FolderSearchService } from "../src/search/FolderSearchService";

// Creates the minimal TFolder shape needed by folder search.
function createMockFolder(path: string, isRoot = false): TFolder {
  const parts = path.split("/").filter(Boolean);
  const name = parts.length > 0 ? parts[parts.length - 1]! : "/";
  const parentPath = parts.slice(0, -1).join("/");

  const folder = {
    path,
    name,
    isRoot: () => isRoot,
    parent: isRoot
      ? null
      : parentPath === ""
      ? createMockFolder("/", true)
      : createMockFolder(parentPath, false),
  } as unknown as TFolder;

  return folder;
}

describe("FolderSearchService", () => {
  const root = createMockFolder("/", true);
  const folderA = createMockFolder("projects");
  const folderB = createMockFolder("projects/obsidian");
  const folderC = createMockFolder("projects/obsidian/plugins");
  const folderD = createMockFolder("archive");
  const folderE = createMockFolder("archive/projects");

  const allFolders = [root, folderA, folderB, folderC, folderD, folderE];

  it("루트 폴더는 검색 대상에서 제외되어야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("", allFolders);

    expect(results.some((r) => r.folder.isRoot())).toBe(false);
    expect(results.length).toBe(5);
  });

  it("빈 검색어일 때 모든 폴더(루트 제외)를 반환해야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("   ", allFolders);

    expect(results.length).toBe(5);
    expect(results.map((r) => r.folder.path)).toEqual([
      "archive",
      "archive/projects",
      "projects",
      "projects/obsidian",
      "projects/obsidian/plugins",
    ]);
  });

  it("폴더명 exact match가 가장 높은 점수를 받아야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("projects", allFolders);

    expect(results.length).toBeGreaterThan(0);
    // Both projects and archive/projects match.
    const topResult = results[0]!;
    expect(topResult.folder.name).toBe("projects");
    // The shallower projects path ranks first.
    expect(topResult.folder.path).toBe("projects");
  });

  it("폴더명 prefix match가 일반 부분 매치보다 우선해야 한다", () => {
    const folderPre = createMockFolder("pre-release");
    const folderMid = createMockFolder("some-pre-item");
    const service = new FolderSearchService();
    const { items: results } = service.search("pre", [folderMid, folderPre]);

    expect(results[0]!.folder.path).toBe("pre-release");
  });

  it("동일 점수일 때 경로 깊이가 얕은 항목이 우선해야 한다 (tie-break)", () => {
    const shallow = createMockFolder("dev");
    const deep = createMockFolder("workspace/sub/dev");
    const service = new FolderSearchService();
    const { items: results } = service.search("dev", [deep, shallow]);

    expect(results[0]!.folder.path).toBe("dev");
  });

  it("대소문자 구분 없이 검색되어야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("OBSIDIAN", allFolders);

    expect(results.length).toBe(2);
    expect(results[0]!.folder.name).toBe("obsidian");
  });

  it("부모 경로(parentPath)가 올바르게 계산되어야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("plugins", allFolders);

    expect(results.length).toBe(1);
    expect(results[0]!.title).toBe("plugins");
    expect(results[0]!.parentPath).toBe("projects/obsidian");
  });

  it("루트 바로 아래 폴더의 parentPath는 '/'여야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("projects", allFolders);

    const rootChild = results.find((r) => r.folder.path === "projects");
    expect(rootChild?.parentPath).toBe("/");
  });

  it("매칭 구간(titleMatchRanges)이 올바르게 계산되어야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("obs", allFolders);

    const match = results.find((r) => r.folder.name === "obsidian");
    expect(match?.titleMatchRanges).toBeDefined();
    expect(match?.titleMatchRanges).toEqual([{ from: 0, to: 3 }]);
  });

  it("한글 폴더명도 정상적으로 검색되어야 한다", () => {
    const koreanFolder1 = createMockFolder("프로젝트");
    const koreanFolder2 = createMockFolder("자료/개발문서");
    const service = new FolderSearchService();

    const { items: results } = service.search("개발", [koreanFolder1, koreanFolder2]);
    expect(results.length).toBe(1);
    expect(results[0]!.folder.name).toBe("개발문서");
    expect(results[0]!.titleMatchRanges).toEqual([{ from: 0, to: 2 }]);
  });

  it("공백으로 구분된 여러 키워드가 모두 포함된 폴더만 검색되어야 한다", () => {
    const service = new FolderSearchService();
    const { items: results } = service.search("projects plug", allFolders);

    expect(results.length).toBe(1);
    expect(results[0]!.folder.path).toBe("projects/obsidian/plugins");
  });

  it("불연속 퍼지 매칭 시 개별 일치 문자 구간만 하이라이트로 반환해야 한다", () => {
    const folder = createMockFolder("folder-name");
    const service = new FolderSearchService();

    // The fuzzy query matches f at 0 and n at 7.
    const { items: results } = service.search("fn", [folder]);
    expect(results.length).toBe(1);
    expect(results[0]!.titleMatchRanges).toEqual([
      { from: 0, to: 1 },
      { from: 7, to: 8 },
    ]);
  });

  it("결과 개수가 최대 상한(50개)을 초과하지 않아야 한다", () => {
    const manyFolders: TFolder[] = [];
    for (let i = 0; i < 100; i += 1) {
      manyFolders.push(createMockFolder(`test-folder-${i}`));
    }

    const service = new FolderSearchService();
    const { items, total } = service.search("", manyFolders);
    expect(items.length).toBe(50);
    expect(total).toBe(100);
  });

  it("상위 폴더 경로(parentPath)에 검색어가 일치할 때 pathMatchRanges가 올바르게 계산되어야 한다", () => {
    const service = new FolderSearchService();
    const parent = createMockFolder("Projects/AI 단타 투자 정보 분석 시스템");
    const child = createMockFolder("Projects/AI 단타 투자 정보 분석 시스템/Ops");
    const { items: results } = service.search("분석", [parent, child]);

    const childResult = results.find((r) => r.folder.path === "Projects/AI 단타 투자 정보 분석 시스템/Ops");
    expect(childResult).toBeDefined();
    expect(childResult?.title).toBe("Ops");
    expect(childResult?.titleMatchRanges).toBeUndefined();
    expect(childResult?.parentPath).toBe("Projects/AI 단타 투자 정보 분석 시스템");
    expect(childResult?.pathMatchRanges).toBeDefined();
    expect(childResult?.pathMatchRanges).toEqual([{ from: 21, to: 23 }]);
  });

  it("폴더명과 상위 폴더 경로 모두에 검색어가 일치할 때 양쪽 모두 매치 구간이 생성되어야 한다", () => {
    const service = new FolderSearchService();
    const folder = createMockFolder("projects/archive-projects");
    const { items: results } = service.search("projects", [folder]);

    expect(results.length).toBe(1);
    const result = results[0]!;
    expect(result.title).toBe("archive-projects");
    expect(result.parentPath).toBe("projects");
    expect(result.titleMatchRanges).toBeDefined();
    expect(result.pathMatchRanges).toBeDefined();
    expect(result.pathMatchRanges).toEqual([{ from: 0, to: 8 }]);
  });

  it("루트 바로 아래 폴더는 parentPath가 '/'이며 pathMatchRanges가 undefined여야 한다", () => {
    const service = new FolderSearchService();
    const folder = createMockFolder("projects");
    const { items: results } = service.search("projects", [folder]);

    expect(results.length).toBe(1);
    const result = results[0]!;
    expect(result.parentPath).toBe("/");
    expect(result.pathMatchRanges).toBeUndefined();
  });
});

