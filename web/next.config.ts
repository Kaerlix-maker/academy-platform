import type { NextConfig } from "next";

// Content-Security-Policy: where the browser may load from / send data to.
// Supabase (API + storage), Sentry (error reports), R2 (video upload/playback),
// YouTube embeds. Next.js needs inline scripts/styles.
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const sentry = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").origin; } catch { return ""; }
})();
const r2 = ["https://*.r2.cloudflarestorage.com", process.env.R2_ENDPOINT ?? ""].filter(Boolean).join(" ");
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase}`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabase} ${supabase.replace("https://", "wss://")} ${sentry} ${r2}`,
  `media-src 'self' blob: ${r2}`,
  "frame-src https://www.youtube-nocookie.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
