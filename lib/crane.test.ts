import { describe, expect, it } from "vitest";
import { craneAmountPaise, qtyWords } from "./crane";

describe("crane amounts", () => {
  it("hours × rate is exact in paise", () => {
    expect(craneAmountPaise("HOURS", "3.5", 1_800_00)).toBe(6_300_00);
    expect(craneAmountPaise("HOURS", "0.33", 1_234_57)).toBe(407_41); // 407.4081 → 407.41
    expect(craneAmountPaise("HOURS", "0.1", 10)).toBe(1);
    expect(craneAmountPaise("DAYS", "2", 9_500_00)).toBe(19_000_00);
  });
  it("fixed is the rate itself", () => {
    expect(craneAmountPaise("FIXED", "7", 4_000_00)).toBe(4_000_00);
  });
  it("reads plainly", () => {
    expect(qtyWords("HOURS", "3.50")).toBe("3.5 hours");
    expect(qtyWords("DAYS", "1")).toBe("1 day");
    expect(qtyWords("FIXED", "")).toBe("Fixed");
  });
});
