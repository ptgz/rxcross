export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function foldDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Builds a diacritic-folded copy of `text` along with a character index map
 * back to `text`, enabling accent-insensitive matching while preserving original
 * characters and offsets in excerpts.
 */
export function buildFoldedIndex(text: string): {
  folded: string;
  indexMap: number[];
} {
  let folded = "";
  const indexMap: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const base = text[i].normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    for (let k = 0; k < base.length; k++) {
      folded += base[k];
      indexMap.push(i);
    }
  }

  return { folded, indexMap };
}

/**
 * Extracts a sentence- and word-boundary-snapped excerpt window around a match.
 */
export function extractSentenceSnappedExcerpt(
  text: string,
  matchStart: number,
  matchEnd: number,
  windowBefore = 170,
  windowAfter = 260
): { start: number; end: number; snippet: string } {
  let start = Math.max(0, matchStart - windowBefore);
  let end = Math.min(text.length, matchEnd + windowAfter);

  // Snap start forward to sentence/word boundary
  if (start > 0) {
    const sentenceStart = text.lastIndexOf(". ", matchStart);
    if (
      sentenceStart !== -1 &&
      sentenceStart >= start - 40 &&
      sentenceStart < matchStart - 10
    ) {
      start = sentenceStart + 2;
    } else {
      const nextSpace = text.indexOf(" ", start);
      if (nextSpace !== -1 && nextSpace < matchStart) {
        start = nextSpace + 1;
      }
    }
  }

  // Snap end to sentence or word boundary
  if (end < text.length) {
    const sentenceEnd = text.indexOf(". ", matchEnd);
    if (sentenceEnd !== -1 && sentenceEnd <= end + 60) {
      end = sentenceEnd + 1;
    } else {
      const prevSpace = text.lastIndexOf(" ", end);
      if (prevSpace > matchEnd) {
        end = prevSpace;
      }
    }
  }

  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  const snippet = `${prefix}${text.slice(start, end).trim()}${suffix}`;

  return { start, end, snippet };
}
