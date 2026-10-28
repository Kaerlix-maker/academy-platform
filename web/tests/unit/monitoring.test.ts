import { describe, expect, it } from "vitest";
import { buildEnvelope, parseDsn } from "@/lib/monitoring";

const DSN = "https://abc123@o1.ingest.de.sentry.io/42";

describe("parseDsn", () => {
  it("builds the envelope endpoint", () => {
    expect(parseDsn(DSN)?.endpoint).toBe(
      "https://o1.ingest.de.sentry.io/api/42/envelope/?sentry_key=abc123&sentry_version=7&sentry_client=yahia-academy%2F1",
    );
  });
  it("ignores missing or malformed DSNs", () => {
    expect(parseDsn(undefined)).toBeNull();
    expect(parseDsn("http://abc@o1.sentry.io/42")).toBeNull();
    expect(parseDsn("https://o1.sentry.io/42")).toBeNull();
  });
});

describe("buildEnvelope", () => {
  it("is three JSON lines: header, item header, event", () => {
    const lines = buildEnvelope(new TypeError("boom"), { runtime: "server", path: "/teacher?email=x@y.dz#t", userId: "u1" }, DSN).split("\n");
    expect(lines).toHaveLength(3);
    const [head, item, event] = lines.map((l) => JSON.parse(l));
    expect(head.dsn).toBe(DSN);
    expect(head.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(item).toEqual({ type: "event" });
    expect(event.event_id).toBe(head.event_id);
    expect(event.exception.values[0]).toEqual({ type: "TypeError", value: "boom" });
    expect(event.tags).toMatchObject({ runtime: "server", path: "/teacher" }); // query string dropped
    expect(JSON.stringify(event)).not.toContain("x@y.dz");
    expect(event.user).toEqual({ id: "u1" });
  });
  it("accepts non-Error values", () => {
    const event = JSON.parse(buildEnvelope("plain text", { runtime: "browser" }, DSN).split("\n")[2]);
    expect(event.exception.values[0].value).toBe("plain text");
  });
});
