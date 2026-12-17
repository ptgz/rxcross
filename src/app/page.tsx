import Image from "next/image";
import { DisclaimerBar } from "@/components/DisclaimerBar";
import { InteractionChecker } from "@/components/InteractionChecker";

export default function HomePage() {
  return (
    <div className="min-h-screen pb-24">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Image
              src="/logo.svg"
              alt="RxCross logo"
              width={30}
              height={30}
              priority
              className="h-[30px] w-[30px] shrink-0"
            />
            <span className="font-serif text-xl font-semibold tracking-tight text-ink">
              RxCross
            </span>
          </div>
          <span className="hidden text-xs text-muted sm:inline">
            Official FDA drug label cross-reference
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
