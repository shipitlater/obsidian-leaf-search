import { describe, it, expect, beforeEach } from "vitest";
import { ExcerptService } from "../src/search/ExcerptService";
import type { StoredNote } from "../src/search/searchTypes";

describe("ExcerptService", () => {
  let service: ExcerptService;

  beforeEach(() => {
    service = new ExcerptService();
  });

  it("본문에서 검색어 일치 위치 주변 텍스트를 발췌하고 개행을 정규화한다", () => {
    const content = `Line 1
Line 2 with special keyword target inside.
Line 3
Line 4 with more details.`;

    const storedNote: StoredNote = {
      path: "test.md",
      title: "test",
      frontmatterTitle: "",
      aliases: [],
      content,
      headings: [],
    };

    const result = service.generateExcerpt(storedNote, ["target"]);
    expect(result.excerpt).toContain("special keyword target inside");
    expect(result.excerpt).not.toContain("\n");
    expect(result.matchRanges.length).toBeGreaterThan(0);

    // The range points to target regardless of source casing.
    const range = result.matchRanges[0];
    expect(range).toBeDefined();
    const extracted = result.excerpt.substring(range!.from, range!.to).toLowerCase();
    expect(extracted).toBe("target");
  });

  it("헤딩이 일치하면 Markdown 헤딩과 이어지는 본문을 함께 발췌한다", () => {
    const storedNote: StoredNote = {
      path: "heading-test.md",
      title: "heading test",
      frontmatterTitle: "",
      aliases: [],
      content: "# Important Target Section\n\nShort irrelevant body without keyword.",
      headings: ["Important Target Section", "Another Section"],
    };

    const result = service.generateExcerpt(storedNote, ["target"]);
    expect(result.excerpt).toBe(
      "# Important Target Section Short irrelevant body without keyword."
    );
    expect(result.matchRanges).toHaveLength(1);
    const range = result.matchRanges[0]!;
    expect(result.excerpt.substring(range.from, range.to).toLowerCase()).toBe("target");
  });

  it("여러 검색어가 있을 때 매칭 구간들을 모두 계산한다", () => {
    const content = "The quick brown fox jumps over the lazy dog.";
    const storedNote: StoredNote = {
      path: "fox.md",
      title: "fox",
      frontmatterTitle: "",
      aliases: [],
      content,
      headings: [],
    };

    const result = service.generateExcerpt(storedNote, ["fox", "dog"]);
    expect(result.matchRanges.length).toBe(2);
  });

  it("일치하는 검색어가 없을 때 본문 앞부분을 반환한다", () => {
    const content = "This is a simple introduction without any matching terms.";
    const storedNote: StoredNote = {
      path: "intro.md",
      title: "intro",
      frontmatterTitle: "",
      aliases: [],
      content,
      headings: [],
    };

    const result = service.generateExcerpt(storedNote, ["nonexistent"]);
    expect(result.excerpt).toContain("This is a simple introduction");
    expect(result.matchRanges).toEqual([]);
  });

  it("일치하는 검색어가 없으면 선행 공백을 제거하고 본문 줄들을 한 줄로 합친다", () => {
    const storedNote: StoredNote = {
      path: "first-line.md",
      title: "first line",
      frontmatterTitle: "",
      aliases: [],
      content: "\n   \n   First visible line   \nSecond visible line.",
      headings: [],
    };

    const result = service.generateExcerpt(storedNote, ["filename-only"]);

    expect(result.excerpt).toBe("First visible line Second visible line.");
    expect(result.matchRanges).toEqual([]);
  });

  it("본문이 Markdown 헤딩들로만 구성돼도 문법과 순서를 유지해 한 줄로 표시한다", () => {
    const storedNote: StoredNote = {
      path: "heading-only.md",
      title: "21.06. Database 설치 및 설정",
      frontmatterTitle: "21.06. Database 설치 및 설정",
      aliases: [],
      content: "\n## Docker Compose를 이용한 설치\n\n### docker-compose.yml",
      headings: ["Docker Compose를 이용한 설치", "docker-compose.yml"],
    };

    const result = service.generateExcerpt(storedNote, ["database"]);

    expect(result.excerpt).toBe(
      "## Docker Compose를 이용한 설치 ### docker-compose.yml"
    );
    expect(result.matchRanges).toEqual([]);
  });

  it("긴 본문에서 검색어가 뒤쪽에 있을 때 앞뒤를 생략 부호(...)와 함께 적절히 자른다", () => {
    const prefix = "A".repeat(200);
    const suffix = "B".repeat(200);
    const content = `${prefix} unique_needle ${suffix}`;

    const storedNote: StoredNote = {
      path: "long.md",
      title: "long",
      frontmatterTitle: "",
      aliases: [],
      content,
      headings: [],
    };

    const result = service.generateExcerpt(storedNote, ["unique_needle"]);
    expect(result.excerpt.startsWith("...")).toBe(true);
    expect(result.excerpt.endsWith("...")).toBe(true);
    expect(result.excerpt).toContain("unique_needle");
    expect(result.excerpt.length).toBeLessThan(250);

    // Each range must point to the exact matching text.
    expect(result.matchRanges).toHaveLength(1);
    const range = result.matchRanges[0]!;
    expect(result.excerpt.substring(range.from, range.to)).toBe("unique_needle");
  });
});
