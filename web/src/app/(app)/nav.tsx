"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, LogOut, ShieldCheck } from "lucide-react";
import { signOut } from "../(auth)/actions";

type Item = { href: string; label: string; icon: "grid" | "shield" };

const ICONS = { grid: LayoutGrid, shield: ShieldCheck };

export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  const link = (item: Item, compact: boolean) => {
    const Icon = ICONS[item.icon];
    const active = path === item.href || path.startsWith(item.href + "/");
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 font-medium transition-colors ${
          active ? "bg-white/85 text-board-strong" : "text-ink hover:bg-white/50"
        } ${compact ? "flex-col gap-0.5 px-4 py-1.5 text-xs" : ""}`}
      >
        <Icon aria-hidden className="h-5 w-5" />
        <span>{item.label}</span>
      </Link>
    );
  };

  return (
    <>
      {/* Desktop: rail on the right (start side in RTL) */}
      <nav aria-label="القائمة الرئيسية" className="glass sticky top-4 hidden h-[calc(100dvh-2rem)] w-56 shrink-0 flex-col gap-1 rounded-3xl p-3 md:flex">
        {items.map((i) => link(i, false))}
        <form action={signOut} className="mt-auto">
          <button type="submit" className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 font-medium text-ink-soft hover:bg-white/50">
            <LogOut aria-hidden className="h-5 w-5" /> تسجيل الخروج
          </button>
        </form>
      </nav>

      {/* Mobile: floating dock at the bottom */}
      <nav aria-label="القائمة الرئيسية" className="glass glass-strong fixed inset-x-4 bottom-4 z-20 flex justify-around rounded-3xl p-1.5 md:hidden">
        {items.map((i) => link(i, true))}
        <form action={signOut}>
          <button type="submit" className="flex flex-col items-center gap-0.5 rounded-2xl px-4 py-1.5 text-xs font-medium text-ink-soft">
            <LogOut aria-hidden className="h-5 w-5" /> خروج
          </button>
        </form>
      </nav>
    </>
  );
}
