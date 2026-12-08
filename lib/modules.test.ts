import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS } from "./auth/permissions";
import { visibleComingSoon } from "./coming-soon";
import { firmFormSchema, isIntraState, stateFromGstin } from "./firms";
import { isModuleOn, LEGACY_MODULES, moduleOfPath, moduleOfPermission, withoutOffModules } from "./modules";

describe("module switches", () => {
  it("existing sites keep every module they had", () => {
    for (const k of LEGACY_MODULES) expect(isModuleOn(null, k)).toBe(true);
    expect(isModuleOn(null, "sales")).toBe(false);
  });
  it("Home and Settings can never be switched off", () => {
    expect(isModuleOn([], "home")).toBe(true);
    expect(isModuleOn([], "settings")).toBe(true);
  });
  it("every permission of an off module is removed", () => {
    const all = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, true]));
    const g = withoutOffModules(all, ["sales", "inventory", "customers"]);
    expect(Object.keys(g).some((p) => p.startsWith("quotes.") || p.startsWith("crm.") || p.startsWith("orders.") || p.startsWith("planning.") || p.startsWith("ratecard."))).toBe(false);
    expect(g["sales.create"]).toBe(true);
    expect(g["stock.receive"]).toBe(true);
    expect(g["users.manage"]).toBe(true);
    expect(g["money.stock_costs"]).toBe(true);
  });
  it("knows which module a permission and a page belong to", () => {
    expect(moduleOfPermission("quotes.edit")).toBe("quotations");
    expect(moduleOfPermission("insights.crm")).toBe("crm");
    expect(moduleOfPermission("inventory.use_own_jobs")).toBe("planning");
    expect(moduleOfPermission("suppliers.view")).toBe("inventory");
    expect(moduleOfPermission("money.sale_prices")).toBeNull();
    expect(moduleOfPath("/quotations/new")).toBe("quotations");
    expect(moduleOfPath("/u/RT-101")).toBe("scan");
    expect(moduleOfPath("/settings/modules")).toBe("settings");
  });
  it("Coming soon: the dealer list has 12 modules in order, and hides plans whose modules are all off", () => {
    const dealer = visibleComingSoon("dealer", ["sales", "interfirm", "inventory", "warranty", "expenses", "customers"]);
    expect(dealer.map((m) => m.name)).toEqual([
      "Subsidy & MahaDBT cases",
      "Refunds, customer advances, interfirm settlement & bank matching",
      "Firm accounts & ledgers",
      "Corrections, returns & credit notes",
      "CA registers & exports",
      "Warranty claims to the maker, parts used & paid service bills",
      "E-way bill made straight from the app (needs a GST Suvidha Provider account)",
      "E-invoice (IRN), if any firm's yearly turnover is above ₹5 crore",
      "Salary slips",
      "GST bill for crane hire (if the CA says it's needed)",
      "Tally sync",
      "Purchase orders & approvals",
    ]);
    const lab = visibleComingSoon("lab", ["inventory"]);
    expect(lab.some((m) => m.slug === "customer-portal")).toBe(false); // Quotations, Orders and Planning are off
    expect(lab.some((m) => m.slug === "purchase")).toBe(true);
  });
});

describe("firms", () => {
  it("state comes from the GSTIN; CGST + SGST in the same state, IGST across states", () => {
    expect(stateFromGstin("27AAKFV1234B1Z2")).toBe("27");
    expect(stateFromGstin("27AAKFV")).toBeNull();
    expect(isIntraState("27", "27")).toBe(true);
    expect(isIntraState("27", "29")).toBe(false);
    expect(isIntraState("27", null)).toBe(true);
  });
  it("checks the firm's details with plain messages", () => {
    const base = { code: "b2", shortName: "Branch 2", legalName: "Viraj Agro Products, Branch 2", address: "Market Yard, Baramati", salesPrefix: "B2", purchasePrefix: "B2/PUR", deliveryPrefix: "B2/DN", expensePrefix: "B2/EXP" };
    const ok = firmFormSchema.parse({ ...base, gstin: "27AAKFV1234B1Z2" });
    expect(ok).toMatchObject({ code: "B2", stateCode: "27" });
    expect(firmFormSchema.safeParse({ ...base, gstin: "99AAKFV1234B1Z2" }).error?.issues[0].message).toMatch(/not a valid state code/);
    expect(firmFormSchema.safeParse({ ...base, gstin: "", stateCode: "" }).error?.issues[0].message).toMatch(/choose the state/);
    expect(firmFormSchema.safeParse({ ...base, salesPrefix: "B 2" }).error?.issues[0].message).toMatch(/only letters, numbers/);
  });
});
