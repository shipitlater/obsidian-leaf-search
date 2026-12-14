import { vi } from "vitest";

/**
 * Shared DOM element test double for modal tests.
 */
export function createMockElement(): any {
  const attributes = new Map<string, string>();
  const mockWindow = {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const el: any = {
    ownerDocument: {
      defaultView: mockWindow,
    },
    addClass: vi.fn(),
    removeClass: vi.fn(),
    empty: vi.fn(),
    setText: vi.fn(),
    style: {},
    toggle: vi.fn((show: boolean) => {
      el.style.display = show ? "" : "none";
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    focus: vi.fn(),
    blur: vi.fn(),
    remove: vi.fn(),
    select: vi.fn(),
    setSelectionRange: vi.fn(),
    scrollIntoView: vi.fn(),
    setAttribute: vi.fn((k: string, v: string) => attributes.set(k, v)),
    getAttribute: vi.fn((k: string) => attributes.get(k) ?? null),
    removeAttribute: vi.fn((k: string) => attributes.delete(k)),
    createDiv: vi.fn().mockImplementation((options?: { cls?: string; attr?: Record<string, string> }) => {
      const child = createMockElement();
      if (options?.cls) child.addClass(options.cls);
      if (options?.attr) {
        Object.entries(options.attr).forEach(([k, v]) => child.setAttribute(k, v));
      }
      return child;
    }),
    createEl: vi.fn().mockImplementation((_tag: string, options?: { cls?: string; attr?: Record<string, string> }) => {
      const child = createMockElement();
      if (options?.cls) child.addClass(options.cls);
      if (options?.attr) {
        Object.entries(options.attr).forEach(([k, v]) => child.setAttribute(k, v));
      }
      return child;
    }),
    createSpan: vi.fn().mockImplementation((options?: { cls?: string; attr?: Record<string, string> }) => {
      const child = createMockElement();
      if (options?.cls) child.addClass(options.cls);
      if (options?.attr) {
        Object.entries(options.attr).forEach(([k, v]) => child.setAttribute(k, v));
      }
      return child;
    }),
    querySelectorAll: vi.fn().mockReturnValue([]),
  };
  return el;
}

/**
 * Test double for Obsidian's base Modal class.
 * close() invokes the onClose lifecycle hook.
 */
export class MockModal {
  app: any;
  containerEl: any;
  modalEl: any;
  contentEl: any;

  constructor(app: any) {
    this.app = app;
    this.containerEl = createMockElement();
    this.modalEl = createMockElement();
    this.contentEl = createMockElement();
  }

  open() {}
  close() {
    (this as any).onClose?.();
  }
}

/** Deterministic public frontmatter API behavior shared by index tests. */
export function createFrontmatterApiTestDouble() {
  return {
    parseFrontMatterEntry: vi.fn(
      (frontmatter: unknown, key: string | RegExp): unknown | null => {
        if (typeof frontmatter !== "object" || frontmatter === null) {
          return null;
        }

        const entries = Object.entries(frontmatter);
        if (typeof key === "string") {
          return entries.find(([entryKey]) => entryKey === key)?.[1] ?? null;
        }
        return entries.find(([entryKey]) => key.test(entryKey))?.[1] ?? null;
      }
    ),
    parseFrontMatterAliases: vi.fn((frontmatter: unknown): string[] | null => {
      if (typeof frontmatter !== "object" || frontmatter === null) {
        return null;
      }

      const record = frontmatter as Record<string, unknown>;
      const value = record.aliases ?? record.alias;
      if (typeof value === "string") {
        return [value];
      }
      if (Array.isArray(value)) {
        return value.filter((entry): entry is string => typeof entry === "string");
      }
      return null;
    }),
    getFrontMatterInfo: vi.fn((content: string) => {
      const opening = content.match(/^---(?:\r?\n|$)/);
      if (!opening) {
        return { exists: false, frontmatter: "", from: 0, to: 0, contentStart: 0 };
      }

      const start = opening[0].length;
      const closing = content.slice(start).match(/(?:^|\r?\n)---(?:\r?\n|$)/);
      if (!closing || closing.index === undefined) {
        throw new Error("frontmatter 닫기 구분자를 찾을 수 없습니다");
      }

      const contentStart = start + closing.index + closing[0].length;
      return {
        exists: true,
        frontmatter: content.slice(start, start + closing.index),
        from: start,
        to: start + closing.index,
        contentStart,
      };
    }),
  };
}

export const desktopPlatformDefaults = {
  isDesktop: true,
  isMobile: false,
  isDesktopApp: true,
  isMobileApp: false,
  isIosApp: false,
  isAndroidApp: false,
  isPhone: false,
  isTablet: false,
  isMacOS: false,
} as const;

/**
 * Returns the shared test double for the obsidian module.
 */
export function createObsidianModule() {
  return {
    Modal: MockModal,
    Platform: { ...desktopPlatformDefaults },
    setIcon: vi.fn(),
    Notice: vi.fn(),
    getLanguage: vi.fn(() => "en"),
    ...createFrontmatterApiTestDouble(),
  };
}
