export function DisclaimerBar() {
  return (
    <aside
      aria-label="Educational use disclaimer"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-xs"
    >
      <div className="mx-auto max-w-4xl px-4 py-2.5 text-xs leading-relaxed text-muted sm:px-6">
        <p>
          <strong className="font-medium text-ink">Educational notice:</strong>{" "}
          Portfolio tool built on public{" "}
          <a
            href="https://open.fda.gov/apis/drug/label/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-border-strong underline-offset-2 hover:decoration-accent hover:text-accent"
          >
            openFDA
          </a>{" "}
          and{" "}
          <a
            href="https://lhncbc.nlm.nih.gov/RxNav/APIs/RxNormAPIs.html"
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-border-strong underline-offset-2 hover:decoration-accent hover:text-accent"
          >
            RxNorm (NLM/NIH)
          </a>{" "}
          data. Not a substitute for professional medical or pharmaceutical
          advice.
        </p>
      </div>
    </aside>
  );
}
