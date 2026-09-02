import type { MatchRange } from "./searchTypes";

/** Finds an ordered fuzzy match and returns the range of each matched character. */
export function fuzzyMatch(
  pattern: string,
  target: string
): MatchRange[] | null {
  if (pattern.length === 0) {
    return [];
  }

  let patternIdx = 0;
  const ranges: MatchRange[] = [];

  for (let targetIdx = 0; targetIdx < target.length; targetIdx += 1) {
    if (target[targetIdx] === pattern[patternIdx]) {
      ranges.push({ from: targetIdx, to: targetIdx + 1 });
      patternIdx += 1;

      if (patternIdx === pattern.length) {
        return ranges;
      }
    }
  }

  return null;
}

/** Sorts ranges and merges any that overlap or touch. */
export function mergeMatchRanges(ranges: MatchRange[]): MatchRange[] {
  if (ranges.length <= 1) return ranges;

  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  const merged: MatchRange[] = [sorted[0]!];

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i]!;
    const prev = merged[merged.length - 1]!;

    if (current.from <= prev.to) {
      prev.to = Math.max(prev.to, current.to);
    } else {
      merged.push(current);
    }
  }

  return merged;
}
