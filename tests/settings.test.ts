import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "../src/i18n/i18n";
import { ko } from "../src/i18n/locales/ko";
import { LeafSearchSettingTab, type LeafSearchPluginInterface } from "../src/settings/LeafSearchSettingTab";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type LeafSearchSettings,
} from "../src/settings/settingsTypes";

vi.mock("obsidian", () => {
  class MockPluginSettingTab {
    update = vi.fn();
  }

  return {
    PluginSettingTab: MockPluginSettingTab,
    getLanguage: () => "en",
  };
});

describe("LeafSearchSettings", () => {
  beforeEach(() => {
    setLocale("en");
  });

  it("기본 설정값이 올바르게 지정되어 있어야 한다", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      language: "auto",
      defaultSearchMode: "unified",
      revealInExplorerOnOpen: false,
    });
  });

  it("null과 객체가 아닌 저장값은 전체 기본값으로 복구해야 한다", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings("invalid")).toEqual(DEFAULT_SETTINGS);
  });

  it("부분 설정은 유효한 필드만 유지하고 누락된 필드는 기본값으로 채워야 한다", () => {
    expect(normalizeSettings({ language: "ko" })).toEqual({
      language: "ko",
      defaultSearchMode: "unified",
      revealInExplorerOnOpen: false,
    });
  });

  it("unknown key와 잘못된 문자열 및 Boolean을 제거하고 필드별 기본값으로 복구해야 한다", () => {
    expect(
      normalizeSettings({
        language: "jp",
        defaultSearchMode: "tabs",
        revealInExplorerOnOpen: "true",
        unknownKey: "ignored",
      })
    ).toEqual(DEFAULT_SETTINGS);
  });

  it("저장되는 모든 설정을 설정 탭에서 바꿀 수 있어야 한다", () => {
    const tab = new LeafSearchSettingTab({} as never, createFakePlugin());

    const keys = tab
      .getSettingDefinitions()
      .map((item) => ("control" in item ? item.control?.key : undefined));

    expect(keys.sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it("언어 변경 시 설정 반영, 로케일 적용, 저장 및 재렌더링을 수행해야 한다", async () => {
    const { fakePlugin, saves } = createFakePluginWithSaves();
    const tab = new LeafSearchSettingTab({} as never, fakePlugin);

    await tab.setControlValue("language", "ko");

    expect(fakePlugin.settings.language).toBe("ko");
    expect(saves.length).toBe(1);
    expect(t("commands.open")).toBe(ko.commands.open);
    expect(tab.update).toHaveBeenCalledOnce();
  });

  it("검색 모드와 토글 변경 시 설정 반영 후 저장해야 한다", async () => {
    const { fakePlugin, saves } = createFakePluginWithSaves();
    const tab = new LeafSearchSettingTab({} as never, fakePlugin);

    await tab.setControlValue("defaultSearchMode", "folder");
    expect(saves.at(-1)?.defaultSearchMode).toBe("folder");

    await tab.setControlValue("revealInExplorerOnOpen", true);
    expect(saves.at(-1)).toEqual({
      language: "en",
      defaultSearchMode: "folder",
      revealInExplorerOnOpen: true,
    });
  });
});

function createFakePlugin(): LeafSearchPluginInterface {
  return {
    settings: {
      language: "en",
      defaultSearchMode: "unified",
      revealInExplorerOnOpen: false,
    },
    saveSettings: async () => {},
  };
}

function createFakePluginWithSaves(): {
  fakePlugin: LeafSearchPluginInterface;
  saves: LeafSearchSettings[];
} {
  const saves: LeafSearchSettings[] = [];
  const base = createFakePlugin();
  const fakePlugin: LeafSearchPluginInterface = {
    settings: base.settings,
    saveSettings: async () => {
      saves.push({ ...base.settings });
    },
  };
  return { fakePlugin, saves };
}
