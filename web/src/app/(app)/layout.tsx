import { Brand } from "@/components/brand";
import { requireUser } from "@/lib/auth";
import { Nav } from "./nav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const home = user.accountType === "teacher" ? "/teacher" : user.accountType === "parent" ? "/parent" : "/student";
  const items = [
    { href: home, label: user.accountType === "teacher" ? "أكاديميتي" : user.accountType === "parent" ? "أبنائي" : "أقسامي", icon: "grid" as const },
    ...(user.accountType === "teacher" ? [{ href: "/teacher/earnings", label: "مداخيلي", icon: "wallet" as const }] : []),
    ...(user.accountType === "student" && !user.isAdmin ? [{ href: "/student/schedule", label: "جدولي", icon: "calendar" as const }] : []),
    ...(user.isAdmin ? [{ href: "/admin", label: "الإدارة", icon: "shield" as const }] : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl gap-5 px-4 pb-28 pt-4 md:pb-6">
      <Nav items={items} />
      <div className="min-w-0 flex-1 space-y-5">
        <header className="flex items-center justify-between gap-3">
          <Brand />
          <p className="truncate text-sm text-ink-soft">
            {user.fullName} · {user.isAdmin ? "مدير" : user.accountType === "teacher" ? "أستاذ" : user.accountType === "parent" ? "وليّ أمر" : "طالب"}
          </p>
        </header>
        {children}
      </div>
    </div>
  );
}
