import {
  getFrontMatterInfo,
  parseFrontMatterAliases,
  parseFrontMatterEntry,
} from "obsidian";
import type { CachedMetadata, TFile } from "obsidian";
import type { IndexedNote, StoredNote } from "./searchTypes";

export interface ExtractedSearchNote {
  indexed: IndexedNote;
  stored: StoredNote;
}

function normalizeText(value: string): string {
  return value.normalize("NFC").trim();
}

function extractFrontmatterTitle(cache: CachedMetadata | null): string {
  const value: unknown = parseFrontMatterEntry(cache?.frontmatter ?? null, "title");
  return typeof value === "string" ? normalizeText(value) : "";
}

function extractAliases(
  cache: CachedMetadata | null,
  fileTitle: string,
  frontmatterTitle: string
): string[] {
  const aliases = parseFrontMatterAliases(cache?.frontmatter ?? null) ?? [];
  const excluded = new Set(
    [fileTitle, frontmatterTitle]
      .map((value) => normalizeText(value).toLocaleLowerCase())
      .filter(Boolean)
  );
  const seen = new Set<string>();
  const normalizedAliases: string[] = [];

  for (const alias of aliases) {
    const normalized = normalizeText(alias);
    const comparisonKey = normalized.toLocaleLowerCase();
    if (!normalized || excluded.has(comparisonKey) || seen.has(comparisonKey)) {
      continue;
    }
    seen.add(comparisonKey);
    normalizedAliases.push(normalized);
  }

  return normalizedAliases;
}

function removeFrontmatter(rawContent: string): string {
  try {
    const info = getFrontMatterInfo(rawContent);
    return rawContent.slice(info.contentStart);
  } catch {
    return rawContent;
  }
}

/** Converts a Markdown file and metadata cache into consistent index records. */
export function extractSearchNote(
  file: TFile,
  rawContent: string,
  cache: CachedMetadata | null
): ExtractedSearchNote {
  const frontmatterTitle = extractFrontmatterTitle(cache);
  const aliases = extractAliases(cache, file.basename, frontmatterTitle);
  const headings = cache?.headings?.map((heading) => heading.heading) ?? [];
  const content = removeFrontmatter(rawContent);

  return {
    indexed: {
      id: file.path,
      path: file.path,
      title: file.basename,
      frontmatterTitle,
      aliases: aliases.join(" "),
      headings: headings.join(" "),
      content,
    },
    stored: {
      path: file.path,
      title: file.basename,
      frontmatterTitle,
      aliases,
      content,
      headings,
    },
  };
}
