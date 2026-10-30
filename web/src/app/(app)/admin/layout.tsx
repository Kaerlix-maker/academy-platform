import Link from "next/link";
import { requireAdmin } from "@/lib/auth";

const TABS = [
  { href: "/admin", label: "المدفوعات" },
  { href: "/admin/teachers", label: "مستحقات الأساتذة" },
  { href: "/admin/users", label: "الحسابات" },
  { href: "/admin/video", label: "الفيديو" },
  { href: "/admin/settings", label: "الإعدادات" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <>
      <nav aria-label="أقسام الإدارة" className="glass flex gap-1 overflow-x-auto rounded-full p-1.5">
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} className="shrink-0 rounded-full px-4 py-2 text-sm font-medium hover:bg-white/10">
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}
