"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, LogOut, ShieldCheck } from "lucide-react";
import { signOut } from "../(auth)/actions";

type Item = { href: string; label: string; icon: "grid" | "shield" };

const ICONS = { grid: LayoutGrid, shield: ShieldCheck };

function NavLink({ item, path }: { item: Item; path: string }) {
  const Icon = ICONS[item.icon];
  const active = path === item.href || path.startsWith(item.href + "/");
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`flex flex-col items-center gap-1 rounded-2xl px-3 py-2 text-[0.7rem] font-medium transition-colors ${
        active ? "bg-white/80 text-board-strong shadow-sm" : "text-ink hover:bg-white/40"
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
        className="flex w-full flex-col items-center gap-1 rounded-2xl px-3 py-2 text-[0.7rem] font-medium text-ink-soft hover:bg-white/40"
      >
        <LogOut aria-hidden className="h-5 w-5" />
        <span>خروج</span>
      </button>
    </form>
  );
}

export function Nav({ items }: { items: Item[] }) {
  const path = usePathname();
  return (
    <>
      {/* Desktop: slim icon rail on the start side (right in RTL) */}
      <nav
        aria-label="القائمة الرئيسية"
        className="glass sticky top-4 hidden h-[calc(100dvh-2rem)] w-20 shrink-0 flex-col items-stretch gap-1 rounded-[1.75rem] p-2 md:flex"
      >
        {items.map((i) => <NavLink key={i.href} item={i} path={path} />)}
        <div className="mt-auto"><SignOutButton /></div>
      </nav>

      {/* Phone: floating dock */}
      <nav
        aria-label="القائمة الرئيسية"
        className="glass fixed inset-x-0 bottom-4 z-20 mx-auto flex w-fit gap-1 rounded-full px-2 py-1.5 md:hidden"
      >
        {items.map((i) => <NavLink key={i.href} item={i} path={path} />)}
        <SignOutButton />
      </nav>
    </>
  );
}
