import { describe, expect, it } from "vitest";
import { fuzzyMatch, mergeMatchRanges } from "../src/search/fuzzyUtils";
import { isMarkdownFile } from "../src/utils/fileUtils";

describe("fileUtils - isMarkdownFile", () => {
  it("올바른 TFile 마크다운 객체를 true로 판별해야 한다", () => {
    const validFile = {
      path: "folder/test.md",
      name: "test.md",
      basename: "test",
      extension: "md",
    };
    expect(isMarkdownFile(validFile)).toBe(true);
  });

  it("extension 속성이 없더라도 .md로 끝나는 path 객체를 true로 판별해야 한다", () => {
    const validFileWithoutExt = {
      path: "notes/sample.md",
      basename: "sample",
    };
    expect(isMarkdownFile(validFileWithoutExt)).toBe(true);
  });

  it("마크다운이 아닌 파일 확장자를 false로 판별해야 한다", () => {
    const pngFile = {
      path: "images/photo.png",
      extension: "png",
    };
    const canvasFile = {
      path: "mindmap.canvas",
      extension: "canvas",
    };
    expect(isMarkdownFile(pngFile)).toBe(false);
    expect(isMarkdownFile(canvasFile)).toBe(false);
  });

  it("null, undefined, 원시값 또는 path가 없는 객체를 false로 판별해야 한다", () => {
    expect(isMarkdownFile(null)).toBe(false);
    expect(isMarkdownFile(undefined)).toBe(false);
    expect(isMarkdownFile("some-string")).toBe(false);
    expect(isMarkdownFile(123)).toBe(false);
    expect(isMarkdownFile({})).toBe(false);
    expect(isMarkdownFile({ name: "no-path.md" })).toBe(false);
  });
});

describe("fuzzyUtils - fuzzyMatch and mergeMatchRanges", () => {
  describe("fuzzyMatch", () => {
    it("패턴과 일치하는 경우 매칭 구간 범위를 반환해야 한다", () => {
      expect(fuzzyMatch("doc", "documents")).toEqual([
        { from: 0, to: 1 },
        { from: 1, to: 2 },
        { from: 2, to: 3 },
      ]);
    });

    it("순차적으로 떨어져 있는 문자도 fuzzy 매칭해야 한다", () => {
      expect(fuzzyMatch("obs", "open-box-system")).toEqual([
        { from: 0, to: 1 },
        { from: 5, to: 6 },
        { from: 9, to: 10 },
      ]);
    });

    it("패턴의 문자가 타깃에 존재하지 않으면 null을 반환해야 한다", () => {
      expect(fuzzyMatch("xyz", "documents")).toBeNull();
    });

    it("패턴이 빈 문자열인 경우 빈 범위를 반환해야 한다", () => {
      expect(fuzzyMatch("", "documents")).toEqual([]);
    });
  });

  describe("mergeMatchRanges", () => {
    it("비어있거나 단일 구간인 경우 그대로 반환해야 한다", () => {
      expect(mergeMatchRanges([])).toEqual([]);
      expect(mergeMatchRanges([{ from: 0, to: 3 }])).toEqual([{ from: 0, to: 3 }]);
    });

    it("겹치거나 인접한 구간을 하나로 병합해야 한다", () => {
      const ranges = [
        { from: 0, to: 2 },
        { from: 2, to: 4 },
        { from: 6, to: 8 },
        { from: 7, to: 10 },
      ];
      expect(mergeMatchRanges(ranges)).toEqual([
        { from: 0, to: 4 },
        { from: 6, to: 10 },
      ]);
    });

    it("정렬되지 않은 구간도 정렬 후 올바르게 병합해야 한다", () => {
      const ranges = [
        { from: 5, to: 8 },
        { from: 1, to: 3 },
        { from: 2, to: 4 },
      ];
      expect(mergeMatchRanges(ranges)).toEqual([
        { from: 1, to: 4 },
        { from: 5, to: 8 },
      ]);
    });
  });
});
