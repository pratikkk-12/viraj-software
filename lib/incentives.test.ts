import { describe, expect, it } from "vitest";
import { linePoints, pointsText, ruleApplies, ruleText, suggestedPaise, validPoints, visitPointsOf } from "./incentives";

describe("points rules", () => {
  it("points per unit sold, rounded to a whole point", () => {
    expect(linePoints(500, "2")).toBe(1000);
    expect(linePoints(33, "1.5")).toBe(50); // 49.5 → 50
    expect(linePoints(0, "3")).toBe(0);
  });
  it("applies only when on, from its date, and above zero", () => {
    const r = { points: 300, isActive: true, fromDate: "2026-04-01" };
    expect(ruleApplies(r, "2026-03-31")).toBe(false);
    expect(ruleApplies(r, "2026-04-01")).toBe(true);
    expect(ruleApplies({ ...r, isActive: false }, "2026-05-01")).toBe(false);
    expect(ruleApplies({ ...r, points: 0 }, "2026-05-01")).toBe(false);
  });
  it("reads as points, never rupees", () => {
    expect(ruleText({ points: 500 })).toBe("500 points per unit");
    expect(pointsText(1)).toBe("1 point");
    expect(pointsText(12500)).toBe("12,500 points");
    expect(ruleText({ points: 500 })).not.toMatch(/₹/);
  });
  it("suggests rupees from the value of 1 point", () => {
    expect(suggestedPaise(1000, 100)).toBe(1_000_00);
    expect(suggestedPaise(250, 50)).toBe(125_00);
  });
  it("visit points default to 250 per type", () => {
    expect(visitPointsOf({})).toEqual({ WARRANTY_REPAIR: 250, FREE_SERVICE: 250, PAID_SERVICE: 250, INSTALLATION: 250 });
    expect(visitPointsOf({ FREE_SERVICE: 150, PAID_SERVICE: 0 })).toMatchObject({ FREE_SERVICE: 150, PAID_SERVICE: 0, WARRANTY_REPAIR: 250 });
  });
  it("whole points only", () => {
    expect(validPoints(1)).toBe(true);
    expect(validPoints(0)).toBe(false);
    expect(validPoints(2.5)).toBe(false);
    expect(validPoints(-5)).toBe(false);
  });
});
