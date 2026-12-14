import type {
  FrontmatterMatch,
  MatchRange,
  StoredNote,
} from "./searchTypes";

function fieldTerms(
  terms: readonly string[],
  match: Readonly<Record<string, readonly string[]>>,
  field: "frontmatterTitle" | "aliases"
): string[] {
  return terms.filter((term) => match[term]?.includes(field));
}

function calculateMatchRanges(
  text: string,
  terms: readonly string[]
): MatchRange[] {
  const lowerText = text.toLocaleLowerCase();
  const ranges: MatchRange[] = [];

  for (const term of terms) {
    const normalizedTerm = term.normalize("NFC").toLocaleLowerCase();
    if (!normalizedTerm) {
      continue;
    }

    let from = lowerText.indexOf(normalizedTerm);
    while (from >= 0) {
      ranges.push({ from, to: from + normalizedTerm.length });
      from = lowerText.indexOf(normalizedTerm, from + normalizedTerm.length);
    }
  }

  return ranges.sort((left, right) => left.from - right.from || left.to - right.to);
}

/** Selects the frontmatter value that best explains a MiniSearch hit. */
export function selectFrontmatterMatch(
  storedNote: StoredNote,
  terms: readonly string[],
  match: Readonly<Record<string, readonly string[]>>
): FrontmatterMatch | undefined {
  const titleTerms = fieldTerms(terms, match, "frontmatterTitle");
  if (storedNote.frontmatterTitle && titleTerms.length > 0) {
    return {
      kind: "title",
      text: storedNote.frontmatterTitle,
      matchRanges: calculateMatchRanges(storedNote.frontmatterTitle, titleTerms),
    };
  }

  const aliasTerms = fieldTerms(terms, match, "aliases");
  if (storedNote.aliases.length === 0 || aliasTerms.length === 0) {
    return undefined;
  }

  let selectedAlias = storedNote.aliases[0];
  let selectedRanges: MatchRange[] = [];
  let selectedTermCount = -1;

  for (const alias of storedNote.aliases) {
    const ranges = calculateMatchRanges(alias, aliasTerms);
    const lowerAlias = alias.toLocaleLowerCase();
    const termCount = aliasTerms.filter((term) =>
      lowerAlias.includes(term.normalize("NFC").toLocaleLowerCase())
    ).length;
    if (termCount > selectedTermCount) {
      selectedAlias = alias;
      selectedRanges = ranges;
      selectedTermCount = termCount;
    }
  }

  return selectedAlias === undefined
    ? undefined
    : {
        kind: "alias",
        text: selectedAlias,
        matchRanges: selectedRanges,
      };
}
