import { type App, PluginSettingTab, Setting } from "obsidian";
import { setLocale, t } from "../i18n/i18n";
import type { LanguageSetting } from "../i18n/i18nTypes";
import type { LeafSearchSettings, SearchMode } from "./settingsTypes";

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

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName(t("settings.language.name"))
      .setDesc(t("settings.language.desc"))
      .addDropdown((dropdown) => {
        dropdown
          .addOption("auto", t("settings.language.options.auto"))
          .addOption("en", t("settings.language.options.en"))
          .addOption("ko", t("settings.language.options.ko"))
          .setValue(this.plugin.settings.language)
          .onChange(async (value) => {
            const lang = value as LanguageSetting;
            this.plugin.settings.language = lang;
            setLocale(lang);
            await this.plugin.saveSettings();
            this.display();
          });
      });

    new Setting(containerEl)
      .setName(t("settings.defaultSearchMode.name"))
      .setDesc(t("settings.defaultSearchMode.desc"))
      .addDropdown((dropdown) => {
        dropdown
          .addOption("unified", t("settings.defaultSearchMode.options.unified"))
          .addOption("folder", t("settings.defaultSearchMode.options.folder"))
          .setValue(this.plugin.settings.defaultSearchMode)
          .onChange(async (value) => {
            this.plugin.settings.defaultSearchMode = value as SearchMode;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName(t("settings.revealInExplorerOnOpen.name"))
      .setDesc(t("settings.revealInExplorerOnOpen.desc"))
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.revealInExplorerOnOpen)
          .onChange(async (value) => {
            this.plugin.settings.revealInExplorerOnOpen = value;
            await this.plugin.saveSettings();
          });
      });
  }
}
