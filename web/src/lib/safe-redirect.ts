// Where to send the user after login / an email link: internal paths only.
// Rejects "//evil.com", "/\evil.com" and "/<tab>/evil.com" (browsers treat "\" as "/"
// and strip tabs/newlines), and anything that would resolve to another origin.
export function safeNext(value: unknown, fallback = "/dashboard"): string {
  if (typeof value !== "string" || value.length > 500) return fallback;
  if (!value.startsWith("/") || /[\\\u0000-\u001f\u007f\s]/.test(value)) return fallback;
  try {
    const url = new URL(value, "https://internal.invalid");
    if (url.origin !== "https://internal.invalid") return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
