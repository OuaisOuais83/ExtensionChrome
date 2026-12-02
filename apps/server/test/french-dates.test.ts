// Review fix 5 (2026-12-02): French writes the first day of a month as an ordinal, « 1er décembre
// 2026 », never « 1 décembre 2026 ». One formatter (fmtDay) carries the rule for every page; the
// list of connected Claudes, which had its own Intl formatter, goes through it too.
import { describe, expect, it } from "vitest";
import { fmtDay, fmtTime } from "../src/ui/page.tsx";

// Noon UTC keeps the Paris calendar day equal to the UTC one in every season.
const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

describe("fmtDay", () => {
  it("writes the first of the month as « 1er »", () => {
    expect(fmtDay(at("2026-12-01"))).toBe("1er décembre 2026");
    expect(fmtDay(at("2027-01-01"))).toBe("1er janvier 2027");
  });

  it("leaves every other day a plain number", () => {
    expect(fmtDay(at("2026-12-02"))).toBe("2 décembre 2026");
    expect(fmtDay(at("2026-12-11"))).toBe("11 décembre 2026");
    expect(fmtDay(at("2026-12-21"))).toBe("21 décembre 2026");
    expect(fmtDay(at("2026-12-31"))).toBe("31 décembre 2026");
  });

  it("follows the Paris calendar day, not the UTC one", () => {
    // 23:30 UTC on 30 November is 00:30 on 1 December in Paris.
    expect(fmtDay(Date.parse("2026-11-30T23:30:00Z"))).toBe(
      "1er décembre 2026",
    );
    expect(fmtTime(Date.parse("2026-11-30T23:30:00Z"))).toBe("00:30");
  });
});
