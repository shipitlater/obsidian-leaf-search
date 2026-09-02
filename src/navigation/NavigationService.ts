import { type App, type MarkdownView, Notice, type TFile, type WorkspaceLeaf } from "obsidian";
import { t } from "../i18n/i18n";
import type { OpenTabService } from "../search/OpenTabService";
import type { OpenTabResult } from "../search/searchTypes";

function isMarkdownView(view: unknown): view is MarkdownView {
  return (
    typeof view === "object" &&
    view !== null &&
    "getViewType" in view &&
    typeof (view as { getViewType: unknown }).getViewType === "function" &&
    (view as { getViewType: () => string }).getViewType() === "markdown" &&
    "editor" in view &&
    typeof (view as { editor: { focus?: unknown } }).editor?.focus === "function"
  );
}

function hasFocusMethod(obj: unknown): obj is { focus: () => void } {
  return (
    typeof obj === "object" &&
    obj !== null &&
    "focus" in obj &&
    typeof (obj as { focus: unknown }).focus === "function"
  );
}

function hasSetEphemeralState(obj: unknown): obj is { setEphemeralState: (state: unknown) => void } {
  return (
    typeof obj === "object" &&
    obj !== null &&
    "setEphemeralState" in obj &&
    typeof (obj as { setEphemeralState: unknown }).setEphemeralState === "function"
  );
}

/** Opens notes or activates existing leaves while preserving editor focus. */
export class NavigationService {
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private isDisposed = false;

  constructor(
    private app: App,
    private openTabService: OpenTabService
  ) {}

  /** Focuses a leaf immediately and once more after modal cleanup settles. */
  private focusLeaf(leaf: WorkspaceLeaf): void {
    if (this.isDisposed) {
      return;
    }

    this.clearFocusTimer();
    const doFocus = () => {
      if (this.isDisposed) {
        return;
      }
      try {
        this.app.workspace.setActiveLeaf(leaf, { focus: true });

        if (hasSetEphemeralState(leaf)) {
          leaf.setEphemeralState({ focus: true });
        }

        const view: unknown = leaf.view;
        if (isMarkdownView(view)) {
          view.editor.focus();
        } else if (hasFocusMethod(view)) {
          view.focus();
        }
      } catch {
        // Focus is best effort because the leaf may disappear during modal cleanup.
      }
    };

    doFocus();
    if (typeof setTimeout === "function") {
      this.focusTimer = setTimeout(() => {
        this.focusTimer = null;
        doFocus();
      }, 30);
    }
  }

  private clearFocusTimer(): void {
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
  }

  /** Activates an open tab, or opens its file when the original leaf is stale. */
  async activateOpenTab(result: OpenTabResult): Promise<void> {
    if (this.isDisposed) {
      return;
    }

    const { leaf, file } = result;

    if (!this.openTabService.isLeafAlive(this.app.workspace, leaf, file, this.app.vault)) {
      await this.openNote(file);
      return;
    }

    if (typeof this.app.workspace.revealLeaf === "function") {
      try {
        await this.app.workspace.revealLeaf(leaf);
      } catch {
        // Continue with direct focus when the optional reveal step fails.
      }
    }

    if (this.isDisposed) {
      return;
    }

    this.focusLeaf(leaf);
  }

  /** Opens a note in the requested leaf mode and restores editor focus. */
  async openNote(
    file: TFile,
    newLeaf: boolean | "tab" = false
  ): Promise<void> {
    if (this.isDisposed) {
      return;
    }

    if (!file || !this.app.vault.getAbstractFileByPath(file.path)) {
      new Notice(
        t("notices.fileNotFound", {
          file: file?.basename ?? file?.name ?? "unknown",
        })
      );
      return;
    }

    const leaf = this.app.workspace.getLeaf(newLeaf);
    try {
      await leaf.openFile(file);
      if (!this.isDisposed) {
        this.focusLeaf(leaf);
      }
    } catch (error) {
      if (this.isDisposed) {
        return;
      }
      console.error(
        `[leaf-search] ${t("notices.openFailed", { file: file.basename })}`,
        error
      );
      new Notice(t("notices.openFailed", { file: file.basename }));
    }
  }

  dispose(): void {
    if (this.isDisposed) {
      return;
    }

    this.isDisposed = true;
    this.clearFocusTimer();
  }
}
