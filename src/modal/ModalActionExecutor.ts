import { t } from "../i18n/i18n";
import type { ExplorerRevealAdapter } from "../navigation/ExplorerRevealAdapter";
import type { NavigationService } from "../navigation/NavigationService";
import {
  reportNavigationFailure,
  reportRevealFailure,
} from "../navigation/revealFailure";
import type { LeafSearchSettings } from "../settings/settingsTypes";
import type { SearchResult } from "./modalTypes";

export interface ModalActionExecutorOptions {
  isNewTab?: boolean;
  isShift?: boolean;
}

/** Executes actions (navigation, reveal in explorer, open in new tab) for selected search results. */
export class ModalActionExecutor {
  constructor(
    private navigationService: NavigationService,
    private explorerRevealAdapter: ExplorerRevealAdapter,
    private settings?: LeafSearchSettings
  ) {}

  async execute(
    selectedItem: SearchResult,
    options?: ModalActionExecutorOptions
  ): Promise<void> {
    try {
      const isShift = options?.isShift === true;
      const isNewTab = options?.isNewTab === true;

      if (selectedItem.kind === "folder") {
        const result = await this.explorerRevealAdapter.revealFolder(
          selectedItem.folder
        );
        if (result.cancelled) {
          return;
        }
        if (!result.revealed) {
          reportRevealFailure(
            result,
            t("notices.folderNotFound", { folder: selectedItem.title })
          );
        }
        return;
      }

      if (isShift) {
        // Shift+Enter reveals the file and keeps focus in File Explorer.
        const result = await this.explorerRevealAdapter.revealFile(
          selectedItem.file,
          { focusTarget: true }
        );
        if (result.cancelled) {
          return;
        }
        if (!result.revealed) {
          reportRevealFailure(
            result,
            t("notices.fileNotFound", { file: selectedItem.title })
          );
        }
        return;
      }

      if (isNewTab) {
        // Cmd/Ctrl+Enter always opens a new tab, even for an existing open file.
        await this.navigationService.openNote(selectedItem.file, "tab");
      } else if (selectedItem.kind === "open-tab") {
        await this.navigationService.activateOpenTab(selectedItem);
      } else if (selectedItem.kind === "note") {
        await this.navigationService.openNote(selectedItem.file);
      }

      // Optional reveal runs in the background so editor focus stays unchanged.
      if (this.settings?.revealInExplorerOnOpen) {
        void this.explorerRevealAdapter
          .revealFile(selectedItem.file, { focusTarget: false })
          .then((result) => {
            if (result.cancelled) {
              return;
            }
            if (!result.revealed) {
              reportRevealFailure(
                result,
                t("notices.fileNotFound", { file: selectedItem.title })
              );
            }
          })
          .catch((error: unknown) => {
            reportNavigationFailure(error);
          });
      }
    } catch (error) {
      reportNavigationFailure(error);
    }
  }
}
