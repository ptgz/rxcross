interface HighlightedExcerptProps {
  text: string;
  terms: string[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function foldDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function buildFoldedIndex(text: string): { folded: string; indexMap: number[] } {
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

export function HighlightedExcerpt({ text, terms }: HighlightedExcerptProps) {
  const foldedTerms = Array.from(
    new Set(
      terms
        .map((t) => foldDiacritics(t).toLowerCase().trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (foldedTerms.length === 0) {
    return <span>{text}</span>;
  }

  const { folded, indexMap } = buildFoldedIndex(text);
  const regex = new RegExp(
    `(?<![a-z0-9])(${foldedTerms.map(escapeRegex).join("|")})(?![a-z0-9])`,
    "gi"
  );

  const segments: Array<{ value: string; highlight: boolean }> = [];
  let lastOrigIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(folded)) !== null) {
    const origStart = indexMap[match.index];
    const origEnd = indexMap[match.index + match[0].length - 1] + 1;

    if (origStart > lastOrigIndex) {
      segments.push({
        value: text.slice(lastOrigIndex, origStart),
        highlight: false,
      });
    }

    segments.push({
      value: text.slice(origStart, origEnd),
      highlight: true,
    });

    lastOrigIndex = origEnd;
  }

  if (lastOrigIndex < text.length) {
    segments.push({
      value: text.slice(lastOrigIndex),
      highlight: false,
    });
  }

  if (segments.length === 0) {
    return <span>{text}</span>;
  }

  return (
    <span>
      {segments.map((segment, index) =>
        segment.highlight ? (
          <mark
            key={index}
            className="rounded-[2px] border-b border-amber-border bg-amber-highlight px-1 py-0.25 font-medium text-amber-ink"
          >
            {segment.value}
          </mark>
        ) : (
          <span key={index}>{segment.value}</span>
        )
      )}
    </span>
  );
}
