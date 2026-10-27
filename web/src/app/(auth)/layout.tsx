import { Brand } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-4 py-10">
      <div className="text-center"><Brand size="lg" /></div>
      <div className="glass rounded-3xl p-6 sm:p-8">{children}</div>
    </main>
  );
}
