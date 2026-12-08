import { describe, expect, it } from "vitest";
import { lineIncentivePaise, ruleApplies, ruleText } from "./incentives";

describe("incentive rules", () => {
  it("fixed: amount per unit sold", () => {
    expect(lineIncentivePaise({ kind: "FIXED", amountPaise: 500_00, pct: null }, { qty: "2", taxablePaise: 1_30_000_00 })).toBe(1_000_00);
    expect(lineIncentivePaise({ kind: "FIXED", amountPaise: 33_33, pct: null }, { qty: "1.5", taxablePaise: 0 })).toBe(50_00); // 49.995 → 50.00
  });
  it("percent of the taxable value, rounded to the paisa", () => {
    expect(lineIncentivePaise({ kind: "PCT", amountPaise: 0, pct: "1.50" }, { qty: "1", taxablePaise: 66_101_69 })).toBe(991_53); // 991.5254
    expect(lineIncentivePaise({ kind: "PCT", amountPaise: 0, pct: "0.1" }, { qty: "3", taxablePaise: 1_00_00 })).toBe(10);
  });
  it("applies only when on and from its date", () => {
    const r = { kind: "FIXED", amountPaise: 1, pct: null, isActive: true, fromDate: "2026-04-01" };
    expect(ruleApplies(r, "2026-03-31")).toBe(false);
    expect(ruleApplies(r, "2026-04-01")).toBe(true);
    expect(ruleApplies({ ...r, isActive: false }, "2026-05-01")).toBe(false);
  });
  it("reads plainly", () => {
    expect(ruleText({ kind: "FIXED", amountPaise: 500_00, pct: null })).toBe("₹500 per unit");
    expect(ruleText({ kind: "PCT", amountPaise: 0, pct: "1.50" })).toBe("1.5% of the price before GST");
  });
});
