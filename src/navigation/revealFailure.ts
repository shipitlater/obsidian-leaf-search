import { Notice } from "obsidian";
import { t } from "../i18n/i18n";
import type { ExplorerRevealResult } from "./explorerInternalTypes";

/** Reports an expected reveal failure to both the console and the user. */
export function reportRevealFailure(
  result: ExplorerRevealResult,
  notice: string
): void {
  console.warn(
    `[leaf-search] ${t("notices.revealFailed", { reason: result.reason ?? "Unknown reason" })}`
  );
  new Notice(notice);
}

/** Reports an unexpected navigation error to both the console and the user. */
export function reportNavigationFailure(error: unknown): void {
  console.error(`[leaf-search] ${t("notices.navigationFailed")}`, error);
  new Notice(t("notices.navigationFailed"));
}
