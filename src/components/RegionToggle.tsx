"use client";

import { useRef } from "react";
import { translations } from "@/lib/i18n";
import type { Region } from "@/lib/types";

interface RegionToggleProps {
  region: Region;
  onChange: (region: Region) => void;
  disabled?: boolean;
}

const OPTIONS: Array<{ value: Region; label: string }> = [
  {
    value: "us",
    label: "US (FDA)",
  },
  {
    value: "br",
    label: "BR (ANVISA)",
  },
];

export function RegionToggle({
  region,
  onChange,
  disabled = false,
}: RegionToggleProps) {
  const t = translations[region].regionToggle;
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    if (disabled) return;

    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % OPTIONS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + OPTIONS.length) % OPTIONS.length;
    }

    if (nextIndex === null) return;

    event.preventDefault();
    const nextOption = OPTIONS[nextIndex];
    radioRefs.current[nextIndex]?.focus();
    if (nextOption.value !== region) {
      onChange(nextOption.value);
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={t.ariaLabel}
      className="inline-flex items-center rounded-md border border-border bg-paper p-0.5 text-xs"
    >
      {OPTIONS.map((option, index) => {
        const isActive = region === option.value;
        const title = option.value === "us" ? t.usTitle : t.brTitle;
        return (
          <button
            key={option.value}
            ref={(el) => {
              radioRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isActive}
            tabIndex={isActive ? 0 : -1}
            disabled={disabled}
            title={title}
            onClick={() => {
              if (!isActive && !disabled) onChange(option.value);
            }}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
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
