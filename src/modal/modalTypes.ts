import type { SearchResult } from "../search/searchTypes";

export type SearchMode = "unified" | "folder" | "tabs";

export type { SearchResult };

export interface ResultSection<T = SearchResult> {
  id: "open-tabs" | "notes" | "folders";
  label: string;
  items: T[];
  /** Total matches before the visible result limit is applied. */
  total?: number;
  /** Marks an empty-query section as a recent-files list. */
  isRecent?: boolean;
}

export type ModalStatus = "idle" | "indexing" | "ready" | "empty" | "failed";

export interface SearchModalState {
  mode: SearchMode;
  query: string;
  sections: ResultSection<SearchResult>[];
  flatSelectableItems: SearchResult[];
  selectedIndex: number;
  status: ModalStatus;
  isComposing: boolean;
}
