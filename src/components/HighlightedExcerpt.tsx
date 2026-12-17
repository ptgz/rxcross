interface HighlightedExcerptProps {
  text: string;
  terms: string[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function HighlightedExcerpt({ text, terms }: HighlightedExcerptProps) {
  const uniqueTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))
  ).sort((a, b) => b.length - a.length);

  if (uniqueTerms.length === 0) {
    return <span>{text}</span>;
  }

  const regex = new RegExp(`(\\b(?:${uniqueTerms.map(escapeRegex).join("|")})\\b)`, "gi");
  const parts = text.split(regex);

  return (
    <span>
      {parts.map((part, index) => {
        const isMatch = uniqueTerms.some(
          (term) => term.toLowerCase() === part.toLowerCase()
        );
        if (isMatch) {
          return (
            <mark
              key={index}
              className="rounded-[2px] border-b border-amber-border bg-amber-highlight px-1 py-0.25 font-medium text-amber-ink"
            >
              {part}
            </mark>
          );
        }
        return <span key={index}>{part}</span>;
      })}
    </span>
  );
}
