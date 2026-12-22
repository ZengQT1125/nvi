import * as React from "react";

import { cn } from "@/lib/utils";

function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      data-slot="select"
      className={cn(
        "h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--ring-soft)] disabled:cursor-not-allowed disabled:bg-[var(--bg-muted)] disabled:text-[var(--text-tertiary)]",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export { Select };
