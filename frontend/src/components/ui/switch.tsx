"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

function Switch({ checked, onCheckedChange, className }: { checked: boolean; onCheckedChange: (checked: boolean) => void; className?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 shadow-inner transition-colors duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--ring-soft)]",
        checked ? "bg-[var(--primary)]" : "bg-[var(--toggle-off)]",
        className,
      )}
    >
      <span
        className={cn(
          "inline-block h-6 w-6 transform rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.22)] transition-transform duration-200",
          checked ? "translate-x-5" : "translate-x-0",
        )}
      />
    </button>
  );
}

export { Switch };
