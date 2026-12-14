import { t } from "../i18n/i18n";
import { getPlatformModifiers } from "../utils/platform";
import type { SearchMode } from "./modalTypes";

/** Renders platform-specific keyboard shortcuts into the modal footer element. */
export function renderModalFooter(footerEl: HTMLElement, mode: SearchMode): void {
  footerEl.empty();

  const { mod, alt } = getPlatformModifiers();

  const shortcuts: Array<{ key: string; desc: string }> = [
    { key: "↵", desc: t("modal.footer.open") },
    { key: `${mod} 1-0`, desc: t("modal.footer.quickOpen") },
  ];

  if (mode === "folder") {
    shortcuts.push(
      { key: "Tab", desc: t("modal.footer.switchMode") },
      { key: `${alt} ↑↓`, desc: t("modal.footer.history") },
      { key: "esc", desc: t("modal.footer.close") }
    );
  } else {
    if (mode !== "tabs") {
      shortcuts.push({ key: "Tab", desc: t("modal.footer.switchMode") });
    }

    shortcuts.push(
      { key: `${mod} ↵`, desc: t("modal.footer.newTab") },
      { key: "⇧ ↵", desc: t("modal.footer.reveal") },
      { key: `${alt} ↑↓`, desc: t("modal.footer.history") },
      { key: "esc", desc: t("modal.footer.close") }
    );
  }

  for (const item of shortcuts) {
    const itemEl = footerEl.createSpan({
      cls: "leaf-search-footer-item",
    });
    const kbdEl = itemEl.createSpan({ cls: "leaf-search-footer-key" });
    kbdEl.setText(item.key);
    const descEl = itemEl.createSpan({ cls: "leaf-search-footer-desc" });
    descEl.setText(item.desc);
  }
}
