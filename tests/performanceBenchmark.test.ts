import { describe, expect, it, vi } from "vitest";
import type { App, TFile, Workspace } from "obsidian";
import { ExcerptService } from "../src/search/ExcerptService";
import { FolderSearchService } from "../src/search/FolderSearchService";
import { MarkdownIndexService } from "../src/search/MarkdownIndexService";
import { OpenTabService } from "../src/search/OpenTabService";
import { SearchCoordinator } from "../src/search/SearchCoordinator";
import type { IndexedNote, StoredNote } from "../src/search/searchTypes";

vi.mock("obsidian", async () => {
  const { createFrontmatterApiTestDouble } = await import("./helpers/obsidianTestDouble");
  return createFrontmatterApiTestDouble();
});

describe("성능 및 부하 벤치마크 검증 (NFR-002, NFR-003)", () => {
  it("10,000개 가상 문서와 frontmatter 필드에서 검색 p95가 100ms 이내여야 한다", () => {
    const indexService = new MarkdownIndexService();
    const totalDocs = 10_000;
    const heapBefore = process.memoryUsage().heapUsed;
    const buildStartedAt = performance.now();

    // Populate a large synthetic index before measuring search.
    const sampleWords = [
      "project", "architecture", "obsidian", "plugin", "search",
      "performance", "document", "typescript", "vitest", "benchmark",
      "설계", "구현", "안정화", "테스트", "최적화", "문서", "개발"
    ];

    for (let i = 0; i < totalDocs; i += 1) {
      const w1 = sampleWords[i % sampleWords.length];
      const w2 = sampleWords[(i * 3) % sampleWords.length];
      const w3 = sampleWords[(i * 7) % sampleWords.length];
      const path = `Notes/folder_${i % 20}/note_${i}.md`;
      const title = `note_${i}_${w1}`;
      const frontmatterTitle = i % 20 === 0 ? `frontmatter project ${i}` : "";
      const aliases = i % 25 === 0 ? [`roadmap alias ${i}`] : [];
      const content = `This is content for note ${i} with keywords ${w1} and ${w2} and ${w3}. Korean keywords: ${w3} 개발 문서 내용입니다.`;
      const headings = [`Heading ${w1}`, `Section ${w2}`];

      const indexed: IndexedNote = {
        id: path,
        path,
        title,
        frontmatterTitle,
        aliases: aliases.join(" "),
        headings: headings.join(" "),
        content,
      };

      const stored: StoredNote = {
        path,
        title,
        frontmatterTitle,
        aliases,
        content,
        headings,
      };

      indexService.addOrUpdate(indexed, stored);
    }
    const initialBuildMs = performance.now() - buildStartedAt;
    const heapIncreaseMb = Math.max(
      0,
      (process.memoryUsage().heapUsed - heapBefore) / 1024 / 1024
    );

    const queries = [
      "project",
      "obsidian",
      "typescript",
      "개발",
      "최적화",
      "note_100",
      "benchmark",
      "안정화",
      "architecture",
      "plugin",
      "frontmatter",
      "roadmap",
    ];

    const latencies: number[] = [];

    // Measure 100 searches to calculate a stable percentile.
    for (let iter = 0; iter < 100; iter += 1) {
      const q = queries[iter % queries.length]!;
      const start = performance.now();
      const results = indexService.search(q, 100);
      const elapsed = performance.now() - start;

      latencies.push(elapsed);
      expect(results.length).toBeGreaterThan(0);
    }

    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)]!;
    const p99 = latencies[Math.floor(latencies.length * 0.99)]!;

    console.info(
      `[leaf-search 벤치마크] 문서 ${totalDocs}개, 구축 ${initialBuildMs.toFixed(1)}ms, 힙 증가 ${heapIncreaseMb.toFixed(1)}MB, 검색 p95 ${p95.toFixed(2)}ms, p99 ${p99.toFixed(2)}ms`
    );

    // NFR-002 requires p95 search time within 100 ms.
    expect(p95).toBeLessThan(100);
    expect(p99).toBeLessThan(150);
    expect(initialBuildMs).toBeGreaterThan(0);
    expect(Number.isFinite(heapIncreaseMb)).toBe(true);
  });

  it("SearchCoordinator 통합 검색 파이프라인의 p95 응답 시간도 100ms 이내여야 한다", () => {
    const indexService = new MarkdownIndexService();
    const openTabService = new OpenTabService();
    const excerptService = new ExcerptService();
    const folderSearchService = new FolderSearchService();

    const coordinator = new SearchCoordinator(
      indexService,
      openTabService,
      excerptService,
      folderSearchService
    );

    const totalDocs = 1500;
    const filesByPath = new Map<string, TFile>();

    for (let i = 0; i < totalDocs; i += 1) {
      const path = `Notes/doc_${i}.md`;
      const title = `doc_${i}`;
      const content = `Lorem ipsum dolor sit amet keyword_${i % 10} notes content sample ${i}`;
      const headings = [`Heading ${i}`];

      const indexed: IndexedNote = {
        id: path,
        path,
        title,
        frontmatterTitle: "",
        aliases: "",
        headings: headings.join(" "),
        content,
      };

      const stored: StoredNote = {
        path,
        title,
        frontmatterTitle: "",
        aliases: [],
        content,
        headings,
      };

      indexService.addOrUpdate(indexed, stored);

      filesByPath.set(path, {
        path,
        basename: title,
        name: `${title}.md`,
        extension: "md",
      } as TFile);
    }

    const mockVault = {
      getAbstractFileByPath: (p: string) => filesByPath.get(p) ?? null,
    } as unknown as App["vault"];

    const mockWorkspace = {
      iterateAllLeaves: () => {},
    } as unknown as Workspace;

    const latencies: number[] = [];

    for (let i = 0; i < 50; i += 1) {
      const query = `keyword_${i % 10}`;
      const start = performance.now();
      const response = coordinator.searchUnified(query, mockWorkspace, mockVault);
      const elapsed = performance.now() - start;

      latencies.push(elapsed);
      expect(response.totalHits).toBeGreaterThan(0);
    }

    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)]!;
    expect(p95).toBeLessThan(100);
  });
});
