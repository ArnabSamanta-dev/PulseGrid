"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, FlaskConical, Radar, Radio, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  {
    href: "/sentinel",
    label: "Sentinel",
    subtitle: "Victim Telemetry",
    icon: Smartphone,
  },
  {
    href: "/command",
    label: "Command",
    subtitle: "Hospital & EMS",
    icon: Radio,
  },
  {
    href: "/radar",
    label: "Radar",
    subtitle: "Good Samaritan",
    icon: Radar,
  },
  {
    href: "/validation",
    label: "Validation",
    subtitle: "Adaption Benchmark",
    icon: FlaskConical,
  },
];

export function TopNav() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-50 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/sentinel" className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-500/40 bg-red-500/15 text-red-500">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-wider text-white">
                PULSEGRID
              </span>
              <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-red-400">
                SOS
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              Emergency Crash Response Platform
            </p>
          </div>
        </Link>

        <nav className="flex items-center gap-2">
          {NAV_ITEMS.map(({ href, label, subtitle, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "border-red-500/50 bg-red-500/15 text-white"
                    : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4",
                    active ? "text-red-400" : "text-zinc-500"
                  )}
                />
                <span>{label}</span>
                <span className="hidden text-xs text-zinc-500 lg:inline">
                  · {subtitle}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
