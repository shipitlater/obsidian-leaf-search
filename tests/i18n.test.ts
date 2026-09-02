import { beforeEach, describe, expect, it } from "vitest";
import {
  detectObsidianLocale,
  getEffectiveLocale,
  initI18n,
  setLocale,
  t,
} from "../src/i18n/i18n";
import { en } from "../src/i18n/locales/en";
import { ko } from "../src/i18n/locales/ko";

describe("i18n Engine", () => {
  beforeEach(() => {
    // Reset the locale shared by the module.
    setLocale("en");
  });

  describe("Schema and Locales Integrity", () => {
    function getLeafEntries(
      obj: Record<string, unknown>,
      prefix = ""
    ): Array<{ key: string; value: unknown }> {
      const entries: Array<{ key: string; value: unknown }> = [];
      for (const [k, v] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}.${k}` : k;
        if (typeof v === "object" && v !== null) {
          entries.push(...getLeafEntries(v as Record<string, unknown>, fullKey));
        } else {
          entries.push({ key: fullKey, value: v });
        }
      }
      return entries;
    }

    it("en and ko locales have identical key sets and non-empty strings", () => {
      const enEntries = getLeafEntries(en as unknown as Record<string, unknown>);
      const koEntries = getLeafEntries(ko as unknown as Record<string, unknown>);

      const enKeys = enEntries.map((e) => e.key).sort();
      const koKeys = koEntries.map((e) => e.key).sort();

      expect(koKeys).toEqual(enKeys);

      for (const entry of enEntries) {
        expect(typeof entry.value).toBe("string");
        expect((entry.value as string).trim().length).toBeGreaterThan(0);
      }

      for (const entry of koEntries) {
        expect(typeof entry.value).toBe("string");
        expect((entry.value as string).trim().length).toBeGreaterThan(0);
      }
    });
  });

  describe("Translation function t()", () => {
    it("returns correct translation in English", () => {
      setLocale("en");
      expect(t("commands.open")).toBe("Open");
      expect(t("commands.switchTab")).toBe("Switch tab");
      expect(t("modal.footer.quickOpen")).toBe("Quick open");
      expect(t("modal.footer.switchMode")).toBe("Switch Mode");
      expect(t("modal.footer.reveal")).toBe("Reveal in Explorer");
      expect(t("sections.files")).toBe("Files");
      expect(t("sections.folders")).toBe("Folders");
      expect(t("sections.openTabs")).toBe("Open Tabs");
      expect(t("sections.recent")).toBe("Recent");
    });

    it("returns correct translation in Korean", () => {
      setLocale("ko");
      expect(t("commands.open")).toBe("열기");
      expect(t("commands.switchTab")).toBe("탭 전환");
      expect(t("modal.footer.quickOpen")).toBe("빠른 열기");
      expect(t("modal.footer.switchMode")).toBe("모드 전환");
      expect(t("modal.footer.reveal")).toBe("탐색기 보기");
      expect(t("sections.files")).toBe("파일");
      expect(t("sections.folders")).toBe("폴더");
      expect(t("sections.openTabs")).toBe("열린 탭");
      expect(t("sections.recent")).toBe("최근");
    });

    it("interpolates parameters correctly", () => {
      setLocale("en");
      expect(t("notices.fileNotFound", { file: "test.md" })).toBe(
        "File not found: test.md"
      );
      expect(t("notices.folderNotFound", { folder: "Projects" })).toBe(
        "Folder not found: Projects"
      );
      expect(t("notices.revealFailed", { reason: "Timeout" })).toBe(
        "File Explorer reveal failed: Timeout"
      );

      setLocale("ko");
      expect(t("notices.fileNotFound", { file: "test.md" })).toBe(
        "파일을 찾을 수 없습니다: test.md"
      );
      expect(t("notices.folderNotFound", { folder: "Projects" })).toBe(
        "폴더를 찾을 수 없습니다: Projects"
      );
      expect(t("notices.revealFailed", { reason: "시간 초과" })).toBe(
        "File Explorer reveal 실패: 시간 초과"
      );
    });

    it("존재하지 않는 키는 그대로 반환한다", () => {
      setLocale("ko");
      // @ts-expect-error Deliberately pass an unknown key.
      expect(t("non.existent.key")).toBe("non.existent.key");
    });
  });

  describe("Locale Detection & Resolution", () => {
    it("resolves direct 'en' and 'ko' settings", () => {
      expect(getEffectiveLocale("en")).toBe("en");
      expect(getEffectiveLocale("ko")).toBe("ko");
    });

    it("detects Korean from localStorage if set", () => {
      const originalStorage = globalThis.window?.localStorage;
      const mockStorage = {
        getItem: (k: string) => (k === "language" ? "ko" : null),
      };
      // @ts-expect-error mock localStorage
      globalThis.window = { localStorage: mockStorage };

      expect(detectObsidianLocale()).toBe("ko");
      expect(getEffectiveLocale("auto")).toBe("ko");

      // @ts-expect-error restore
      globalThis.window = { localStorage: originalStorage };
    });

    it("detects English when Obsidian language is not ko", () => {
      const mockStorage = {
        getItem: (k: string) => (k === "language" ? "ja" : null),
      };
      // @ts-expect-error mock localStorage
      globalThis.window = { localStorage: mockStorage };

      expect(detectObsidianLocale()).toBe("en");
      expect(getEffectiveLocale("auto")).toBe("en");
    });

    it("initI18n sets the current locale properly", () => {
      initI18n("ko");
      expect(t("commands.open")).toBe(ko.commands.open);

      initI18n("en");
      expect(t("commands.open")).toBe(en.commands.open);
    });
  });
});
