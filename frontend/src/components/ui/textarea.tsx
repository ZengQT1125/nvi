import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-24 w-full rounded-[16px] border border-[var(--border-strong)] bg-[var(--glass-input)] px-3.5 py-2.5 text-[13px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--glass-specular)] backdrop-blur-md outline-none transition-all placeholder:text-[var(--text-tertiary)] focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--ring-soft)] disabled:cursor-not-allowed disabled:opacity-65",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
