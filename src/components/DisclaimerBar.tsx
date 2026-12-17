export function DisclaimerBar() {
  return (
    <aside
      aria-label="Educational use disclaimer"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-xs"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-1 px-4 py-2.5 text-xs leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <p>
          <strong className="font-medium text-ink">Educational notice:</strong>{" "}
          Portfolio tool built on public{" "}
          <a
            href="https://open.fda.gov/apis/drug/label/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
          >
            openFDA
          </a>{" "}
          and{" "}
          <a
            href="https://lhncbc.nlm.nih.gov/RxNav/APIs/RxNormAPIs.html"
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
          >
            RxNorm (NLM/NIH)
          </a>{" "}
          data. Not a substitute for professional medical or pharmaceutical
          advice.
        </p>

        <p className="shrink-0 whitespace-nowrap">
          Open-source project ·{" "}
          <a
            href="https://github.com/ptgz/rxcross"
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
          >
            View source on GitHub ↗
          </a>
        </p>
      </div>
    </aside>
  );
}
