import type { TFile } from "obsidian";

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

/** Normalizes a folder path for matching descendant path prefixes. */
export function folderPrefix(path: string): string {
  return path.endsWith("/") ? path : `${path}/`;
}
