import { describe, expect, it } from "vitest";
import { groupRip, nextPeriod, periodOf } from "@/lib/period";

describe("periods", () => {
  it("uses Algeria time at month boundaries", () => {
    // 23:30 UTC on 31 Oct is already 00:30 on 1 Nov in Algeria
    expect(periodOf(new Date("2026-10-31T23:30:00Z"))).toBe("2026-11-01");
    expect(periodOf(new Date("2026-10-31T22:30:00Z"))).toBe("2026-10-01");
  });
  it("rolls over the year", () => {
    expect(nextPeriod("2026-12-01")).toBe("2027-01-01");
    expect(nextPeriod("2026-10-01")).toBe("2026-11-01");
  });
  it("groups a RIP for reading", () => {
    expect(groupRip("00799999000012345678")).toBe("0079 9999 0000 1234 5678");
  });
});
