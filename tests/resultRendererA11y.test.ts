import { describe, expect, it, vi } from "vitest";
import { ResultRenderer } from "../src/modal/ResultRenderer";
import type { ResultSection, SearchResult } from "../src/modal/modalTypes";

vi.mock("obsidian", () => ({
  setIcon: vi.fn(),
}));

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

    function findAll(el: any): any[] {
      return [el, ...(el.children || []).flatMap(findAll)];
    }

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
