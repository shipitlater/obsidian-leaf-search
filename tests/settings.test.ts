import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "../src/i18n/i18n";
import { ko } from "../src/i18n/locales/ko";
import { LeafSearchSettingTab, type LeafSearchPluginInterface } from "../src/settings/LeafSearchSettingTab";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type LeafSearchSettings,
} from "../src/settings/settingsTypes";

interface MockSettingInstance {
  name: string;
  desc: string;
  options: Record<string, string>;
  dropdownChange?: (value: string) => void | Promise<void>;
  toggleChange?: (value: boolean) => void | Promise<void>;
}

vi.mock("obsidian", () => {
  const createMockElement = (): any => {
    const children: any[] = [];
    const el: any = {
      empty: vi.fn(() => {
        children.length = 0;
      }),
      children,
      appendChild: vi.fn((child: any) => children.push(child)),
    };
    return el;
  };

  class MockPluginSettingTab {
    app: any;
    plugin: any;
    containerEl: any;

    constructor(app: any, plugin: any) {
      this.app = app;
      this.plugin = plugin;
      this.containerEl = createMockElement();
    }

    display() {}
    hide() {}
  }

  const settingInstances: MockSettingInstance[] = [];

  class MockSetting {
    containerEl: any;
    name = "";
    desc = "";
    options: Record<string, string> = {};
    dropdownChange?: (value: string) => void | Promise<void>;
    toggleChange?: (value: boolean) => void | Promise<void>;

    constructor(containerEl: any) {
      this.containerEl = containerEl;
      settingInstances.push(this);
    }

    setName(name: string) {
      this.name = name;
      return this;
    }

    setDesc(desc: string) {
      this.desc = desc;
      return this;
    }

    addDropdown(cb: any) {
      const dropdown = {
        addOption: (val: string, display: string) => {
          this.options[val] = display;
          return dropdown;
        },
        setValue: (_val: string) => {
          return dropdown;
        },
        onChange: (handler: (value: string) => void | Promise<void>) => {
          this.dropdownChange = handler;
          return dropdown;
        },
      };

      cb(dropdown);
      return this;
    }

    addToggle(cb: any) {
      const toggle = {
        setValue: (_val: boolean) => {
          return toggle;
        },
        onChange: (handler: (value: boolean) => void | Promise<void>) => {
          this.toggleChange = handler;
          return toggle;
        },
      };

      cb(toggle);
      return this;
    }
  }

  return {
    PluginSettingTab: MockPluginSettingTab,
    Setting: MockSetting,
    __settingInstances: settingInstances,
  };
});

const getSettingInstances = async (): Promise<MockSettingInstance[]> => {
  const mod = (await import("obsidian")) as unknown as {
    __settingInstances: MockSettingInstance[];
  };
  return mod.__settingInstances;
};

describe("LeafSearchSettings", () => {
  beforeEach(async () => {
    setLocale("en");
    const instances = await getSettingInstances();
    instances.length = 0;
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

  it("display는 언어, 검색 모드, 토글 설정을 렌더링해야 한다", async () => {
    const fakePlugin = createFakePlugin();
    new LeafSearchSettingTab({} as never, fakePlugin).display();

    const instances = await getSettingInstances();
    expect(instances.map((s) => s.name)).toEqual([
      t("settings.language.name"),
      t("settings.defaultSearchMode.name"),
      t("settings.revealInExplorerOnOpen.name"),
    ]);
    expect(instances[0]?.options).toHaveProperty("auto");
    expect(instances[0]?.options).toHaveProperty("en");
    expect(instances[0]?.options).toHaveProperty("ko");
    expect(instances[1]?.options).toHaveProperty("unified");
    expect(instances[1]?.options).toHaveProperty("folder");
  });

  it("언어 드롭다운 변경 시 설정 반영, 로케일 적용, 저장 및 재렌더링을 수행해야 한다", async () => {
    const { fakePlugin, saves } = createFakePluginWithSaves();
    const tab = new LeafSearchSettingTab({} as never, fakePlugin);
    tab.display();

    let instances = await getSettingInstances();
    const languageDropdown = instances[0]!;
    expect(languageDropdown.name).toBe(t("settings.language.name"));

    await languageDropdown.dropdownChange!("ko");

    expect(fakePlugin.settings.language).toBe("ko");
    expect(saves.length).toBe(1);
    expect(t("commands.open")).toBe(ko.commands.open);

    instances = await getSettingInstances();
    expect(instances.length).toBe(6);
  });

  it("검색 모드와 토글 변경 시 설정 반영 후 저장해야 한다", async () => {
    const { fakePlugin, saves } = createFakePluginWithSaves();
    new LeafSearchSettingTab({} as never, fakePlugin).display();

    const instances = await getSettingInstances();

    await instances[1]!.dropdownChange!("folder");
    expect(fakePlugin.settings.defaultSearchMode).toBe("folder");
    expect(saves.length).toBe(1);

    await instances[2]!.toggleChange!(true);
    expect(fakePlugin.settings.revealInExplorerOnOpen).toBe(true);
    expect(saves.length).toBe(2);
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
