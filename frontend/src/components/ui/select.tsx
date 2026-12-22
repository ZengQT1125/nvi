import * as React from "react";

import { cn } from "@/lib/utils";

function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      data-slot="select"
      className={cn(
        "h-10 w-full rounded-[14px] border border-[var(--border-strong)] bg-[var(--glass-input)] px-3.5 text-[13px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--glass-specular)] backdrop-blur-md outline-none transition-all focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--ring-soft)] disabled:cursor-not-allowed disabled:opacity-65",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export { Select };
