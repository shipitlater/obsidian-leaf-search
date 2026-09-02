import type { MatchRange, StoredNote } from "./searchTypes";
import { mergeMatchRanges } from "./fuzzyUtils";

const SNIPPET_MAX_LENGTH = 140;

/** Builds short note previews and the ranges used to highlight matched terms. */
export class ExcerptService {
  /** Builds a one-line preview from the full Markdown body, including heading syntax. */
  generateExcerpt(
    storedNote: StoredNote,
    terms: string[]
  ): { excerpt: string; matchRanges: MatchRange[] } {
    const validTerms = terms
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length > 0);

    const rawContent = storedNote.content ?? "";
    const normalizedContent = rawContent.replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();

    if (!normalizedContent) {
      return { excerpt: "", matchRanges: [] };
    }

    if (validTerms.length === 0) {
      return { excerpt: truncateSnippet(normalizedContent), matchRanges: [] };
    }

    // Center the preview on the earliest matching term.
    const lowerContent = normalizedContent.toLowerCase();
    let earliestIndex = -1;
    let matchedTermLength = 0;

    for (const term of validTerms) {
      const idx = lowerContent.indexOf(term);
      if (idx !== -1 && (earliestIndex === -1 || idx < earliestIndex)) {
        earliestIndex = idx;
        matchedTermLength = term.length;
      }
    }

    if (earliestIndex === -1) {
      // Search engines may return a note without a literal substring match.
      return { excerpt: truncateSnippet(normalizedContent), matchRanges: [] };
    }

    // Keep enough context on both sides while respecting the preview limit.
    const targetLength = SNIPPET_MAX_LENGTH;
    const halfWindow = Math.floor(targetLength / 2);
    const start = Math.max(0, earliestIndex - halfWindow);
    const end = Math.min(normalizedContent.length, earliestIndex + matchedTermLength + halfWindow);

    let prefix = "";
    let suffix = "";

    if (start > 0) {
      prefix = "...";
    }
    if (end < normalizedContent.length) {
      suffix = "...";
    }

    const snippet = prefix + normalizedContent.substring(start, end) + suffix;
    const matchRanges = this.calculateMatchRanges(snippet, validTerms);

    return {
      excerpt: snippet,
      matchRanges,
    };
  }

  /** Finds and merges every literal term match in display text. */
  calculateMatchRanges(text: string, terms: string[]): MatchRange[] {
    if (!text || terms.length === 0) return [];

    const lowerText = text.toLowerCase();
    const rawRanges: MatchRange[] = [];

    for (const term of terms) {
      if (!term) continue;
      let startIndex = 0;
      while (startIndex < lowerText.length) {
        const foundIndex = lowerText.indexOf(term, startIndex);
        if (foundIndex === -1) break;
        rawRanges.push({
          from: foundIndex,
          to: foundIndex + term.length,
        });
        startIndex = foundIndex + Math.max(1, term.length);
      }
    }

    return mergeMatchRanges(rawRanges);
  }
}

function truncateSnippet(content: string): string {
  return content.length > SNIPPET_MAX_LENGTH
    ? content.substring(0, SNIPPET_MAX_LENGTH) + "..."
    : content;
}
