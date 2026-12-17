export function DisclaimerBar() {
  return (
    <aside
      aria-label="Educational use disclaimer"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-xs"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-1 px-4 py-2.5 text-xs leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          <strong className="font-medium text-ink">Educational notice:</strong>{" "}
          Portfolio tool built on public FDA (openFDA) and NLM (RxNorm) data.
          Not a substitute for professional medical or pharmaceutical advice.
        </p>
        <p className="shrink-0 text-[11px] text-muted/85">
          Sources: RxNorm &amp; openFDA
        </p>
      </div>
    </aside>
  );
}
