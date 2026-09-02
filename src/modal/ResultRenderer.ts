import { setIcon } from "obsidian";
import { t } from "../i18n/i18n";
import type { MatchRange } from "../search/searchTypes";
import { isMacPlatform } from "../utils/platform";
import type { ResultSection, SearchResult } from "./modalTypes";

const MAX_SECTION_COUNT = 50;

/** Renders grouped search results, highlights, icons, and selection state. */
export class ResultRenderer {
  /** Appends plain and highlighted spans for the supplied match ranges. */
  renderHighlightedText(
    containerEl: HTMLElement,
    text: string,
    matchRanges?: MatchRange[]
  ): void {
    if (!matchRanges || matchRanges.length === 0) {
      containerEl.setText(text);
      return;
    }

    const sortedRanges = [...matchRanges].sort((a, b) => a.from - b.from);
    let lastIdx = 0;

    for (const range of sortedRanges) {
      const rawStart = Math.max(0, Math.min(range.from, text.length));
      const rawEnd = Math.max(rawStart, Math.min(range.to, text.length));

      if (rawStart > lastIdx) {
        containerEl.appendText(text.substring(lastIdx, rawStart));
      }

      const start = Math.max(lastIdx, rawStart);
      if (rawEnd > start) {
        const highlightSpan = containerEl.createSpan({
          cls: "suggestion-highlight",
        });
        highlightSpan.setText(text.substring(start, rawEnd));
      }

      lastIdx = Math.max(lastIdx, rawEnd);
    }

    if (lastIdx < text.length) {
      containerEl.appendText(text.substring(lastIdx));
    }
  }

  /** Renders one selectable result row and wires its pointer actions. */
  renderItem(
    containerEl: HTMLElement,
    item: SearchResult,
    isSelected: boolean,
    onHover: () => void,
    onClick: () => void,
    flatIndex = 0
  ): HTMLElement {
    const isOpenTab = item.kind === "open-tab";
    const itemEl = containerEl.createDiv({
      cls: `leaf-search-item ${isOpenTab ? "is-open-tab" : ""} ${isSelected ? "is-selected" : ""}`.trim(),
      attr: {
        role: "option",
        id: `leaf-search-item-${flatIndex}`,
        "aria-selected": isSelected ? "true" : "false",
      },
    });

    itemEl.addEventListener("mousemove", onHover);
    itemEl.addEventListener("click", (e) => {
      e.preventDefault();
      onClick();
    });

    const iconEl = itemEl.createDiv({ cls: "leaf-search-item-icon" });
    if (item.kind === "folder") {
      setIcon(iconEl, "folder");
    } else if (item.kind === "open-tab") {
      setIcon(iconEl, "file-edit");
    } else {
      setIcon(iconEl, "file-text");
    }

    const contentEl = itemEl.createDiv({ cls: "leaf-search-item-content" });

    const titleLineEl = contentEl.createDiv({ cls: "leaf-search-item-title" });
    this.renderHighlightedText(titleLineEl, item.title, item.titleMatchRanges);

    if (item.kind === "folder") {
      const pathEl = contentEl.createDiv({ cls: "leaf-search-item-path" });
      pathEl.setText(item.parentPath);
    } else if (item.kind === "note" || item.kind === "open-tab") {
      const parentPath = this.extractParentDisplayPath(item);
      if (parentPath) {
        const pathEl = contentEl.createDiv({ cls: "leaf-search-item-path" });
        const ranges = item.pathMatchRanges;
        if (ranges && ranges.length > 0) {
          this.renderHighlightedText(pathEl, parentPath, ranges);
        } else {
          pathEl.setText(parentPath);
        }
      }

      const contextEl = contentEl.createDiv({
        cls: `leaf-search-item-context ${item.frontmatterMatch ? "has-frontmatter" : ""}`.trim(),
      });
      if (item.frontmatterMatch) {
        const frontmatterEl = contextEl.createDiv({
          cls: "leaf-search-item-frontmatter",
        });
        const labelEl = frontmatterEl.createSpan({
          cls: "leaf-search-item-frontmatter-label",
        });
        const labelKey =
          item.frontmatterMatch.kind === "title"
            ? "modal.frontmatter.title"
            : "modal.frontmatter.alias";
        labelEl.setText(`${t(labelKey)}: `);
        const valueEl = frontmatterEl.createSpan({
          cls: "leaf-search-item-frontmatter-value",
        });
        this.renderHighlightedText(
          valueEl,
          item.frontmatterMatch.text,
          item.frontmatterMatch.matchRanges
        );
      }

      if (item.excerpt) {
        const excerptEl = contextEl.createDiv({ cls: "leaf-search-item-excerpt" });
        this.renderHighlightedText(
          excerptEl,
          item.excerpt,
          item.excerptMatchRanges
        );
      }
    }

    // Show only the most useful context marker when a tab has special placement.
    if (item.kind === "open-tab") {
      const contextIcon = item.isPopout
        ? "app-window-mac"
        : item.isDuplicated
          ? "columns-2"
          : null;
      if (contextIcon) {
        const contextEl = itemEl.createSpan({
          cls: "leaf-search-item-context-icon",
        });
        setIcon(contextEl, contextIcon);
      }
    }

    if (item.kind === "open-tab" && item.isPinned) {
      const pinEl = itemEl.createSpan({ cls: "leaf-search-item-pin" });
      setIcon(pinEl, "pin");
    }

    // The first ten flat results can be opened with Cmd/Ctrl and a digit.
    if (flatIndex >= 0 && flatIndex < 10) {
      const isMac = isMacPlatform();
      const modSymbol = isMac ? "⌘" : "Ctrl+";
      const numberKey = flatIndex === 9 ? "0" : `${flatIndex + 1}`;

      const hotkeyEl = itemEl.createSpan({ cls: "leaf-search-item-hotkey" });
      hotkeyEl.setText(`${modSymbol}${numberKey}`);
    }

    return itemEl;
  }

  /**
   * Returns the parent directory when the title matches the file stem.
   * Otherwise returns the full path so renamed display titles remain unambiguous.
   */
  private extractParentDisplayPath(
    item: Extract<SearchResult, { path: string }>
  ): string {
    const lastSlash = item.path.lastIndexOf("/");
    if (lastSlash === -1) {
      return "";
    }

    const directory = item.path.slice(0, lastSlash);
    const filename = item.path.slice(lastSlash + 1);
    const dotIndex = filename.lastIndexOf(".");
    const stem = dotIndex > 0 ? filename.slice(0, dotIndex) : filename;

    return stem === item.title ? directory : item.path;
  }

  /** Formats a section label with either its total count or recent marker. */
  private buildSectionHeaderText(section: ResultSection<SearchResult>): string {
    if (section.isRecent) {
      return `${section.label} · ${t("sections.recent")}`;
    }

    if (section.total === undefined) {
      return section.label;
    }

    if (section.total > MAX_SECTION_COUNT) {
      return `${section.label} · ${MAX_SECTION_COUNT}+`;
    }

    return `${section.label} · ${section.total}`;
  }

  /** Renders all non-empty sections using one flat keyboard selection index. */
  renderSections(
    containerEl: HTMLElement,
    sections: ResultSection<SearchResult>[],
    selectedIndex: number,
    onHoverItem: (flatIndex: number) => void,
    onSelectItem: (flatIndex: number) => void
  ): void {
    containerEl.empty();
    let currentFlatIndex = 0;

    for (const section of sections) {
      if (section.items.length === 0) continue;

      const sectionEl = containerEl.createDiv({ cls: "leaf-search-section" });
      const headerEl = sectionEl.createDiv({
        cls: "leaf-search-section-header",
      });
      headerEl.setText(this.buildSectionHeaderText(section));

      const itemsEl = sectionEl.createDiv({ cls: "leaf-search-section-items" });

      for (const item of section.items) {
        const flatIdx = currentFlatIndex;
        const isSelected = flatIdx === selectedIndex;

        const renderedEl = this.renderItem(
          itemsEl,
          item,
          isSelected,
          () => onHoverItem(flatIdx),
          () => onSelectItem(flatIdx),
          flatIdx
        );

        if (isSelected) {
          renderedEl.scrollIntoView({ block: "nearest" });
        }

        currentFlatIndex += 1;
      }
    }
  }
}
