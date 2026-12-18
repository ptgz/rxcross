import { translations } from "@/lib/i18n";
import type { Region } from "@/lib/types";

interface DisclaimerBarProps {
  region?: Region;
}

export function DisclaimerBar({ region = "us" }: DisclaimerBarProps) {
  const isBr = region === "br";
  const t = translations[region].disclaimer;

  return (
    <aside
      aria-label={t.ariaLabel}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-xs print:static print:mt-3 print:break-inside-avoid print:bg-white print:backdrop-blur-none"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-1 px-4 py-2.5 text-xs leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 print:max-w-none print:px-0 print:py-2 print:text-[10px] print:text-ink">
        <p>
          <strong className="font-medium text-ink">{t.noticeLabel}</strong>{" "}
          {isBr ? (
            <>
              {t.brBeforeAnvisa}{" "}
              <a
                href="https://www.gov.br/anvisa/pt-br"
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
              >
                ANVISA
              </a>{" "}
              {t.brBetweenLinks}{" "}
              <a
                href="https://remedios.prescri.com.br"
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
              >
                Prescri API
              </a>
              {t.brAfterPrescri}
            </>
          ) : (
            <>
              {t.usBeforeOpenFda}{" "}
              <a
                href="https://open.fda.gov/apis/drug/label/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
              >
                openFDA
              </a>{" "}
              {t.usBetweenLinks}{" "}
              <a
                href="https://lhncbc.nlm.nih.gov/RxNav/APIs/RxNormAPIs.html"
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
              >
                RxNorm (NLM/NIH)
              </a>{" "}
              {t.usAfterRxNorm}
            </>
          )}
        </p>

        <p className="shrink-0 whitespace-nowrap print:hidden">
          {t.openSourcePrefix}{" "}
          <a
            href="https://github.com/ptgz/rxcross"
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-border-strong underline-offset-2 hover:text-accent hover:decoration-accent"
          >
            {t.viewSourceLink}
          </a>
        </p>
      </div>
    </aside>
  );
}
