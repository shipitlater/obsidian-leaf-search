import type { LanguageSetting, SupportedLocale, TranslationKey, TranslationSchema } from "./i18nTypes";
import { en } from "./locales/en";
import { ko } from "./locales/ko";

const locales: Record<SupportedLocale, TranslationSchema> = {
  en,
  ko,
};

let currentLocale: SupportedLocale = "en";

/** Detects the locale selected by the current Obsidian environment. */
export function detectObsidianLocale(): SupportedLocale {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const storedLang = window.localStorage.getItem("language");
      if (storedLang && storedLang.toLowerCase().startsWith("ko")) {
        return "ko";
      }
    }

    const globalObj = typeof globalThis !== "undefined" ? (globalThis as Record<string, unknown>) : {};
    const momentFn = globalObj.moment as { locale?: () => string } | undefined;
    if (typeof momentFn?.locale === "function") {
      const momentLocale = momentFn.locale();
      if (momentLocale && momentLocale.toLowerCase().startsWith("ko")) {
        return "ko";
      }
    }
  } catch {
    // Use English when host locale detection is unavailable.
  }

  return "en";
}

/** Resolves an automatic or explicit language setting to a supported locale. */
export function getEffectiveLocale(setting: LanguageSetting): SupportedLocale {
  if (setting === "auto") {
    return detectObsidianLocale();
  }
  return setting === "ko" ? "ko" : "en";
}

/** Initializes translations from the saved language setting. */
export function initI18n(setting: LanguageSetting): void {
  currentLocale = getEffectiveLocale(setting);
}

/** Applies a language setting without restarting the plugin. */
export function setLocale(setting: LanguageSetting): void {
  currentLocale = getEffectiveLocale(setting);
}

function resolveNestedKey(obj: unknown, path: string): string | null {
  if (!obj || typeof obj !== "object") return null;

  const parts = path.split(".");
  let curr: unknown = obj;

  for (const part of parts) {
    if (curr && typeof curr === "object" && part in curr) {
      curr = (curr as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }

  return typeof curr === "string" ? curr : null;
}

/** Resolves a translation key and replaces any named parameters. */
export function t(
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  let text = resolveNestedKey(locales[currentLocale], key);

  if (text === null) {
    return key;
  }

  if (params) {
    text = text.replace(/\{(\w+)\}/g, (_, k: string) => {
      const val = params[k];
      return val !== undefined ? String(val) : `{${k}}`;
    });
  }

  return text;
}
