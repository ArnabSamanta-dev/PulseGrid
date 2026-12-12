"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  FlaskConical,
  Radar,
  Radio,
  Smartphone,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  {
    href: "/sentinel",
    label: "Sentinel",
    icon: Smartphone,
  },
  {
    href: "/command",
    label: "Command",
    icon: Radio,
  },
  {
    href: "/radar",
    label: "Radar",
    icon: Radar,
  },
  {
    href: "/validation",
    label: "Benchmark",
    icon: FlaskConical,
  },
];

export function TopNav() {
  const pathname = usePathname();

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#293548] bg-[#111827]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <Link href="/sentinel" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#293548] bg-[#162032] text-[#FB7185]">
              <Activity className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold leading-tight tracking-tight text-[#F1F5F9]">
                PulseGrid
              </span>
              <span className="text-[11px] font-semibold tracking-wide text-[#94A3B8]">
                Golden-Hour Trauma Network
              </span>
            </div>
          </Link>

          <nav
            aria-label="Primary Views"
            className="hidden items-center gap-1 rounded-lg border border-[#293548] bg-[#162032] p-1 md:flex"
          >
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-1.5 rounded-[6px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors duration-100",
                    active
                      ? "border border-[#293548] bg-[#293548] text-[#F1F5F9]"
                      : "text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F1F5F9]"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4",
                      active ? "text-[#FB7185]" : "text-[#94A3B8]"
                    )}
                  />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 rounded-full border border-[#293548] bg-[#162032] px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
            <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold tabular-nums text-[#22D3EE]">
              System Live
            </span>
          </div>
        </div>
      </header>

      {/* Thumb-friendly fixed bottom navigation bar on mobile (< 768px) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-[#293548] bg-[#111827]/95 backdrop-blur md:hidden"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-colors",
                active ? "text-[#FB7185]" : "text-[#94A3B8] hover:text-[#F1F5F9]"
              )}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
