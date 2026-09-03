import type { FileExplorerViewInternal } from "./explorerInternalTypes";

/** Escapes path characters that can break an attribute selector. */
export function escapeSelector(selector: string): string {
  return selector.replace(/["\\]/g, "\\$&");
}

/** Finds a file or folder title through internal items before querying the DOM. */
export function findTreeTitleElement(
  view: FileExplorerViewInternal,
  path: string,
  kind: "file" | "folder"
): HTMLElement | null {
  const selector = kind === "folder" ? ".nav-folder-title" : ".nav-file-title";

  // Internal items are more reliable when the row has already been mounted.
  const item = view.fileItems?.[path];
  if (item) {
    if (item.selfEl) return item.selfEl;
    if (kind === "folder" && item.titleEl) return item.titleEl;
    if (item.el) {
      const title = item.el.querySelector<HTMLElement>(selector);
      if (title) return title;
      return item.el;
    }
  }

  // Fall back to data-path selectors across supported explorer DOM shapes.
  const rootContainer =
    view.navFileContainerEl ||
    view.containerEl ||
    null;

  if (!rootContainer) {
    return null;
  }

  const escapedPath = escapeSelector(path);

  if (kind === "folder") {
    const pathEl = rootContainer.querySelector<HTMLElement>(
      `[data-path="${escapedPath}"] ${selector}, ${selector}[data-path="${escapedPath}"], [data-path="${escapedPath}"]`
    );
    if (pathEl) {
      if (pathEl.classList.contains(selector.slice(1))) return pathEl;
      const innerTitle = pathEl.querySelector<HTMLElement>(selector);
      if (innerTitle) return innerTitle;
      return pathEl;
    }
    return null;
  }

  return rootContainer.querySelector<HTMLElement>(
    `[data-path="${escapedPath}"] ${selector}, ${selector}[data-path="${escapedPath}"]`
  );
}

/** Finds a file title element for a vault path. */
export function findFileTitleElement(
  view: FileExplorerViewInternal,
  filePath: string
): HTMLElement | null {
  return findTreeTitleElement(view, filePath, "file");
}

/** Finds a folder title element for a vault path. */
export function findFolderTitleElement(
  view: FileExplorerViewInternal,
  folderPath: string
): HTMLElement | null {
  return findTreeTitleElement(view, folderPath, "folder");
}

/** Expands a folder through the internal item API or a DOM click fallback. */
export function expandFolderItem(
  view: FileExplorerViewInternal,
  folderPath: string
): void {
  const item = view.fileItems?.[folderPath];
  if (item && typeof item.setCollapsed === "function") {
    item.setCollapsed(false);
    return;
  }

  // Use the visible row when the internal item API is unavailable.
  const folderTitle = findFolderTitleElement(view, folderPath);
  if (folderTitle) {
    const folderContainer = folderTitle.closest(".nav-folder");
    if (folderContainer?.classList.contains("is-collapsed")) {
      folderTitle.click();
    }
  }
}
