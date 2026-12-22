import * as React from "react";
import { Input as InputPrimitive } from "@base-ui/react/input";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-[14px] border border-[var(--border-strong)] bg-[var(--glass-input)] px-3.5 py-2 text-[13px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--glass-specular)] backdrop-blur-md outline-none transition-all placeholder:text-[var(--text-tertiary)] focus-visible:border-[var(--primary)] focus-visible:ring-4 focus-visible:ring-[var(--ring-soft)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-65",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
