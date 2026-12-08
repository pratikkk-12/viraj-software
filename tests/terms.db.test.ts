/**
 * Phase 2: terms on invoices (Settings > Terms), against the Viraj demo data.
 */
import { and, eq } from "drizzle-orm";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, productByName } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (n === "erpone_firm" && firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));

const TODAY = "2026-11-20";
afterAll(async () => {
  await pool.end();
});

/** Every piece of text a PDF element tree would print (function components are called; PDF components use no hooks). */
function pdfText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(pdfText).join(" ");
  if (!isValidElement(node)) return "";
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (typeof el.type === "function") return pdfText((el.type as (p: unknown) => ReactNode)(el.props));
  return pdfText(el.props.children);
}

describe.skipIf(skip)("terms on invoices", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let oil: s.InvItem;
  let farmer: s.Customer;
  beforeAll(async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    oil = await productByName(db, "Gearbox oil 5 L");
    [farmer] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500004"));
    current = null;
    firmCookie = undefined;
  });

  async function bill(terms?: import("@/db/terms-writer").TermsChoice) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    return saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, lines: [{ itemId: oil.id, qty: "2", ratePaise: 1_450_00 }], terms }, { today: TODAY });
  }
  const saleRow = async (id: string) => (await db.select().from(s.sales).where(eq(s.sales.id, id)))[0];

  it("the demo gives every firm 'Standard' terms as the default for tax and interfirm invoices, with its own jurisdiction; Main Branch also has 'Subsidy sale'", async () => {
    const { termsSetsFor } = await import("@/db/terms-writer");
    for (const [code, place] of [["MB", "Baramati"], ["B2", "Indapur"], ["B3", "Daund"], ["B4", "Belagavi"]] as const) {
      for (const docType of ["TAX_INVOICE", "INTERFIRM_INVOICE"] as const) {
        const sets = await termsSetsFor(db, F[code].id, docType);
        const def = sets.find((t) => t.isDefault)!;
        expect(def.name).toBe("Standard");
        expect(def.lines).toHaveLength(4);
        expect(def.lines[3]).toBe(`Subject to ${place} jurisdiction. (sample, owner to confirm)`);
      }
      expect(await termsSetsFor(db, F[code].id, "QUOTATION")).toHaveLength(0);
    }
    expect((await termsSetsFor(db, F.MB.id, "TAX_INVOICE")).map((t) => t.name).sort()).toEqual(["Standard", "Subsidy sale"]);
  });

  it("a new bill gets its own firm's default; 'Change' picks another set; another firm's set is refused", async () => {
    const r = await bill();
    expect(await saleRow(r.id)).toMatchObject({ termsName: "Standard", termsLines: expect.arrayContaining(["Subject to Baramati jurisdiction. (sample, owner to confirm)"]) });
    const { resolveTerms } = await import("@/db/terms-writer");
    expect((await resolveTerms(db, F.B2.id, "TAX_INVOICE", undefined))?.lines[3]).toBe("Subject to Indapur jurisdiction. (sample, owner to confirm)");
    expect((await resolveTerms(db, F.B2.id, "INTERFIRM_INVOICE", undefined))?.name).toBe("Standard");
    const [subsidy] = await db.select().from(s.termsSets).where(and(eq(s.termsSets.firmId, F.MB.id), eq(s.termsSets.name, "Subsidy sale")));
    const r2 = await bill({ setId: subsidy.id });
    expect(await saleRow(r2.id)).toMatchObject({ termsName: "Subsidy sale", termsLines: subsidy.lines });
    await expect(resolveTerms(db, F.B2.id, "TAX_INVOICE", { setId: subsidy.id })).rejects.toThrow();
  });

  it("'Edit for this bill' keeps this bill's lines; changing the terms later never changes a saved bill, and the reprint shows the same terms", async () => {
    const { saveTermsSet, termsSetsFor } = await import("@/db/terms-writer");
    const r = await bill({ lines: ["Only this bill.", "Second line."] });
    expect(await saleRow(r.id)).toMatchObject({ termsName: "Standard (changed for this bill)", termsLines: ["Only this bill.", "Second line."] });
    const plain = await bill();
    const before = (await saleRow(plain.id)).termsLines;
    const std = (await termsSetsFor(db, F.MB.id, "TAX_INVOICE")).find((t) => t.isDefault)!;
    await saveTermsSet(db, std.id, { firmId: F.MB.id, docType: "TAX_INVOICE", name: "Standard", lines: ["A brand new line."], isDefault: true });
    expect((await saleRow(plain.id)).termsLines).toEqual(before);
    // The invoice (first print and reprint) reads the bill's own copy.
    const sales = await import("@/lib/sales-data");
    const { InvoicePdf } = await import("@/lib/pdf/invoice-pdf");
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const v = (await sales.getInvoiceView(plain.id))!;
    expect(v.terms?.lines).toEqual(before);
    const first = pdfText(InvoicePdf({ v }));
    const reprint = pdfText(InvoicePdf({ v: (await sales.getInvoiceView(plain.id))!, copyLabel: "Reprint (original number and date)" }));
    expect(first).toContain("Terms & conditions");
    for (const l of before!) {
      expect(first).toContain(l);
      expect(reprint).toContain(l);
    }
    expect(first).not.toContain("A brand new line.");
    expect(first).not.toContain("Subject to local jurisdiction");
    // The new default goes on the next bill.
    expect((await saleRow((await bill()).id)).termsLines).toEqual(["A brand new line."]);
    // Put it back for the other tests.
    await saveTermsSet(db, std.id, { firmId: F.MB.id, docType: "TAX_INVOICE", name: "Standard", lines: before!, isDefault: true });
  });

  it("a Salesperson changing the lines is refused on the server; a Branch manager may; picking another set needs no extra permission", async () => {
    const { saveAndDeliverAction } = await import("@/lib/actions/sales");
    const [subsidy] = await db.select().from(s.termsSets).where(and(eq(s.termsSets.firmId, F.MB.id), eq(s.termsSets.name, "Subsidy sale")));
    const input = (key: string, terms: { setId?: string | null; lines?: string[] | null }) => ({ customerId: farmer.id, requestKey: key, lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }], terms });
    firmCookie = F.MB.id;
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect(await saveAndDeliverAction(input("terms-sales-edit-1", { lines: ["No interest ever."] }))).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    const picked = await saveAndDeliverAction(input("terms-sales-pick-1", { setId: subsidy.id }));
    expect(picked).toMatchObject({ ok: true });
    if (picked.ok) expect((await saleRow(picked.data.id)).termsName).toBe("Subsidy sale");
    current = dealerUser("Branch manager", [F.MB.id], VIRAJ_MODULES);
    const edited = await saveAndDeliverAction(input("terms-bm-edit-1", { lines: ["Delivery at the farm."] }));
    expect(edited).toMatchObject({ ok: true });
    if (edited.ok) expect((await saleRow(edited.data.id)).termsLines).toEqual(["Delivery at the farm."]);
  });

  it("Settings > Terms: only terms.manage may add or change; one default per firm and document; a bad set is refused in plain words", async () => {
    const actions = await import("@/lib/actions/terms");
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect(await actions.saveTermsAction(null, { firmId: F.B3.id, docType: "TAX_INVOICE", name: "Mine", lines: ["x"] })).toMatchObject({ ok: false, message: expect.stringMatching(/^You don't have permission/) });
    current = dealerUser("Branch manager", [F.MB.id], VIRAJ_MODULES);
    expect(await actions.saveTermsAction(null, { firmId: F.B3.id, docType: "TAX_INVOICE", name: "Mine", lines: ["x"] })).toMatchObject({ ok: false });
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    expect(await actions.saveTermsAction(null, { firmId: F.B3.id, docType: "TAX_INVOICE", name: "Cash only", lines: Array.from({ length: 21 }, () => "line") })).toMatchObject({ ok: false, message: expect.stringContaining("20") });
    expect(await actions.saveTermsAction(null, { firmId: F.B3.id, docType: "TAX_INVOICE", name: "Cash only", lines: ["x".repeat(301)] })).toMatchObject({ ok: false });
    const added = await actions.saveTermsAction(null, { firmId: F.B3.id, docType: "TAX_INVOICE", name: "Cash only", lines: ["Cash or UPI only."] });
    expect(added).toMatchObject({ ok: true });
    if (!added.ok) return;
    expect(await actions.setDefaultTermsAction(added.data.id)).toMatchObject({ ok: true });
    const defaults = await db.select().from(s.termsSets).where(and(eq(s.termsSets.firmId, F.B3.id), eq(s.termsSets.docType, "TAX_INVOICE"), eq(s.termsSets.isDefault, true)));
    expect(defaults.map((d) => d.name)).toEqual(["Cash only"]);
    // Interfirm defaults are separate.
    const inter = await db.select().from(s.termsSets).where(and(eq(s.termsSets.firmId, F.B3.id), eq(s.termsSets.docType, "INTERFIRM_INVOICE"), eq(s.termsSets.isDefault, true)));
    expect(inter.map((d) => d.name)).toEqual(["Standard"]);
  });

  it("an interfirm invoice gets the seller's interfirm terms", async () => {
    const { finaliseInterfirmSale } = await import("@/db/interfirm-writer");
    const r = await finaliseInterfirmSale(db, { sellerFirmId: F.MB.id, buyerFirmId: F.B4.id, lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_050_00 }], requestKey: "terms-interfirm-1" }, { today: TODAY });
    expect((await saleRow(r.id)).termsLines?.[3]).toBe("Subject to Baramati jurisdiction. (sample, owner to confirm)");
  });

  it("quotations (module on): the primary firm's quotation terms are copied onto the quotation and printed as a numbered list", async () => {
    const { saveTermsSet } = await import("@/db/terms-writer");
    const { saveQuotation } = await import("@/lib/actions/quotations");
    const [primary] = await db.select().from(s.firms).where(eq(s.firms.isPrimary, true));
    await saveTermsSet(db, null, { firmId: primary.id, docType: "QUOTATION", name: "Quotation", lines: ["Rates valid for 15 days.", "GST extra as shown."], isDefault: true });
    const input = (termsChoice: { setId?: string | null; lines?: string[] | null } | null) =>
      ({
        customerId: farmer.id,
        quoteDate: TODAY,
        validUntil: "2026-12-05",
        subject: "Rotavator",
        notes: null,
        terms: "",
        status: "DRAFT",
        lines: [{ key: "k1", serviceId: null, deptCode: null, description: "Rotavator 6 ft", unitType: null, unitLabel: "per piece", quantity: 1, customRatePaise: 95_000_00 }],
        termsChoice,
      }) as unknown as Parameters<typeof saveQuotation>[0];
    current = dealerUser("Owner", "all", [...VIRAJ_MODULES, "quotations"]);
    const q = await saveQuotation(input(null), null);
    expect(q).toMatchObject({ ok: true });
    if (!q.ok) return;
    const [row] = await db.select().from(s.quotations).where(eq(s.quotations.id, q.data.id));
    expect(row.termsLines).toEqual(["Rates valid for 15 days.", "GST extra as shown."]);
    const { viewFromSaved } = await import("@/lib/quote-view");
    const { QuotationPdf } = await import("@/lib/pdf/quotation-pdf");
    const items = await db.select().from(s.quotationItems).where(eq(s.quotationItems.quotationId, row.id));
    const [settings] = await db.select().from(s.settings);
    const text = pdfText(QuotationPdf({ view: viewFromSaved({ ...row, items } as Parameters<typeof viewFromSaved>[0], settings) }));
    expect(text).toContain("Rates valid for 15 days.");
    expect(text).toContain("GST extra as shown.");
  });
});
