"use client";

import { useSyncExternalStore } from "react";
import Image from "next/image";
import type { Region } from "@/lib/types";
import { DisclaimerBar } from "./DisclaimerBar";
import { InteractionChecker } from "./InteractionChecker";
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

function getClientRegionSnapshot(): Region {
  const params = new URLSearchParams(window.location.search);
  return params.get("region")?.toLowerCase() === "br" ? "br" : "us";
}

function getServerRegionSnapshot(): Region {
  return "us";
}

export function RxCrossWorkspace() {
  const region = useSyncExternalStore(
    subscribeRegion,
    getClientRegionSnapshot,
    getServerRegionSnapshot
  );

  function handleRegionChange(nextRegion: Region) {
    const url = new URL(window.location.href);
    if (nextRegion === "us") {
      url.searchParams.delete("region");
    } else {
      url.searchParams.set("region", nextRegion);
    }
    window.history.replaceState(null, "", url.toString());
    window.dispatchEvent(new Event(REGION_CHANGE_EVENT));
  }

  const isBr = region === "br";

  return (
    <div className="min-h-screen pb-24">
      <header className="border-b border-border bg-surface">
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
              {isBr
                ? "Official ANVISA bula cross-reference"
                : "Official FDA drug label cross-reference"}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <RegionToggle region={region} onChange={handleRegionChange} />

            <a
              href="https://github.com/ptgz/rxcross"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View source on GitHub"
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

      <main className="mx-auto max-w-4xl px-4 pt-10 sm:px-6 sm:pt-12">
        <div className="mb-8 max-w-[64ch]">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-ink sm:text-[38px] sm:leading-[1.15]">
            {isBr
              ? "Drug interaction checker powered by official ANVISA bulas"
              : "Drug interaction checker powered by official FDA labels"}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            {isBr
              ? "Add two or more Brazilian medications or active ingredients to cross-check mentions across official ANVISA drug interactions, warnings, and contraindications."
              : "Add two or more active ingredients to cross-check mentions across official FDA drug interactions, warnings, contraindications, and boxed warnings."}
          </p>
        </div>

        {/* Keyed by region so switching US <-> BR cleanly clears chips, search state, and results */}
        <InteractionChecker key={region} region={region} />
      </main>

      <DisclaimerBar region={region} />
    </div>
  );
}
