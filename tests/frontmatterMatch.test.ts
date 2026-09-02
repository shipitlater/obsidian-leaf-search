import { describe, expect, it } from "vitest";
import { selectFrontmatterMatch } from "../src/search/frontmatterMatch";
import type { StoredNote } from "../src/search/searchTypes";

function createStoredNote(
  frontmatterTitle: string,
  aliases: string[]
): StoredNote {
  return {
    path: "note.md",
    title: "note",
    frontmatterTitle,
    aliases,
    headings: [],
    content: "",
  };
}

describe("selectFrontmatterMatch", () => {
  it("frontmatter title과 alias가 함께 매칭되면 title을 우선한다", () => {
    const result = selectFrontmatterMatch(
      createStoredNote("Project Alpha", ["Alpha Alias"]),
      ["project", "alias"],
      {
        project: ["frontmatterTitle"],
        alias: ["aliases"],
      }
    );

    expect(result).toEqual({
      kind: "title",
      text: "Project Alpha",
      matchRanges: [{ from: 0, to: 7 }],
    });
  });

  it("실제 매칭 용어를 가장 많이 포함하는 alias를 선택한다", () => {
    const result = selectFrontmatterMatch(
      createStoredNote("", ["Project", "Project Alpha", "Alpha"]),
      ["project", "alpha"],
      {
        project: ["aliases"],
        alpha: ["aliases"],
      }
    );

    expect(result).toEqual({
      kind: "alias",
      text: "Project Alpha",
      matchRanges: [
        { from: 0, to: 7 },
        { from: 8, to: 13 },
      ],
    });
  });

  it("alias 매칭 수가 같으면 원본 순서를 유지한다", () => {
    const result = selectFrontmatterMatch(
      createStoredNote("", ["First Project", "Second Project"]),
      ["project"],
      { project: ["aliases"] }
    );

    expect(result?.text).toBe("First Project");
  });

  it("frontmatter 필드의 실제 매칭이 없으면 undefined를 반환한다", () => {
    const result = selectFrontmatterMatch(
      createStoredNote("Project", ["Alias"]),
      ["project"],
      { project: ["title", "content"] }
    );

    expect(result).toBeUndefined();
  });

  it("fuzzy 매칭 용어가 표시 문자열에 없으면 값은 표시하되 강조하지 않는다", () => {
    const result = selectFrontmatterMatch(
      createStoredNote("", ["Roadmap"]),
      ["rodmap"],
      { rodmap: ["aliases"] }
    );

    expect(result).toEqual({
      kind: "alias",
      text: "Roadmap",
      matchRanges: [],
    });
  });
});
