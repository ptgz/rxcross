"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { resolveDrugsForRegion } from "@/lib/drug-aliases";
import { translations } from "@/lib/i18n";
import { parseExplicitRegion } from "@/lib/region";
import { parseShareDrugsParam, replaceShareUrl } from "@/lib/share-url";
import type { Region, SelectedDrug } from "@/lib/types";
import { DisclaimerBar } from "./DisclaimerBar";
import {
  InteractionChecker,
  type RegionFallbackHandoff,
} from "./InteractionChecker";
import { RegionToggle } from "./RegionToggle";

const REGION_CHANGE_EVENT = "rxcross:region-change";

function subscribeRegion(onStoreChange: () => void): () => void {
  window.addEventListener("popstate", onStoreChange);
  window.addEventListener(REGION_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("popstate", onStoreChange);
    window.removeEventListener(REGION_CHANGE_EVENT, onStoreChange);
  };
}

interface RxCrossWorkspaceProps {
  initialRegion?: Region;
}

export function RxCrossWorkspace({
  initialRegion = "us",
}: RxCrossWorkspaceProps) {
  const [pendingHandoff, setPendingHandoff] =
    useState<RegionFallbackHandoff | null>(null);
  const [activeDrugs, setActiveDrugs] = useState<SelectedDrug[]>([]);
  const [isSwitchingRegion, setIsSwitchingRegion] = useState(false);
  const [popstateVersion, setPopstateVersion] = useState(0);
  const [regionSwitchError, setRegionSwitchError] = useState<string | null>(
    null
  );
  const regionSwitchAbortRef = useRef<AbortController | null>(null);
  const clearRegionSwitchError = useCallback(() => {
    setRegionSwitchError(null);
  }, []);
  const clearPendingHandoff = useCallback(() => {
    setPendingHandoff(null);
  }, []);
  const cancelRegionSwitch = useCallback(() => {
    regionSwitchAbortRef.current?.abort();
    regionSwitchAbortRef.current = null;
    setIsSwitchingRegion(false);
  }, []);
  const region = useSyncExternalStore(
    subscribeRegion,
    () => {
      const params = new URLSearchParams(window.location.search);
      return parseExplicitRegion(params.get("region")) ?? initialRegion;
    },
    () => initialRegion
  );

  const t = translations[region];

  useEffect(() => {
    document.documentElement.lang = t.lang;
  }, [t.lang]);

  useEffect(() => {
    const handlePopState = () => {
      regionSwitchAbortRef.current?.abort();
      regionSwitchAbortRef.current = null;
      setIsSwitchingRegion(false);
      setRegionSwitchError(null);
      setPendingHandoff(null);
      setPopstateVersion((prev) => prev + 1);
    };
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      regionSwitchAbortRef.current?.abort();
    };
  }, []);

  const handleRegionChange = useCallback(
    async (nextRegion: Region, sourceDrugsOverride?: SelectedDrug[]) => {
      if (nextRegion === region || isSwitchingRegion) return;

      setRegionSwitchError(null);
      const urlTerms =
        !sourceDrugsOverride && activeDrugs.length === 0
          ? parseShareDrugsParam(window.location.search)
          : [];
      const drugsToResolve: SelectedDrug[] =
        sourceDrugsOverride ??
        (activeDrugs.length > 0
          ? activeDrugs
          : urlTerms.map((term) => ({
              rxcui: "",
              name: term,
              normalizedName: term.toLowerCase(),
            })));

      if (drugsToResolve.length === 0) {
        setPendingHandoff(null);
        replaceShareUrl(nextRegion, []);
        window.dispatchEvent(new Event(REGION_CHANGE_EVENT));
        return;
      }

      regionSwitchAbortRef.current?.abort();
      const controller = new AbortController();
      regionSwitchAbortRef.current = controller;
      setIsSwitchingRegion(true);

      try {
        const { drugs, unmatchedTerms, firstApiError, hadNetworkError } =
          await resolveDrugsForRegion(
            drugsToResolve,
            nextRegion,
            controller.signal
          );

        if (controller.signal.aborted) return;

        if (drugs.length === 0 && (firstApiError || hadNetworkError)) {
          setRegionSwitchError(firstApiError ?? t.checker.networkError);
          return;
        }

        const partialError =
          firstApiError || hadNetworkError
            ? (firstApiError ?? translations[nextRegion].checker.networkError)
            : null;
        setRegionSwitchError(partialError);
        setPendingHandoff({
          targetRegion: nextRegion,
          drugs,
          unmatchedTerms,
        });
        replaceShareUrl(nextRegion, drugs);
        window.dispatchEvent(new Event(REGION_CHANGE_EVENT));
      } catch (err) {
        if ((err as Error).name === "AbortError" || controller.signal.aborted) {
          return;
        }
        setRegionSwitchError(t.checker.networkError);
      } finally {
        if (regionSwitchAbortRef.current === controller) {
          regionSwitchAbortRef.current = null;
          setIsSwitchingRegion(false);
        }
      }
    },
    [activeDrugs, isSwitchingRegion, region, t.checker.networkError]
  );

  return (
    <div className="flex min-h-dvh flex-col print:block print:min-h-0">
      <header className="border-b border-border bg-surface print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2.5">
              <Image
                src="/logo.svg"
                alt="RxCross logo"
                width={30}
                height={30}
                priority
                className="h-[30px] w-[30px] shrink-0"
              />
              <span className="font-serif text-xl leading-none font-semibold tracking-tight text-ink translate-y-0.5">
                RxCross
              </span>
            </div>
            <span className="hidden text-xs text-muted md:inline">
              {t.header.subtitle}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <RegionToggle
              region={region}
              onChange={(nextRegion) => void handleRegionChange(nextRegion)}
              disabled={isSwitchingRegion}
            />

            <a
              href="https://github.com/ptgz/rxcross"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t.header.githubAriaLabel}
              className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-paper hover:text-ink"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                fill="currentColor"
                className="h-4 w-4"
              >
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
              <span className="hidden sm:inline">GitHub</span>
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pt-10 pb-10 sm:px-6 sm:pt-12 sm:pb-12 print:max-w-none print:px-0 print:pt-0 print:pb-0">
        <div className="mb-8 max-w-[64ch] print:hidden">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-[38px] sm:leading-[1.15]">
            {t.hero.title}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            {t.hero.subtitle}
          </p>
        </div>

        {/* Keyed by region + popstateVersion so switching US <-> BR or Back/Forward cleanly resets or hands off translated drugs */}
        <InteractionChecker
          key={`${region}-${popstateVersion}`}
          region={region}
          initialHandoff={pendingHandoff}
          onHandoffConsumed={clearPendingHandoff}
          onRequestRegionSwitch={(targetRegion, sourceDrugs) =>
            void handleRegionChange(targetRegion, sourceDrugs)
          }
          onCancelRegionSwitch={cancelRegionSwitch}
          onSelectedDrugsChange={setActiveDrugs}
          isExternalSwitchingRegion={isSwitchingRegion}
          externalError={regionSwitchError}
          onClearExternalError={clearRegionSwitchError}
        />
      </main>

      <DisclaimerBar region={region} />
    </div>
  );
}
