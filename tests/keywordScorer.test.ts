import { describe, it, expect } from "vitest";
import { scoreKeywords } from "../src/search/keywordScorer";

describe("scoreKeywords pathMatchedKeywords", () => {
  it("경로에서 매칭된 키워드를 pathMatchedKeywords로 반환해야 한다", () => {
    const result = scoreKeywords(["project"], "note", 4, "project/docs/note.md");
    expect(result).not.toBeNull();
    expect(result?.pathMatchedKeywords).toEqual(["project"]);
    expect(result?.mergedRanges).toEqual([]); // A path-only match has no title ranges.
  });

  it("제목에만 매칭된 키워드는 pathMatchedKeywords에 포함하지 않아야 한다", () => {
    const result = scoreKeywords(["project"], "project", 7, "other/note.md");
    expect(result).not.toBeNull();
    expect(result?.pathMatchedKeywords).toBeUndefined();
    expect(result?.mergedRanges).toEqual([{ from: 0, to: 7 }]);
  });

  it("제목과 경로 모두에 매칭된 키워드는 제목 우선이므로 pathMatchedKeywords에 포함하지 않아야 한다", () => {
    const result = scoreKeywords(["project"], "project", 7, "project/docs/note.md");
    expect(result?.pathMatchedKeywords).toBeUndefined();
  });
});
