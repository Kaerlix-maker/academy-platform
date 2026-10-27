import Link from "next/link";

// The Yahia mark: the word يحيى inside a yellow square, shared with the
// owner's other apps (Yahia RideShare) so both read as one family.
export function Brand({ size = "md" }: { size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-12 w-12 text-[0.95rem]" : "h-10 w-10 text-[0.8rem]";
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 font-bold" aria-label="منصة الأكاديميات من يحيى">
      <span aria-hidden className={`grid place-items-center rounded-xl bg-marker font-bold leading-none text-[#15130a] ${box}`}>
        يحيى
      </span>
      <span className={size === "lg" ? "text-xl" : "text-base"}>منصة الأكاديميات</span>
    </Link>
  );
}
