// Minimal error reporting to Sentry, without the Sentry SDK (the SDK would add
// hundreds of KB and CPU time to every Worker start). Works on the server and in
// the browser. Never throws, never sends emails, passwords or query strings.

type Ctx = { runtime: "server" | "browser"; path?: string; digest?: string; userId?: string };

type Dsn = { endpoint: string; dsn: string };

export function parseDsn(dsn: string | undefined): Dsn | null {
  const m = /^https:\/\/([0-9a-f]+)@([a-z0-9.-]+)\/(\d+)$/.exec(dsn ?? "");
  if (!m) return null;
  const [, key, host, project] = m;
  return {
    dsn: dsn!,
    endpoint: `https://${host}/api/${project}/envelope/?sentry_key=${key}&sentry_version=7&sentry_client=yahia-academy%2F1`,
  };
}

const CONFIG = parseDsn(process.env.NEXT_PUBLIC_SENTRY_DSN);

function stripQuery(path: string | undefined) {
  return path ? path.split(/[?#]/)[0].slice(0, 300) : undefined;
}

export function buildEnvelope(error: unknown, ctx: Ctx, dsn: string, now = new Date()): string {
  const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Non-Error thrown");
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const path = stripQuery(ctx.path);
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: "javascript",
    level: "error",
    environment: process.env.NODE_ENV === "production" ? "production" : "development",
    tags: { runtime: ctx.runtime, ...(path ? { path } : {}), ...(ctx.digest ? { digest: ctx.digest } : {}) },
    ...(ctx.userId ? { user: { id: ctx.userId } } : {}),
    ...(path ? { transaction: path } : {}),
    exception: { values: [{ type: err.name || "Error", value: err.message.slice(0, 1000) }] },
    extra: { stack: (err.stack ?? "").slice(0, 8000) },
  };
  return [
    JSON.stringify({ event_id: eventId, sent_at: now.toISOString(), dsn }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
}

let browserBudget = 5; // at most 5 reports per page load

export async function reportError(error: unknown, ctx: Ctx): Promise<void> {
  if (!CONFIG) return;
  if (ctx.runtime === "browser" && browserBudget-- <= 0) return;
  try {
    await fetch(CONFIG.endpoint, {
      method: "POST",
      body: buildEnvelope(error, ctx, CONFIG.dsn),
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      keepalive: ctx.runtime === "browser",
    });
  } catch {
    // monitoring must never break the app
  }
}
