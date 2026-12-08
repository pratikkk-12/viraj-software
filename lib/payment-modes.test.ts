import { describe, expect, it } from "vitest";
import { bankLabel, linesTotal, modeInfo, modeLabel, NEW_MODES, paymentLinesProblem } from "./payment-modes";

const BANK = "00000000-0000-4000-8000-0000000000b1";

describe("payment modes", () => {
  it("offers Cash, UPI, RTGS and NEFT for new entries, and names old entries plainly", () => {
    expect(NEW_MODES).toEqual(["CASH", "UPI", "RTGS", "NEFT"]);
    expect(modeLabel("OLD_BANK")).toBe("Bank transfer (old entry)");
    expect(modeInfo("NEFT")?.group).toBe("Bank");
    expect(modeInfo("UPI")?.group).toBe("UPI");
  });

  it("shows a bank account as its nickname and the last 4 digits only", () => {
    expect(bankLabel({ nickname: "SBI Current", accountNo: "3920 1144 4417" })).toBe("SBI Current ••4417");
  });

  it("three lines (Cash + UPI + NEFT) add up exactly in paise", () => {
    const lines = [
      { mode: "CASH", amountPaise: 30_000_33 },
      { mode: "UPI", amountPaise: 12_345_67, bankAccountId: BANK },
      { mode: "NEFT", amountPaise: 35_654_00, bankAccountId: BANK, reference: "UTR123" },
    ];
    expect(paymentLinesProblem(lines)).toBeNull();
    expect(linesTotal(lines)).toBe(78_000_00);
  });

  it("refuses Cash with a bank account, and RTGS or NEFT without a reference or bank account", () => {
    expect(paymentLinesProblem([{ mode: "CASH", amountPaise: 100, bankAccountId: BANK }])).toMatch(/Cash doesn't go into a bank account/);
    expect(paymentLinesProblem([{ mode: "RTGS", amountPaise: 100, bankAccountId: BANK }])).toMatch(/UTR number for RTGS/);
    expect(paymentLinesProblem([{ mode: "NEFT", amountPaise: 100, bankAccountId: BANK, reference: "  " }])).toMatch(/UTR number for NEFT/);
    expect(paymentLinesProblem([{ mode: "UPI", amountPaise: 100 }])).toMatch(/which bank account/);
    expect(paymentLinesProblem([{ mode: "UPI", amountPaise: 100, bankAccountId: BANK }])).toBeNull();
  });

  it("refuses old modes, zero and part-paise amounts for new entries", () => {
    expect(paymentLinesProblem([{ mode: "OLD_BANK", amountPaise: 100 }])).toMatch(/payment mode/);
    expect(paymentLinesProblem([{ mode: "CASH", amountPaise: 0 }])).toMatch(/amount/);
    expect(paymentLinesProblem([{ mode: "CASH", amountPaise: 10.5 }])).toMatch(/amount/);
  });
});
