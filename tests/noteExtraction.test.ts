import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFrontMatterInfo } from "obsidian";
import type { CachedMetadata, TFile } from "obsidian";
import { extractSearchNote } from "../src/search/noteExtraction";

vi.mock("obsidian", async () => {
  const { createObsidianModule } = await import("./helpers/obsidianTestDouble");
  return createObsidianModule();
});

const file = {
  path: "Notes/Cafe.md",
  basename: "Cafe",
  extension: "md",
} as TFile;

function createCache(frontmatter: Record<string, unknown> | undefined): CachedMetadata {
  return {
    frontmatter,
    headings: [{ heading: "본문 제목" }],
  } as CachedMetadata;
}

describe("extractSearchNote", () => {
  beforeEach(() => {
    vi.mocked(getFrontMatterInfo).mockClear();
  });

  it("scalar alias와 배열 aliases를 검색용 배열로 정규화한다", () => {
    const scalar = extractSearchNote(
      file,
      "---\nalias: 별명\n---\n본문",
      createCache({ alias: "  별명  " })
    );
    const array = extractSearchNote(
      file,
      "---\naliases: [첫째, 둘째]\n---\n본문",
      createCache({ aliases: [" 첫째 ", "둘째"] })
    );

    expect(scalar.indexed.aliases).toBe("별명");
    expect(scalar.stored.aliases).toEqual(["별명"]);
    expect(array.stored.aliases).toEqual(["첫째", "둘째"]);
  });

  it("aliases를 대소문자 무시로 중복 제거하고 파일명과 frontmatter title 중복을 제외한다", () => {
    const extracted = extractSearchNote(
      file,
      "---\ntitle: 문서 제목\naliases: [cafe, 문서 제목, 별칭, 별칭]\n---\n본문",
      createCache({
        title: " 문서 제목 ",
        aliases: ["cafe", "문서 제목", "별칭", "별칭", "다른 별칭"],
      })
    );

    expect(extracted.stored.frontmatterTitle).toBe("문서 제목");
    expect(extracted.stored.aliases).toEqual(["별칭", "다른 별칭"]);
  });

  it("문자열이 아닌 title과 빈 alias를 무시한다", () => {
    const extracted = extractSearchNote(
      file,
      "---\ntitle: 42\n---\n본문",
      createCache({ title: 42, aliases: [" ", "유효", 100] })
    );

    expect(extracted.stored.frontmatterTitle).toBe("");
    expect(extracted.stored.aliases).toEqual(["유효"]);
  });

  it("frontmatter를 content에서 제거해 임의 속성이 본문 검색에 섞이지 않게 한다", () => {
    const extracted = extractSearchNote(
      file,
      "---\nsecret: 검색되면안됨\n---\n검색 가능한 본문",
      createCache({ secret: "검색되면안됨" })
    );

    expect(extracted.indexed.content).toBe("검색 가능한 본문");
    expect(extracted.stored.content).toBe("검색 가능한 본문");
    expect(extracted.indexed.headings).toBe("본문 제목");
  });

  it("frontmatter 범위 계산이 실패하면 원문을 본문으로 유지하고 추출을 계속한다", () => {
    vi.mocked(getFrontMatterInfo).mockImplementationOnce(() => {
      throw new Error("parse failure");
    });

    const rawContent = "---\ntitle: Broken\n검색 가능한 본문";
    const extracted = extractSearchNote(file, rawContent, createCache({ title: "Broken" }));

    expect(extracted.indexed.content).toBe(rawContent);
    expect(extracted.stored.frontmatterTitle).toBe("Broken");
  });
});
