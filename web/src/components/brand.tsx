import Link from "next/link";

export function Brand({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 font-bold">
      <span
        aria-hidden
        className={`grid place-items-center rounded-xl bg-white text-black ${size === "lg" ? "h-11 w-11 text-xl" : "h-9 w-9 text-lg"}`}
      >
        أ
      </span>
      <span className={size === "lg" ? "text-xl" : "text-base"}>منصة الأكاديميات</span>
    </Link>
  );
}
