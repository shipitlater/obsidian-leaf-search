import { t } from "../i18n/i18n";
import { isMobile } from "../utils/platform";
import type { ModalStatus, SearchMode } from "./modalTypes";

/** Renders status, indexing progress, empty state, and idle hints into the status element. */
export function renderModalStatus(
  statusEl: HTMLElement,
  status: ModalStatus,
  mode: SearchMode
): void {
  statusEl.empty();

  if (status === "failed") {
    statusEl.setText(t("modal.status.failed"));
    statusEl.style.display = "block";
  } else if (status === "indexing") {
    statusEl.setText(t("modal.status.indexing"));
    statusEl.style.display = "block";
  } else if (status === "empty") {
    if (mode === "tabs") {
      statusEl.setText(t("modal.status.emptyTabs"));
    } else if (mode === "unified") {
      statusEl.setText(t("modal.status.emptyUnified"));
    } else {
      statusEl.setText(t("modal.status.emptyFolders"));
    }
    statusEl.style.display = "block";
  } else if (status === "idle") {
    if (mode === "tabs") {
      statusEl.setText(t("modal.status.idleTabs"));
    } else if (mode === "unified") {
      statusEl.setText(
        isMobile() ? t("modal.status.idleUnifiedMobile") : t("modal.status.idleUnified")
      );
    } else {
      statusEl.setText(
        isMobile() ? t("modal.status.idleFoldersMobile") : t("modal.status.idleFolders")
      );
    }
    statusEl.style.display = "block";
  } else {
    statusEl.style.display = "none";
  }
}
