import * as Obsidian from "obsidian";

interface ObsidianPlatform {
  isDesktop?: boolean;
  isMobile?: boolean;
  isPhone?: boolean;
  isTablet?: boolean;
  isMacOS?: boolean;
  isWin?: boolean;
  isLinux?: boolean;
  isIos?: boolean;
  isAndroid?: boolean;
}

function getObsidianPlatform(): ObsidianPlatform | undefined {
  try {
    return (Obsidian as unknown as { Platform?: ObsidianPlatform }).Platform;
  } catch {
    return undefined;
  }
}

/** Checks whether the current browser or host reports an Apple platform. */
export function isMac(): boolean {
  const platform = getObsidianPlatform();
  if (typeof platform?.isMacOS === "boolean" || typeof platform?.isIos === "boolean") {
    return Boolean(platform.isMacOS || platform.isIos);
  }
  return (
    typeof navigator !== "undefined" &&
    /Mac|iPod|iPhone|iPad/.test(navigator.userAgent)
  );
}

/** Backward-compatible alias for isMac(). */
export const isMacPlatform = isMac;

/** Checks whether the host runs on desktop. */
export function isDesktop(): boolean {
  const platform = getObsidianPlatform();
  if (typeof platform?.isDesktop === "boolean") {
    return platform.isDesktop;
  }
  if (typeof platform?.isMobile === "boolean") {
    return !platform.isMobile;
  }
  return true;
}

/** Checks whether the host runs on mobile (phone or tablet). */
export function isMobile(): boolean {
  const platform = getObsidianPlatform();
  if (typeof platform?.isMobile === "boolean") {
    return platform.isMobile;
  }
  return false;
}

/** Checks whether the host runs on a phone form factor. */
export function isPhone(): boolean {
  const platform = getObsidianPlatform();
  if (typeof platform?.isPhone === "boolean") {
    return platform.isPhone;
  }
  return false;
}

/** Checks whether the host runs on a tablet form factor. */
export function isTablet(): boolean {
  const platform = getObsidianPlatform();
  if (typeof platform?.isTablet === "boolean") {
    return platform.isTablet;
  }
  return false;
}

export interface PlatformModifiers {
  mod: string;
  alt: string;
  shift: string;
  quickOpenPrefix: string;
}

/**
 * Returns modifier key symbols and quick-open prefix appropriate for the current platform.
 * macOS/iOS: { mod: "⌘", alt: "⌥", shift: "⇧", quickOpenPrefix: "⌘" }
 * Windows/Linux: { mod: "Ctrl", alt: "Alt", shift: "Shift", quickOpenPrefix: "Ctrl+" }
 */
export function getPlatformModifiers(): PlatformModifiers {
  if (isMac()) {
    return {
      mod: "⌘",
      alt: "⌥",
      shift: "⇧",
      quickOpenPrefix: "⌘",
    };
  }
  return {
    mod: "Ctrl",
    alt: "Alt",
    shift: "Shift",
    quickOpenPrefix: "Ctrl+",
  };
}

