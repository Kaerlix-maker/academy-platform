"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, LayoutGrid, LogOut, ShieldCheck, Wallet } from "lucide-react";
import { signOut } from "../(auth)/actions";

type Item = { href: string; label: string; icon: "grid" | "shield" | "wallet" | "calendar" };

const ICONS = { grid: LayoutGrid, shield: ShieldCheck, wallet: Wallet, calendar: CalendarDays };

// The most specific matching link is the active one (/teacher/earnings beats /teacher).
function activeHref(items: Item[], path: string) {
  return items
    .filter((i) => path === i.href || path.startsWith(i.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

function NavLink({ item, active }: { item: Item; active: boolean }) {
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`flex flex-col items-center gap-1 rounded-2xl px-3 py-2 text-[0.7rem] font-medium transition-colors ${
        active ? "bg-white/15 text-white" : "text-ink hover:bg-white/10"
      }`}
    >
      <Icon aria-hidden className="h-5 w-5" />
      <span>{item.label}</span>
    </Link>
  );
}

function SignOutButton() {
  return (
    <form action={signOut}>
      <button
        type="submit"
        className="flex w-full flex-col items-center gap-1 rounded-2xl px-3 py-2 text-[0.7rem] font-medium text-ink-soft hover:bg-white/10"
      >
        <LogOut aria-hidden className="h-5 w-5" />
        <span>خروج</span>
      </button>
    </form>
  );
}

export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  const current = activeHref(items, path);
  return (
    <>
      {/* Desktop: slim icon rail on the start side (right in RTL) */}
      <nav
        aria-label="القائمة الرئيسية"
        className="glass sticky top-4 hidden h-[calc(100dvh-2rem)] w-20 shrink-0 flex-col items-stretch gap-1 rounded-[1.75rem] p-2 md:flex"
      >
        {items.map((i) => <NavLink key={i.href} item={i} active={i.href === current} />)}
        <div className="mt-auto"><SignOutButton /></div>
      </nav>

      {/* Phone: floating dock */}
      <nav
        aria-label="القائمة الرئيسية"
        className="glass fixed inset-x-0 bottom-4 z-20 mx-auto flex w-fit gap-1 rounded-full px-2 py-1.5 md:hidden"
      >
        {items.map((i) => <NavLink key={i.href} item={i} active={i.href === current} />)}
        <SignOutButton />
      </nav>
    </>
  );
}
