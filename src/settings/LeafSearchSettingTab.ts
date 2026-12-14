import { type App, PluginSettingTab, type SettingDefinitionItem } from "obsidian";
import { setLocale, t } from "../i18n/i18n";
import { normalizeSettings, type LeafSearchSettings } from "./settingsTypes";

export interface LeafSearchPluginInterface {
  settings: LeafSearchSettings;
  saveSettings(): Promise<void>;
}

/** Renders and persists the user-facing LeafSearch settings. */
export class LeafSearchSettingTab extends PluginSettingTab {
  plugin: LeafSearchPluginInterface;

  constructor(app: App, plugin: LeafSearchPluginInterface) {
    super(app, plugin as unknown as import("obsidian").Plugin);
    this.plugin = plugin;
  }

  override getSettingDefinitions(): SettingDefinitionItem<keyof LeafSearchSettings>[] {
    return [
      {
        name: t("settings.language.name"),
        desc: t("settings.language.desc"),
        control: {
          type: "dropdown",
          key: "language",
          options: {
            auto: t("settings.language.options.auto"),
            en: t("settings.language.options.en"),
            ko: t("settings.language.options.ko"),
          },
        },
      },
      {
        name: t("settings.defaultSearchMode.name"),
        desc: t("settings.defaultSearchMode.desc"),
        control: {
          type: "dropdown",
          key: "defaultSearchMode",
          options: {
            unified: t("settings.defaultSearchMode.options.unified"),
            folder: t("settings.defaultSearchMode.options.folder"),
          },
        },
      },
      {
        name: t("settings.revealInExplorerOnOpen.name"),
        desc: t("settings.revealInExplorerOnOpen.desc"),
        control: {
          type: "toggle",
          key: "revealInExplorerOnOpen",
        },
      },
    ];
  }

  /** Persists a changed setting and redraws the tab when its language changes. */
  override async setControlValue(key: string, value: unknown): Promise<void> {
    const { settings } = this.plugin;
    Object.assign(settings, normalizeSettings({ ...settings, [key]: value }));

    if (key === "language") {
      setLocale(settings.language);
    }
    await this.plugin.saveSettings();
    if (key === "language") {
      this.update();
    }
  }
}
