import { DisclaimerBar } from "@/components/DisclaimerBar";
import { InteractionChecker } from "@/components/InteractionChecker";

export default function HomePage() {
  return (
    <div className="min-h-screen pb-24">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-4xl items-baseline justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-baseline gap-3">
            <span className="font-serif text-xl font-semibold tracking-tight text-ink">
              RxCross
            </span>
            <span className="hidden text-xs text-muted sm:inline">
              Official FDA drug label cross-reference
            </span>
          </div>
          <span className="text-xs text-muted">
            RxNorm + openFDA
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 pt-10 sm:px-6 sm:pt-12">
        <div className="mb-8 max-w-[64ch]">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-[38px] sm:leading-[1.15]">
            Drug interaction checker powered by official FDA labels
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            Add two or more active ingredients to cross-check mentions across
            official FDA drug interactions, warnings, contraindications, and
            boxed warnings.
          </p>
        </div>

        <InteractionChecker />
      </main>

      <DisclaimerBar />
    </div>
  );
}
