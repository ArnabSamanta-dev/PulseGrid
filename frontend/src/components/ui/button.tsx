import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[6px] text-[13px] font-semibold transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-[#E11D48] text-white hover:bg-[#9F1239]",
        secondary:
          "bg-[#0E7490] text-white hover:bg-[#0369A1]",
        outline:
          "border border-[#293548] bg-[#111827] text-[#F1F5F9] hover:bg-[#1E293B]",
        ghost: "text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F1F5F9]",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 rounded-[6px] px-3 text-xs",
        lg: "h-12 px-5 text-sm",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = "Button";
