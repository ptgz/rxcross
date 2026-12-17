"use client";

import type { Region } from "@/lib/types";

interface RegionToggleProps {
  region: Region;
  onChange: (region: Region) => void;
}

const OPTIONS: Array<{ value: Region; label: string; title: string }> = [
  {
    value: "us",
    label: "US (FDA)",
    title: "Switch to United States FDA labels (RxNorm & openFDA)",
  },
  {
    value: "br",
    label: "BR (ANVISA)",
    title: "Switch to Brazilian ANVISA bulas (via Prescri API)",
  },
];

export function RegionToggle({ region, onChange }: RegionToggleProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Drug labeling region"
      className="inline-flex items-center rounded-md border border-border bg-paper p-0.5 text-xs"
    >
      {OPTIONS.map((option) => {
        const isActive = region === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            title={option.title}
            onClick={() => {
              if (!isActive) onChange(option.value);
            }}
            className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 transition-colors ${
              isActive
                ? "bg-surface font-medium text-ink shadow-[0_1px_2px_rgba(20,34,32,0.08)]"
                : "text-muted hover:text-ink"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full transition-colors ${
                isActive ? "bg-accent" : "bg-border-strong"
              }`}
            />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
