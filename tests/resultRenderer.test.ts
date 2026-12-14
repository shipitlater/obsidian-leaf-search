import { describe, expect, it, vi } from "vitest";
import { ResultRenderer } from "../src/modal/ResultRenderer";
import type { ResultSection, SearchResult } from "../src/modal/modalTypes";
import { setLocale } from "../src/i18n/i18n";

// Replace Obsidian icons with an observable data attribute.
vi.mock("obsidian", () => ({
  setIcon: vi.fn(),
}));

// Implements the small HTMLElement surface used by ResultRenderer.
function createMockElement(tag = "div"): HTMLElement {
  const children: HTMLElement[] = [];
  const classList = new Set<string>();
  const attributes = new Map<string, string>();
  let text = "";

  const el = {
    tagName: tag.toUpperCase(),
    children,
    classList: {
      add: (cls: string) => {
        cls.split(/\s+/).forEach((c) => {
          if (c) classList.add(c);
        });
      },
      remove: (cls: string) => classList.delete(cls),
      contains: (cls: string) => classList.has(cls),
    },
    className: "",
    setAttribute: (name: string, value: string) => {
      attributes.set(name, value);
    },
    getAttribute: (name: string) => attributes.get(name) ?? null,
    removeAttribute: (name: string) => {
      attributes.delete(name);
    },
    setText: (t: string) => {
      text = t;
    },
    appendText: (t: string) => {
      text += t;
    },
    getText: () => text,
    createDiv: (options?: { cls?: string; attr?: Record<string, string> }) => {
      const child = createMockElement("div");
      if (options?.cls) child.classList.add(options.cls);
      if (options?.attr) {
        Object.entries(options.attr).forEach(([k, v]) => {
          child.setAttribute(k, v);
        });
      }
      children.push(child);
      return child;
    },
    createSpan: (options?: { cls?: string; attr?: Record<string, string> }) => {
      const child = createMockElement("span");
      if (options?.cls) child.classList.add(options.cls);
      if (options?.attr) {
        Object.entries(options.attr).forEach(([k, v]) => {
          child.setAttribute(k, v);
        });
      }
      children.push(child);
      return child;
    },
    empty: () => {
      children.length = 0;
      text = "";
    },
    addEventListener: vi.fn(),
    scrollIntoView: vi.fn(),
  } as unknown as HTMLElement;

  return el;
}

function findAll(root: any): any[] {
  const result: any[] = [];
  function traverse(node: any) {
    result.push(node);
    if (node.children) {
      node.children.forEach(traverse);
    }
  }
  traverse(root);
  return result;
}

describe("ResultRenderer", () => {
  it("frontmatter 매칭이 있으면 번역 라벨, 독립 강조값, 한 줄 excerpt를 렌더링한다", () => {
    setLocale("ko");
    const renderer = new ResultRenderer();
    const rendered = renderer.renderItem(
      createMockElement(),
      {
        kind: "note",
        key: "note:metadata",
        file: {} as any,
        score: 10,
        title: "File Name",
        path: "Notes/File Name.md",
        excerpt: "본문 keyword",
        excerptMatchRanges: [{ from: 3, to: 10 }],
        frontmatterMatch: {
          kind: "title",
          text: "Project Title",
          matchRanges: [{ from: 0, to: 7 }],
        },
      },
      false,
      () => {},
      () => {}
    );

    const nodes = findAll(rendered);
    const label = nodes.find((node) =>
      node.classList.contains("leaf-search-item-frontmatter-label")
    );
    const value = nodes.find((node) =>
      node.classList.contains("leaf-search-item-frontmatter-value")
    );
    const context = nodes.find((node) =>
      node.classList.contains("leaf-search-item-context")
    );
    const excerpts = nodes.filter((node) =>
      node.classList.contains("leaf-search-item-excerpt")
    );

    expect(label?.getText()).toBe("제목: ");
    expect(value).toBeDefined();
    expect(
      findAll(value).filter((node) => node.classList.contains("suggestion-highlight"))
    ).toHaveLength(1);
    expect(context).toBeDefined();
    expect(excerpts).toHaveLength(1);
  });

  it("frontmatter 매칭이 없으면 동일 컨텍스트 영역에 excerpt만 렌더링한다", () => {
    const renderer = new ResultRenderer();
    const rendered = renderer.renderItem(
      createMockElement(),
      {
        kind: "note",
        key: "note:plain",
        file: {} as any,
        score: 10,
        title: "Plain",
        path: "Plain.md",
        excerpt: "두 줄까지 표시할 본문",
      },
      false,
      () => {},
      () => {}
    );
    const nodes = findAll(rendered);

    expect(
      nodes.filter((node) => node.classList.contains("leaf-search-item-context"))
    ).toHaveLength(1);
    expect(
      nodes.filter((node) => node.classList.contains("leaf-search-item-frontmatter"))
    ).toHaveLength(0);
    expect(
      nodes.filter((node) => node.classList.contains("leaf-search-item-excerpt"))
    ).toHaveLength(1);
  });

  it("루트 경로와 excerpt가 비어도 4줄 높이용 컨텍스트 영역은 유지한다", () => {
    const renderer = new ResultRenderer();
    const rendered = renderer.renderItem(
      createMockElement(),
      {
        kind: "note",
        key: "note:empty",
        file: {} as any,
        score: 10,
        title: "Root",
        path: "Root.md",
      },
      false,
      () => {},
      () => {}
    );
    const nodes = findAll(rendered);

    expect(nodes.some((node) => node.classList.contains("leaf-search-item-path"))).toBe(false);
    expect(nodes.some((node) => node.classList.contains("leaf-search-item-context"))).toBe(true);
  });

  it("매치 구간이 없을 때는 전체 텍스트를 그대로 렌더링해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    renderer.renderHighlightedText(container, "sample text");
    expect((container as any).getText()).toBe("sample text");
  });

  it("매치 구간이 있을 때 하이라이트 span을 분할 생성해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    renderer.renderHighlightedText(container, "obsidian", [{ from: 0, to: 3 }]);
    expect((container as any).children.length).toBe(1);
    expect(((container as any).children[0] as any).classList.contains("suggestion-highlight")).toBe(true);
    expect(((container as any).children[0] as any).getText()).toBe("obs");
  });

  it("불연속적인 여러 매치 구간이 있을 때 각 구간별로 하이라이트 span을 생성해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    renderer.renderHighlightedText(container, "folder-name", [
      { from: 0, to: 1 },
      { from: 7, to: 8 },
    ]);
    // Separate matches create two highlight spans.
    const spans = (container as any).children.filter((c: any) =>
      c.classList.contains("suggestion-highlight")
    );
    expect(spans.length).toBe(2);
    expect(spans[0].getText()).toBe("f");
    expect(spans[1].getText()).toBe("n");
  });

  it("open-tab 항목 렌더링 시 is-open-tab 클래스를 부여하고 pin 표시 왼쪽에 중복 아이콘(columns-2)을 렌더링한다", async () => {
    const { setIcon } = await import("obsidian");
    vi.mocked(setIcon).mockClear();

    const renderer = new ResultRenderer();
    const container = createMockElement();

    const item = {
      kind: "open-tab" as const,
      key: "tab-1",
      leaf: {} as any,
      file: {} as any,
      score: 1000,
      title: "Shared Note",
      path: "Notes/Shared Note.md",
      isDuplicated: true,
      lastActivatedAt: 1000,
    };

    const rendered = renderer.renderItem(
      container,
      item,
      false,
      () => {},
      () => {}
    );

    // Open tabs receive their distinguishing class.
    expect(rendered.classList.contains("is-open-tab")).toBe(true);

    // The path row shows only the parent directory.
    const pathDivs = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-path")
    );
    expect(pathDivs.length).toBe(1);
    expect(pathDivs[0].getText()).toBe("Notes");

    // Duplicate leaves show the columns icon before the pin.
    const contextIcons = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-context-icon")
    );
    expect(contextIcons.length).toBe(1);
    expect(setIcon).toHaveBeenCalledWith(contextIcons[0], "columns-2");
  });

  it("note 항목의 경로 줄은 파일명을 제외한 부모 경로를 표시해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    const rendered = renderer.renderItem(
      container,
      { kind: "note", key: "note:1", file: {} as any, score: 10, title: "Sample Note", path: "Notes/Sample Note.md" },
      false,
      () => {},
      () => {}
    );

    const pathDivs = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-path")
    );
    expect(pathDivs.length).toBe(1);
    expect(pathDivs[0].getText()).toBe("Notes");
  });

  it("루트에 있는 note 항목은 경로 줄을 생성하지 않아야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    const rendered = renderer.renderItem(
      container,
      { kind: "note", key: "note:1", file: {} as any, score: 10, title: "Note", path: "Note.md" },
      false,
      () => {},
      () => {}
    );

    const pathDivs = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-path")
    );
    expect(pathDivs.length).toBe(0);
  });

  it("루트에 있는 pop-out 열린 탭은 pin 표시 왼쪽에 app-window-mac 아이콘만 표시한다", async () => {
    const { setIcon } = await import("obsidian");
    vi.mocked(setIcon).mockClear();

    const renderer = new ResultRenderer();
    const container = createMockElement();

    const rendered = renderer.renderItem(
      container,
      { kind: "open-tab", key: "tab:1", leaf: {} as any, file: {} as any, score: 10, title: "Tab", path: "Tab.md", lastActivatedAt: 1, isPopout: true },
      false,
      () => {},
      () => {}
    );

    const pathDivs = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-path")
    );
    expect(pathDivs.length).toBe(0);

    const contextIcons = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-context-icon")
    );
    expect(contextIcons.length).toBe(1);
    expect(setIcon).toHaveBeenCalledWith(contextIcons[0], "app-window-mac");
  });

  it("중복+고정 탭은 컨텍스트 아이콘이 pin 아이콘 왼쪽에 위치한다", async () => {
    const { setIcon } = await import("obsidian");
    vi.mocked(setIcon).mockClear();

    const renderer = new ResultRenderer();
    const container = createMockElement();

    const rendered = renderer.renderItem(
      container,
      { kind: "open-tab", key: "t1", leaf: {} as any, file: {} as any, score: 10, title: "Tab", path: "Tab.md", lastActivatedAt: 100, isDuplicated: true, isPinned: true },
      false,
      () => {},
      () => {}
    );

    const children = Array.from(rendered.children) as any[];
    const contextIdx = children.findIndex((c: any) =>
      c.classList.contains("leaf-search-item-context-icon")
    );
    const pinIdx = children.findIndex((c: any) =>
      c.classList.contains("leaf-search-item-pin")
    );

    expect(contextIdx).toBeGreaterThan(-1);
    expect(pinIdx).toBeGreaterThan(-1);
    expect(contextIdx).toBeLessThan(pinIdx);
    expect(setIcon).toHaveBeenCalledWith(children[contextIdx], "columns-2");
    expect(setIcon).toHaveBeenCalledWith(children[pinIdx], "pin");
  });

  it("경로 접미사가 제목과 일치하지 않으면 기존 경로를 그대로 표시한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    const rendered = renderer.renderItem(
      container,
      { kind: "note", key: "note:1", file: {} as any, score: 10, title: "Note", path: "Other/Name.md" },
      false,
      () => {},
      () => {}
    );

    const pathDivs = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-path")
    );
    expect(pathDivs.length).toBe(1);
    expect(pathDivs[0].getText()).toBe("Other/Name.md");
  });

  it("일반 노트(file-text)와 모든 열린 탭(file-edit)의 아이콘을 구별하고 팝아웃 여부와 무관하게 통일한다", async () => {
    const { setIcon } = await import("obsidian");
    vi.mocked(setIcon).mockClear();

    const renderer = new ResultRenderer();
    const container = createMockElement();

    // Closed notes use the regular file icon.
    renderer.renderItem(
      container,
      { kind: "note", key: "n1", file: {} as any, score: 10, title: "Note", path: "Note.md" },
      false,
      () => {},
      () => {}
    );
    expect(setIcon).toHaveBeenLastCalledWith(expect.anything(), "file-text");

    // Open tabs use the editable file icon.
    renderer.renderItem(
      container,
      { kind: "open-tab", key: "t1", leaf: {} as any, file: {} as any, score: 10, title: "Tab", path: "Tab.md", lastActivatedAt: 100, isPopout: false },
      false,
      () => {},
      () => {}
    );
    expect(setIcon).toHaveBeenLastCalledWith(expect.anything(), "file-edit");

    // Pop-out tabs keep the same main icon.
    const rendered = renderer.renderItem(
      container,
      { kind: "open-tab", key: "t2", leaf: {} as any, file: {} as any, score: 10, title: "Popout Tab", path: "Popout.md", lastActivatedAt: 100, isPopout: true },
      false,
      () => {},
      () => {}
    );
    const iconDivs = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-icon")
    );
    expect(iconDivs.length).toBe(1);
    expect(setIcon).toHaveBeenCalledWith(iconDivs[0], "file-edit");
  });

  it("pinned 열린 탭인 경우 오른쪽에 pin 아이콘을 렌더링해야 한다", async () => {
    const { setIcon } = await import("obsidian");
    vi.mocked(setIcon).mockClear();

    const renderer = new ResultRenderer();
    const container = createMockElement();

    const item = {
      kind: "open-tab" as const,
      key: "t1",
      leaf: {} as any,
      file: {} as any,
      score: 10,
      title: "Pinned Note",
      path: "Pinned.md",
      lastActivatedAt: 100,
      isPinned: true,
    };

    const rendered = renderer.renderItem(
      container,
      item,
      false,
      () => {},
      () => {},
      0 // Flat index zero includes a quick-open key.
    );

    const pinSpans = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-pin")
    );

    expect(pinSpans.length).toBe(1);
    expect(setIcon).toHaveBeenCalledWith(pinSpans[0], "pin");
  });

  it("note 항목에 excerpt가 있을 때 excerpt 요소를 렌더링해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    const item = {
      kind: "note" as const,
      key: "note:1",
      file: {} as any,
      score: 50,
      title: "Sample Note",
      path: "Notes/Sample Note.md",
      excerpt: "this is an excerpt sample",
      excerptMatchRanges: [{ from: 11, to: 18 }],
    };

    const rendered = renderer.renderItem(
      container,
      item,
      false,
      () => {},
      () => {}
    );

    const excerptDivs = findAll(rendered).filter((c: any) =>
      c.classList.contains("leaf-search-item-excerpt")
    );

    expect(excerptDivs.length).toBe(1);
  });

  it("겹치거나 포함되는 matchRanges가 주어져도 텍스트가 중복 생성되지 않는다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    renderer.renderHighlightedText(container, "abcdefgh", [
      { from: 0, to: 4 },
      { from: 2, to: 6 },
    ]);

    const spans = (container as any).children.filter((c: any) =>
      c.classList.contains("suggestion-highlight")
    );
    expect(spans.length).toBe(2);
    expect(spans[0].getText()).toBe("abcd");
    expect(spans[1].getText()).toBe("ef");
  });

  it("titleMatchRanges와 excerptMatchRanges가 분리되어 있을 때 각각 독립적으로 하이라이트되어야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();

    const item = {
      kind: "note" as const,
      key: "note:1",
      file: {} as any,
      score: 50,
      title: "My Long Note Title",
      path: "Notes/My Long Note Title.md",
      excerpt: "...this is matching keyword in excerpt...",
      titleMatchRanges: [{ from: 3, to: 7 }], // "Long"
      excerptMatchRanges: [{ from: 11, to: 19 }], // "matching"
    };

    const rendered = renderer.renderItem(
      container,
      item,
      false,
      () => {},
      () => {}
    );

    const titleDiv = findAll(rendered).find((c: any) =>
      c.classList.contains("leaf-search-item-title")
    );
    const titleHighlights = (titleDiv?.children || []).filter((c: any) =>
      c.classList.contains("suggestion-highlight")
    );
    expect(titleHighlights.length).toBe(1);
    expect(titleHighlights[0].getText()).toBe("Long");

    const excerptDiv = findAll(rendered).find((c: any) =>
      c.classList.contains("leaf-search-item-excerpt")
    );
    const excerptHighlights = (excerptDiv?.children || []).filter((c: any) =>
      c.classList.contains("suggestion-highlight")
    );
    expect(excerptHighlights.length).toBe(1);
    expect(excerptHighlights[0].getText()).toBe("matching");
  });

  it("renderItem 호출 시 mousemove 및 click 이벤트 리스너가 등록되어야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();
    const onHover = vi.fn();
    const onClick = vi.fn();

    const item = {
      kind: "note" as const,
      key: "note:1",
      file: {} as any,
      score: 50,
      title: "Sample Note",
      path: "Notes/Sample Note.md",
    };

    const rendered = renderer.renderItem(container, item, false, onHover, onClick);

    const calls = (rendered.addEventListener as any).mock.calls;
    const eventNames = calls.map((call: any) => call[0]);

    expect(eventNames).toContain("mousemove");
    expect(eventNames).toContain("click");
    expect(eventNames).not.toContain("mouseenter");

    // Pointer movement updates the hovered result.
    const mousemoveHandler = calls.find((call: any) => call[0] === "mousemove")?.[1];
    expect(mousemoveHandler).toBeDefined();
    mousemoveHandler();
    expect(onHover).toHaveBeenCalledTimes(1);
  });

  describe("단축키 힌트 뱃지 (Hotkey Badge)", () => {
    it("상위 1-10개 항목(flatIndex 0-9)에는 단축키 뱃지가 렌더링되어야 한다", () => {
      const renderer = new ResultRenderer();
      const container = createMockElement();

      const item = {
        kind: "note" as const,
        key: "note:1",
        file: {} as any,
        score: 50,
        title: "Sample Note",
        path: "Notes/Sample Note.md",
      };

      // Flat index 0 maps to digit 1.
      const rendered0 = renderer.renderItem(container, item, false, vi.fn(), vi.fn(), 0);
      const hotkey0 = findAll(rendered0).find((c: any) =>
        c.classList.contains("leaf-search-item-hotkey")
      );
      expect(hotkey0).toBeDefined();
      expect(hotkey0?.getText()).toMatch(/(⌘|Ctrl\+)1/);

      // Flat index 9 maps to digit 0.
      const rendered9 = renderer.renderItem(container, item, false, vi.fn(), vi.fn(), 9);
      const hotkey9 = findAll(rendered9).find((c: any) =>
        c.classList.contains("leaf-search-item-hotkey")
      );
      expect(hotkey9).toBeDefined();
      expect(hotkey9?.getText()).toMatch(/(⌘|Ctrl\+)0/);
    });

    it("11번째 이후 항목(flatIndex >= 10)에는 단축키 뱃지가 생성되지 않아야 한다", () => {
      const renderer = new ResultRenderer();
      const container = createMockElement();

      const item = {
        kind: "note" as const,
        key: "note:11",
        file: {} as any,
        score: 50,
        title: "Sample Note 11",
        path: "Notes/Sample Note 11.md",
      };

      const rendered10 = renderer.renderItem(container, item, false, vi.fn(), vi.fn(), 10);
      const hotkey10 = findAll(rendered10).find((c: any) =>
        c.classList.contains("leaf-search-item-hotkey")
      );
      expect(hotkey10).toBeUndefined();
    });
  });

  describe("섹션 헤더 카운트", () => {
    const noteItem = {
      kind: "note" as const,
      key: "note:1",
      file: {} as any,
      score: 0,
      title: "T",
      path: "T.md",
    };

    function getSectionHeader(renderedRoot: any): any {
      return findAll(renderedRoot).find((c: any) =>
        c.classList.contains("leaf-search-section-header")
      );
    }

    it("total이 있으면 헤더에 라벨 · 개수를 표시해야 한다", () => {
      const renderer = new ResultRenderer();
      const container = createMockElement();

      renderer.renderSections(
        container,
        [{ id: "notes", label: "파일", items: [noteItem], total: 37 }],
        -1,
        () => {},
        () => {}
      );

      expect(getSectionHeader(container).getText()).toBe("파일 · 37");
    });

    it("total이 50을 초과하면 50+로 표시해야 한다", () => {
      const renderer = new ResultRenderer();
      const container = createMockElement();

      renderer.renderSections(
        container,
        [{ id: "notes", label: "파일", items: [noteItem], total: 51 }],
        -1,
        () => {},
        () => {}
      );

      expect(getSectionHeader(container).getText()).toBe("파일 · 50+");
    });



    it("isRecent 섹션은 개수 대신 라벨 · 최근을 표시해야 한다", () => {
      setLocale("ko");
      const renderer = new ResultRenderer();
      const container = createMockElement();

      renderer.renderSections(
        container,
        [{ id: "notes", label: "파일", items: [noteItem], isRecent: true }],
        -1,
        () => {},
        () => {}
      );

      expect(getSectionHeader(container).getText()).toBe("파일 · 최근");
      setLocale("en");
    });

    it("total과 isRecent가 없으면 기존 라벨만 표시해야 한다", () => {
      const renderer = new ResultRenderer();
      const container = createMockElement();

      renderer.renderSections(
        container,
        [{ id: "notes", label: "파일", items: [noteItem] }],
        -1,
        () => {},
        () => {}
      );

      expect(getSectionHeader(container).getText()).toBe("파일");
    });
  });

  it("pathMatchRanges가 있으면 부모 경로를 하이라이트 렌더해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();
    const rendered = renderer.renderItem(
      container,
      { kind: "note", key: "note:1", file: {} as any, score: 10, title: "Note", path: "project/docs/Note.md", pathMatchRanges: [{ from: 0, to: 7 }] },
      false, () => {}, () => {}
    );
    const pathDiv = findAll(rendered).find((c: any) => c.classList.contains("leaf-search-item-path"));
    expect(pathDiv).toBeDefined();
    const highlights = (pathDiv?.children || []).filter((c: any) => c.classList.contains("suggestion-highlight"));
    expect(highlights.length).toBe(1);
    expect(highlights[0].getText()).toBe("project");
  });

  it("pathMatchRanges가 없으면 일반 텍스트로 렌더해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();
    const rendered = renderer.renderItem(
      container,
      { kind: "note", key: "note:1", file: {} as any, score: 10, title: "Note", path: "project/docs/Note.md" },
      false, () => {}, () => {}
    );
    const pathDiv = findAll(rendered).find((c: any) => c.classList.contains("leaf-search-item-path"));
    expect(pathDiv?.getText()).toBe("project/docs");
    const highlights = (pathDiv?.children || []).filter((c: any) => c.classList.contains("suggestion-highlight"));
    expect(highlights.length).toBe(0);
  });

  it("open-tab에서도 pathMatchRanges 하이라이트가 동작해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();
    const rendered = renderer.renderItem(
      container,
      { kind: "open-tab", key: "t1", leaf: {} as any, file: {} as any, score: 10, title: "Note", path: "project/docs/Note.md", lastActivatedAt: 1, pathMatchRanges: [{ from: 8, to: 12 }] },
      false, () => {}, () => {}
    );
    const pathDiv = findAll(rendered).find((c: any) => c.classList.contains("leaf-search-item-path"));
    const highlights = (pathDiv?.children || []).filter((c: any) => c.classList.contains("suggestion-highlight"));
    expect(highlights.length).toBe(1);
    expect(highlights[0].getText()).toBe("docs");
  });

  it("folder에서도 pathMatchRanges가 있으면 상위 폴더 경로 하이라이트가 동작해야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();
    const rendered = renderer.renderItem(
      container,
      {
        kind: "folder",
        key: "projects/obsidian/plugins",
        folder: {} as any,
        score: 10,
        title: "plugins",
        parentPath: "projects/obsidian",
        pathMatchRanges: [{ from: 9, to: 17 }],
      },
      false,
      () => {},
      () => {}
    );
    const pathDiv = findAll(rendered).find((c: any) =>
      c.classList.contains("leaf-search-item-path")
    );
    const highlights = (pathDiv?.children || []).filter((c: any) =>
      c.classList.contains("suggestion-highlight")
    );
    expect(highlights.length).toBe(1);
    expect(highlights[0].getText()).toBe("obsidian");
  });

  it("folder에서 pathMatchRanges가 없으면 상위 폴더 경로가 일반 텍스트로 렌더되어야 한다", () => {
    const renderer = new ResultRenderer();
    const container = createMockElement();
    const rendered = renderer.renderItem(
      container,
      {
        kind: "folder",
        key: "projects/obsidian/plugins",
        folder: {} as any,
        score: 10,
        title: "plugins",
        parentPath: "projects/obsidian",
      },
      false,
      () => {},
      () => {}
    );
    const pathDiv = findAll(rendered).find((c: any) =>
      c.classList.contains("leaf-search-item-path")
    );
    expect(pathDiv?.getText()).toBe("projects/obsidian");
    const highlights = (pathDiv?.children || []).filter((c: any) =>
      c.classList.contains("suggestion-highlight")
    );
    expect(highlights.length).toBe(0);
  });

  describe("ResultRenderer WAI-ARIA 접근성", () => {
    it("결과 항목에 role='option', id, aria-selected 속성이 설정되어야 한다", () => {
      const renderer = new ResultRenderer();
      const container = createMockElement();

      const sections: ResultSection<SearchResult>[] = [
        {
          id: "notes",
          label: "Notes",
          items: [
            {
              kind: "note",
              key: "note:1",
              file: {} as any,
              score: 10,
              title: "First Note",
              path: "First Note.md",
            },
            {
              kind: "note",
              key: "note:2",
              file: {} as any,
              score: 5,
              title: "Second Note",
              path: "Second Note.md",
            },
          ],
        },
      ];

      renderer.renderSections(container, sections, 0, () => {}, () => {});

      const items = findAll(container).filter((c: any) =>
        c.classList.contains("leaf-search-item")
      );

      expect(items.length).toBe(2);

      expect(items[0].getAttribute("role")).toBe("option");
      expect(items[0].getAttribute("id")).toBe("leaf-search-item-0");
      expect(items[0].getAttribute("aria-selected")).toBe("true");

      expect(items[1].getAttribute("role")).toBe("option");
      expect(items[1].getAttribute("id")).toBe("leaf-search-item-1");
      expect(items[1].getAttribute("aria-selected")).toBe("false");
    });
  });
});

