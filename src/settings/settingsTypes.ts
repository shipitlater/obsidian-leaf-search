import type { LanguageSetting } from "../i18n/i18nTypes";

export type SearchMode = "unified" | "folder";

export interface LeafSearchSettings {
  language: LanguageSetting;
  defaultSearchMode: SearchMode;
  revealInExplorerOnOpen: boolean;
}

export const DEFAULT_SETTINGS: LeafSearchSettings = {
  language: "auto",
  defaultSearchMode: "unified",
  revealInExplorerOnOpen: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Converts stored data into valid settings while preserving known values. */
export function normalizeSettings(value: unknown): LeafSearchSettings {
  if (!isRecord(value)) {
    return { ...DEFAULT_SETTINGS };
  }

  const language = value.language;
  const defaultSearchMode = value.defaultSearchMode;
  const revealInExplorerOnOpen = value.revealInExplorerOnOpen;

  return {
    language:
      language === "auto" || language === "en" || language === "ko"
        ? language
        : DEFAULT_SETTINGS.language,
    defaultSearchMode:
      defaultSearchMode === "unified" || defaultSearchMode === "folder"
        ? defaultSearchMode
        : DEFAULT_SETTINGS.defaultSearchMode,
    revealInExplorerOnOpen:
      typeof revealInExplorerOnOpen === "boolean"
        ? revealInExplorerOnOpen
        : DEFAULT_SETTINGS.revealInExplorerOnOpen,
  };
}
