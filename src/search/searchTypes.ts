import type { TFile, TFolder, WorkspaceLeaf } from "obsidian";

export type IndexState = "idle" | "building" | "ready" | "failed";

export interface MatchRange {
  from: number;
  to: number;
}

export interface FrontmatterMatch {
  kind: "title" | "alias";
  text: string;
  matchRanges: MatchRange[];
}

export interface MarkdownSearchResult {
  id: string;
  score: number;
  terms: string[];
  match: Record<string, string[]>;
}

export interface IndexedNote {
  id: string; // Uses TFile.path as the stable index key.
  path: string;
  title: string; // Mirrors TFile.basename.
  frontmatterTitle: string;
  aliases: string; // Joins normalized aliases for MiniSearch indexing.
  headings: string; // Stores all headings as one searchable string.
  content: string; // Stores the searchable note body without frontmatter.
}

export interface StoredNote {
  path: string;
  title: string;
  frontmatterTitle: string;
  aliases: string[];
  content: string; // Stores the note body without frontmatter.
  headings: string[];
}

export interface FolderResult {
  kind: "folder";
  key: string;
  folder: TFolder;
  score: number;
  title: string;
  parentPath: string;
  titleMatchRanges?: MatchRange[];
  pathMatchRanges?: MatchRange[];
}

export interface OpenTabCandidate {
  key: string;
  leaf: WorkspaceLeaf;
  file: TFile;
  path: string;
  title: string;
  isDuplicated?: boolean;
  isPopout?: boolean;
  isPinned?: boolean;
  lastActivatedAt: number;
}

export interface OpenTabResult {
  kind: "open-tab";
  key: string;
  leaf: WorkspaceLeaf;
  file: TFile;
  score: number;
  title: string;
  path: string;
  isDuplicated?: boolean;
  isPopout?: boolean;
  isPinned?: boolean;
  lastActivatedAt: number;
  excerpt?: string;
  titleMatchRanges?: MatchRange[];
  excerptMatchRanges?: MatchRange[];
  pathMatchRanges?: MatchRange[];
  frontmatterMatch?: FrontmatterMatch;
}

export interface NoteResult {
  kind: "note";
  key: string;
  file: TFile;
  score: number;
  title: string;
  path: string;
  excerpt?: string;
  titleMatchRanges?: MatchRange[];
  excerptMatchRanges?: MatchRange[];
  pathMatchRanges?: MatchRange[];
  frontmatterMatch?: FrontmatterMatch;
}

export type SearchResult = FolderResult | OpenTabResult | NoteResult;
