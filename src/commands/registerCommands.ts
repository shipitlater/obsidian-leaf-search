import { Notice, type Plugin } from "obsidian";
import { t } from "../i18n/i18n";
import { SearchModal } from "../modal/SearchModal";
import type { ExplorerRevealAdapter } from "../navigation/ExplorerRevealAdapter";
import type { NavigationService } from "../navigation/NavigationService";
import {
  reportNavigationFailure,
  reportRevealFailure,
} from "../navigation/revealFailure";
import type { SearchCoordinator } from "../search/SearchCoordinator";
import type { LeafSearchSettings, SearchMode } from "../settings/settingsTypes";

interface CommandContextPlugin extends Plugin {
  settings: LeafSearchSettings;
  searchCoordinator: SearchCoordinator;
  explorerRevealAdapter: ExplorerRevealAdapter;
  navigationService: NavigationService;
  activeModal: SearchModal | null;
}

/** Registers the commands that open search modes or reveal the active file. */
export function registerCommands(plugin: CommandContextPlugin): void {
  const openSearchModal = (mode: SearchMode | "tabs"): void => {
    plugin.activeModal?.close();

    const modal = new SearchModal(
      plugin.app,
      mode,
      plugin.searchCoordinator,
      plugin.explorerRevealAdapter,
      plugin.navigationService,
      () => {
        if (plugin.activeModal === modal) {
          plugin.activeModal = null;
        }
      },
      plugin.settings
    );
    plugin.activeModal = modal;
    modal.open();
  };

  // Open the mode selected in the plugin settings.
  plugin.addCommand({
    id: "open",
    name: t("commands.open"),
    callback: () => {
      openSearchModal(plugin.settings.defaultSearchMode);
    },
  });

  // Open the other primary mode without changing the saved default.
  plugin.addCommand({
    id: "open-alternate-mode",
    name: t("commands.openAlternate"),
    callback: () => {
      const mode: SearchMode =
        plugin.settings.defaultSearchMode === "unified" ? "folder" : "unified";
      openSearchModal(mode);
    },
  });

  // Open the dedicated tab switcher.
  plugin.addCommand({
    id: "switch-tab",
    name: t("commands.switchTab"),
    callback: () => {
      openSearchModal("tabs");
    },
  });

  // Reveal the active file independently of the search modal.
  plugin.addCommand({
    id: "reveal-active-file-center",
    name: t("commands.revealActiveFile"),
    callback: () => {
      const activeFile = plugin.app.workspace.getActiveFile();
      if (!activeFile) {
        new Notice(t("notices.noActiveFile"));
        return;
      }

      void plugin.explorerRevealAdapter
        .revealFile(activeFile)
        .then((result) => {
          if (result.cancelled || result.revealed) {
            return;
          }
          reportRevealFailure(
            result,
            t("notices.fileNotFound", { file: activeFile.basename })
          );
        })
        .catch((error: unknown) => {
          reportNavigationFailure(error);
        });
    },
  });
}
