import type { TFile, TFolder } from "obsidian";

/** Safely checks whether an unknown Obsidian value is a Markdown file. */
export function isMarkdownFile(file: unknown): file is TFile {
  if (
    typeof file !== "object" ||
    file === null ||
    !("path" in file) ||
    typeof (file as { path: unknown }).path !== "string"
  ) {
    return false;
  }

  const ext =
    "extension" in file ? (file as { extension: unknown }).extension : undefined;
  if (typeof ext === "string") {
    return ext === "md";
  }

  return (file as { path: string }).path.endsWith(".md");
}

/** Safely checks whether an unknown Obsidian value is a folder. */
export function isFolder(file: unknown): file is TFolder {
  return (
    typeof file === "object" &&
    file !== null &&
    "path" in file &&
    "children" in file &&
    Array.isArray((file as { children: unknown }).children)
  );
}

/** Normalizes a folder path for matching descendant path prefixes. */
export function folderPrefix(path: string): string {
  return path.endsWith("/") ? path : `${path}/`;
}

/**
 * Returns the parent directory when the title matches the file stem.
 * Otherwise returns the full path so renamed display titles remain unambiguous.
 */
export function getParentDisplayPath(path: string, title: string): string {
  const lastSlash = path.lastIndexOf("/");
  if (lastSlash === -1) {
    return "";
  }

  const directory = path.slice(0, lastSlash);
  const filename = path.slice(lastSlash + 1);
  const dotIndex = filename.lastIndexOf(".");
  const stem = dotIndex > 0 ? filename.slice(0, dotIndex) : filename;

  return stem === title ? directory : path;
}

/**
 * Normalizes search queries into NFC Unicode and trims surrounding whitespace.
 * Pure function: never mutates input DOM or composition states.
 */
export function normalizeQuery(query: string | null | undefined): string {
  if (!query) {
    return "";
  }
  return query.normalize("NFC").trim();
}

