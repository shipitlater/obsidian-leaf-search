import { fuzzyMatch, mergeMatchRanges } from "./fuzzyUtils";
import type { MatchRange } from "./searchTypes";

export interface KeywordScore {
  totalScore: number;
  mergedRanges: MatchRange[];
  pathMatchedKeywords?: string[];
}

/**
 * Applies the shared title and path scoring rules used by tab and folder search.
 * Returns null unless every keyword matches.
 */
export function scoreKeywords(
  keywords: readonly string[],
  titleLower: string,
  titleOriginalLength: number,
  pathLower: string
): KeywordScore | null {
  let totalScore = 0;
  const matchRanges: MatchRange[] = [];
  const pathMatched: string[] = [];

  for (const keyword of keywords) {
    const titleExact = titleLower === keyword;
    const titlePrefix = titleLower.startsWith(keyword);
    const titleIndex = titleLower.indexOf(keyword);
    const pathIndex = pathLower.indexOf(keyword);

    if (titleExact) {
      totalScore += 1000;
      matchRanges.push({ from: 0, to: titleOriginalLength });
    } else if (titlePrefix) {
      totalScore += 500;
      matchRanges.push({ from: 0, to: keyword.length });
    } else if (titleIndex !== -1) {
      totalScore += 200 + Math.max(0, 30 - titleIndex);
      matchRanges.push({ from: titleIndex, to: titleIndex + keyword.length });
    } else if (pathIndex !== -1) {
      totalScore += 50 + Math.max(0, 20 - pathIndex);
      pathMatched.push(keyword);
    } else {
      const titleFuzzy = fuzzyMatch(keyword, titleLower);
      if (titleFuzzy) {
        totalScore += 100;
        if (titleFuzzy.length > 0) {
          matchRanges.push(...titleFuzzy);
        }
      } else {
        const pathFuzzy = fuzzyMatch(keyword, pathLower);
        if (pathFuzzy) {
          // Keep fuzzy path terms for scoring even when substring highlighting cannot show them.
          totalScore += 20;
          pathMatched.push(keyword);
        } else {
          return null;
        }
      }
    }
  }

  return {
    totalScore,
    mergedRanges: mergeMatchRanges(matchRanges),
    pathMatchedKeywords: pathMatched.length > 0 ? pathMatched : undefined,
  };
}
