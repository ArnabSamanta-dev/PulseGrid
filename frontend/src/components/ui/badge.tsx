import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide tabular-nums transition-colors",
  {
    variants: {
      variant: {
        critical: "border-[#E11D48]/50 bg-[#E11D48] text-white",
        success: "border-[#10B981]/50 bg-[#10B981] text-[#052E16]",
        warning: "border-[#F59E0B]/50 bg-[#F59E0B] text-[#0B1120]",
        cyan: "border-[#22D3EE]/40 bg-[#0E7490] text-white",
        neutral: "border-[#293548] bg-[#1E293B] text-[#F1F5F9]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
