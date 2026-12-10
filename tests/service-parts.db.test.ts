/**
 * Phase 6 (final features): parts used on visits (stock out once), Free or Customer pays from the
 * warranty, the paid service bill (no second stock out, in the sales register), claims to the maker
 * (Draft, Sent, Settled), and who may see claims and part costs.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { verifyInventory } from "@/db/inv-verify";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, productByName } from "./viraj-helpers";
import { VIRAJ_MODULES } from "@/scripts/demo-data";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));

const TODAY = "2026-11-20";
afterAll(async () => {
  await pool.end();
});

describe.skipIf(skip)("parts used, service bills and claims", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const opts = { today: TODAY };
  const stockOf = async (firmId: string, itemId: string) => Number((await db.select().from(s.invStock).where(and(eq(s.invStock.firmId, firmId), eq(s.invStock.itemId, itemId))))[0]?.qtyOnHand ?? 0);

  beforeAll(async () => {
    await freshVirajData(db);
  }, 120_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
  });

  /** A sold rotavator at Main Branch delivered `daysAgo` days before TODAY, and a visit of that type, marked done with parts. */
  async function doneVisit(type: string, daysAgo: number, parts: { item: string; qty: number }[]) {
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const { createVisit, recordVisitResult, ensureWorkChoices } = await import("@/db/service-writer");
    const rt5 = await productByName(db, "Rotavator 5 ft");
    const [u] = await db.select().from(s.serialUnits).where(and(eq(s.serialUnits.firmId, F.MB.id), eq(s.serialUnits.status, "AVAILABLE"), eq(s.serialUnits.itemId, rt5.id))).limit(1);
    const [farmer] = await db.select().from(s.customers).limit(1);
    const day = new Date(Date.UTC(2026, 10, 20 - daysAgo)).toISOString().slice(0, 10);
    await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: farmer.id, invoiceDate: day, lines: [{ itemId: rt5.id, serials: [u.serialNo], ratePaise: 78_000_00 }] }, { today: day });
    const [man] = await db.select().from(s.employees).where(and(eq(s.employees.firmId, F.MB.id), eq(s.employees.job, "SERVICE_MAN"))).limit(1);
    const v = await createVisit(db, { firmId: F.MB.id, serialNo: u.serialNo, visitType: type, complaint: "Blades broke", employeeId: man.id, plannedDate: TODAY }, opts);
    await ensureWorkChoices(db);
    const [tile] = await db.select().from(s.serviceWorkChoices).limit(1);
    const items = await Promise.all(parts.map((p) => productByName(db, p.item)));
    const r = await recordVisitResult(db, v.id, { outcome: "DONE", workChoiceIds: [tile.id], parts: parts.map((p, i) => ({ itemId: items[i].id, qty: p.qty })) }, { ...opts, requestKey: `visit-${randomUUID()}` });
    return { visitId: v.id, r, items };
  }

  it("parts used come out of stock once; Free when the part is under warranty on a warranty repair; a part without stock is left off", async () => {
    const blades = await productByName(db, "Rotavator blades (set of 36)");
    const before = await stockOf(F.MB.id, blades.id);
    const { visitId, r } = await doneVisit("WARRANTY_REPAIR", 30, [
      { item: "Rotavator blades (set of 36)", qty: 1 },
      { item: "Gearbox bearing", qty: 99 },
    ]);
    expect(await stockOf(F.MB.id, blades.id)).toBe(before - 1);
    expect(r.partsSkipped.join()).toMatch(/Gearbox bearing/);
    const parts = await db.select().from(s.serviceVisitParts).where(eq(s.serviceVisitParts.visitId, visitId));
    expect(parts.map((p) => [p.name, p.pays])).toEqual([["Rotavator blades (set of 36)", "FREE"]]);
    expect(parts[0].costPaise).toBeGreaterThan(0);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("an expired part is Customer pays (blades are covered 6 months); a free service is always Customer pays", async () => {
    const old = await doneVisit("WARRANTY_REPAIR", 200, [{ item: "Rotavator blades (set of 36)", qty: 1 }]);
    expect((await db.select().from(s.serviceVisitParts).where(eq(s.serviceVisitParts.visitId, old.visitId)))[0].pays).toBe("CUSTOMER");
    const free = await doneVisit("FREE_SERVICE", 10, [{ item: "Gearbox oil 5 L", qty: 1 }]);
    expect((await db.select().from(s.serviceVisitParts).where(eq(s.serviceVisitParts.visitId, free.visitId)))[0].pays).toBe("CUSTOMER");
  });

  it("service bill: Customer pays parts + service charge, right GST, no second stock out, in the sales register; once only", async () => {
    const { makeServiceBill } = await import("@/db/service-parts-writer");
    const oil = await productByName(db, "Gearbox oil 5 L");
    const { visitId } = await doneVisit("PAID_SERVICE", 10, [{ item: "Gearbox oil 5 L", qty: 2 }]);
    const stockAfterVisit = await stockOf(F.MB.id, oil.id);
    const key = `bill-${randomUUID()}`;
    const [a, b] = await Promise.all([makeServiceBill(db, visitId, { serviceChargePaise: 300_00 }, { ...opts, requestKey: key }), makeServiceBill(db, visitId, { serviceChargePaise: 300_00 }, { ...opts, requestKey: key })]);
    expect(a.id).toBe(b.id);
    expect(await stockOf(F.MB.id, oil.id)).toBe(stockAfterVisit);
    // 2 × ₹1,450 at 18% + ₹300 at 18% = ₹3,776.
    expect(a.totalPaise).toBe(3_776_00);
    const lines = await db.select().from(s.saleLines).where(eq(s.saleLines.saleId, a.id));
    expect(lines.map((l) => [l.description, l.hsn])).toEqual([
      ["Gearbox oil 5 L", "2710"],
      ["Service charge", "998719"],
    ]);
    const { caRegisters } = await import("@/lib/ca-registers");
    const reg = await caRegisters(db, { firmIds: [F.MB.id], from: TODAY, to: TODAY, withPayroll: false });
    expect(reg.sales.some((x) => x.invoice_no === a.invoiceNo)).toBe(true);
    await expect(makeServiceBill(db, visitId, { serviceChargePaise: 100_00 }, opts)).rejects.toThrow(/already made/);
    expect(await verifyInventory(db)).toEqual([]);
  });

  it("claim: Draft → Sent → Settled with the credit amount; parts can't change after a claim", async () => {
    const { makeClaim, moveClaim, setPartPays } = await import("@/db/service-parts-writer");
    const { visitId } = await doneVisit("WARRANTY_REPAIR", 20, [{ item: "Rotavator blades (set of 36)", qty: 1 }]);
    const c = await makeClaim(db, visitId, opts);
    expect(c.claimNo).toMatch(/^MB\/WC\/2026-27\/\d{4}$/);
    const [row] = await db.select().from(s.warrantyClaims).where(eq(s.warrantyClaims.id, c.id));
    expect(row).toMatchObject({ status: "DRAFT", serialNo: expect.stringMatching(/^RT-/) });
    expect(row.totalCostPaise).toBeGreaterThan(0);
    await moveClaim(db, c.id, "SENT");
    await moveClaim(db, c.id, "SETTLED", { creditPaise: 3_600_00, makerCreditNoteNo: "KI/CN/88" });
    expect((await db.select().from(s.warrantyClaims).where(eq(s.warrantyClaims.id, c.id)))[0]).toMatchObject({ status: "SETTLED", creditPaise: 3_600_00, makerCreditNoteNo: "KI/CN/88" });
    const [part] = await db.select().from(s.serviceVisitParts).where(eq(s.serviceVisitParts.visitId, visitId));
    await expect(setPartPays(db, part.id, "CUSTOMER", "Customer misuse")).rejects.toThrow(/Claim .* is already made/);
    await expect(makeClaim(db, visitId, opts)).rejects.toThrow(/already made/);
  });

  it("a Service man or Branch manager never sees claims, makers or part costs (page, PDF, actions)", async () => {
    const { listClaims } = await import("@/lib/claims-data");
    const [claim] = await db.select().from(s.warrantyClaims).limit(1);
    const { GET } = await import("@/app/api/claims/[id]/pdf/route");
    const { makeClaimAction, moveClaimAction } = await import("@/lib/actions/service-money");
    for (const role of ["Service man", "Branch manager", "Salesperson"]) {
      current = dealerUser(role, "all", VIRAJ_MODULES);
      await expect(listClaims(), role).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;403" });
      expect((await GET(new Request("http://localhost"), { params: Promise.resolve({ id: claim.id }) })).status, role).toBe(403);
      expect(await makeClaimAction(claim.visitId, randomUUID()), role).toMatchObject({ ok: false });
      expect(await moveClaimAction(claim.id, "SENT"), role).toMatchObject({ ok: false });
    }
    // The visit page shows no part costs and no claim to a Branch manager.
    current = dealerUser("Branch manager", "all", VIRAJ_MODULES);
    const { getVisit } = await import("@/lib/service-data");
    const v = await getVisit(claim.visitId);
    expect(v?.parts.claim).toBeNull();
    expect(JSON.stringify(v?.parts)).not.toMatch(/cost/i);
  });
});
