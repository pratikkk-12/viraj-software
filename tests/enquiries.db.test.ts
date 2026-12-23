/**
 * Enquiries for Viraj (VIRAJ-CRM-META-PROMPT, Phase 1): duplicate mobiles, Won with the sale,
 * Lost reasons, who sees what (page, search, Excel), the history and double clicks.
 */
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/current-user";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, productByName, TEST_TEAM_MEMBER_ID, TEST_USER_ID } from "./viraj-helpers";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (n === "erpone_firm" && firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));

afterAll(async () => {
  await pool.end();
});

const key = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`;

describe.skipIf(skip)("Viraj enquiries", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const as = (role: string, firms: (keyof typeof F)[] | "all", firm?: keyof typeof F) => {
    current = dealerUser(role, firms === "all" ? "all" : firms.map((c) => F[c].id), VIRAJ_MODULES);
    firmCookie = firm ? F[firm].id : undefined;
  };
  const A = () => import("@/lib/actions/enquiries");
  const D = () => import("@/lib/enquiries-data");
  const stage = async (name: string) => (await db.select().from(s.crmStages).where(eq(s.crmStages.name, name)))[0];
  const reason = async (name: string) => (await db.select().from(s.crmLostReasons).where(eq(s.crmLostReasons.name, name)))[0];

  beforeAll(async () => {
    await freshVirajData(db);
    F = await firmsByCode(db);
    // The test person sells at Main Branch (so they can be assigned there).
    const [role] = await db.select().from(s.roles).where(eq(s.roles.name, "Salesperson"));
    await db.update(s.appUsers).set({ canSignIn: true }).where(eq(s.appUsers.id, TEST_USER_ID));
    if (role) await db.insert(s.userRoles).values({ userId: TEST_USER_ID, roleId: role.id }).onConflictDoNothing();
    await db.insert(s.userFirms).values({ userId: TEST_USER_ID, firmId: F.MB.id }).onConflictDoNothing();
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
  });

  it("the demo has the 5 stages, the dealer sources and about 40 enquiries, half from Meta ads", async () => {
    const stages = await db.select().from(s.crmStages).orderBy(s.crmStages.sortOrder);
    expect(stages.map((x) => x.name)).toEqual(["New enquiry", "Contacted", "Negotiation", "Won", "Lost"]);
    const [{ n, meta, won, lostNoReason }] = (
      await db.execute<{ n: number; meta: number; won: number; lostNoReason: number }>(sql`
      select count(*)::int as n, count(*) filter (where src.name = 'Meta ad')::int as meta,
        count(*) filter (where st.type = 'WON' and l.sale_id is not null)::int as won,
        count(*) filter (where st.type = 'LOST' and l.lost_reason_id is null)::int as "lostNoReason"
      from leads l join crm_sources src on src.id = l.source_id join crm_stages st on st.id = l.stage_id`)
    ).rows;
    expect(n).toBeGreaterThanOrEqual(35);
    expect(meta).toBeGreaterThanOrEqual(Math.floor(n / 2) - 2);
    expect(won).toBeGreaterThanOrEqual(3);
    expect(lostNoReason).toBe(0);
  });

  it("a second open enquiry for the same mobile is refused with a link to the first; an existing customer is linked", async () => {
    as("Salesperson", ["MB"], "MB");
    const { createEnquiryAction } = await A();
    const a = await createEnquiryAction({ name: "Ramdas Test", mobile: "+91 93700 11111", source: "Walk-in", requestKey: key() });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    const b = await createEnquiryAction({ name: "Ramdas again", mobile: "9370011111", source: "Phone call", requestKey: key() });
    expect(b.ok).toBe(false);
    if (b.ok) return;
    expect(b.duplicate?.id).toBe(a.data.id);
    // A customer's mobile: linked, with "Existing customer" on the card.
    const c = await createEnquiryAction({ name: "Sanjay Patil", mobile: "9876500002", source: "Reference", requestKey: key() });
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const [l] = await db.select().from(s.leads).where(eq(s.leads.id, c.data.id));
    const [cust] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500002"));
    expect(l.customerId).toBe(cust.id);
    // A Salesperson's own enquiry is assigned to them.
    expect(l.assignedTo).toBe(TEST_TEAM_MEMBER_ID);
  });

  it("Lost needs a reason (and “Other” needs a note); Won with “Make the sale” links the enquiry to the bill", async () => {
    as("Salesperson", ["MB"], "MB");
    const { createEnquiryAction, moveEnquiryAction, makeSaleFromEnquiryAction } = await A();
    const rt5 = await productByName(db, "Rotavator 5 ft");
    const oil = await productByName(db, "Gearbox oil 5 L");
    const e = await createEnquiryAction({ name: "Lost Test", mobile: "9370022222", source: "Walk-in", productIds: [rt5.id], requestKey: key() });
    if (!e.ok) throw new Error(e.message);
    const lost = await stage("Lost");
    expect((await moveEnquiryAction(e.data.id, lost.id, null, key())).ok).toBe(false);
    expect((await moveEnquiryAction(e.data.id, lost.id, { reasonId: (await reason("Other")).id }, key())).ok).toBe(false);
    const ok = await moveEnquiryAction(e.data.id, lost.id, { reasonId: (await reason("Price too high")).id }, key());
    expect(ok.ok).toBe(true);
    expect((await db.select().from(s.leads).where(eq(s.leads.id, e.data.id)))[0].lostReasonId).toBe((await reason("Price too high")).id);

    // Won, then the sale: the customer is made from the enquiry, and the bill is linked.
    const w = await createEnquiryAction({ name: "Won Test", mobile: "9370033333", village: "Supe", source: "Meta ad", productIds: [oil.id], requestKey: key() });
    if (!w.ok) throw new Error(w.message);
    const moved = await moveEnquiryAction(w.data.id, (await stage("Won")).id, null, key());
    expect(moved.ok && moved.data.toType).toBe("WON");
    const m = await makeSaleFromEnquiryAction(w.data.id);
    if (!m.ok) throw new Error(m.message);
    const href = new URL(m.data.href, "http://x");
    expect(href.pathname).toBe("/sales/new");
    expect(href.searchParams.get("enquiry")).toBe(w.data.id);
    const customerId = href.searchParams.get("customer")!;
    const [cust] = await db.select().from(s.customers).where(eq(s.customers.id, customerId));
    expect(cust).toMatchObject({ mobile: "9370033333", village: "Supe" });
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const sale = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId, invoiceDate: "2026-11-20", enquiryId: w.data.id, lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }] }, { today: "2026-11-20" });
    expect(sale.enquiryWon).toBe(true);
    const [l] = await db.select().from(s.leads).where(eq(s.leads.id, w.data.id));
    expect(l.saleId).toBe(sale.id);
    // A second "Make the sale" is refused: it already has its bill.
    expect((await makeSaleFromEnquiryAction(w.data.id)).ok).toBe(false);
  });

  it("a sale for a mobile with an open enquiry asks to mark it Won", async () => {
    as("Salesperson", ["MB"], "MB");
    const { createEnquiryAction } = await A();
    const oil = await productByName(db, "Gearbox oil 5 L");
    const [cust] = await db.select().from(s.customers).where(eq(s.customers.mobile, "9876500004"));
    const e = await createEnquiryAction({ name: "Vitthal Jagtap", mobile: "9876500004", source: "Phone call", requestKey: key() });
    if (!e.ok) throw new Error(e.message);
    const { saveAndDeliverSale } = await import("@/db/sale-writer");
    const sale = await saveAndDeliverSale(db, { firmId: F.MB.id, customerId: cust.id, invoiceDate: "2026-11-20", lines: [{ itemId: oil.id, qty: "1", ratePaise: 1_450_00 }] }, { today: "2026-11-20" });
    expect(sale.openEnquiry?.id).toBe(e.data.id);
    const { markEnquiryWonForSaleAction } = await A();
    expect((await markEnquiryWonForSaleAction(e.data.id, sale.id)).ok).toBe(true);
    const [l] = await db.select().from(s.leads).where(eq(s.leads.id, e.data.id));
    expect(l.saleId).toBe(sale.id);
    expect(l.wonAt).not.toBeNull();
  });

  it("a Salesperson can't open another salesperson's enquiry by address, search or Excel; a Branch manager sees the firm", async () => {
    // Someone else's enquiry at Main Branch, an unassigned one, and one at Branch 3.
    const [other] = await db.select().from(s.teamMembers).where(eq(s.teamMembers.name, "Rahul More"));
    const { createEnquiry } = await import("@/db/enquiry-writer");
    const theirs = await createEnquiry(db, { firmId: F.MB.id, name: "Someone Elses", mobile: "9370044444", source: "Walk-in", assignedTo: other.id, demoLoad: true });
    const free = await createEnquiry(db, { firmId: F.MB.id, name: "Nobodys Yet", mobile: "9370055555", source: "Walk-in" });
    const b3 = await createEnquiry(db, { firmId: F.B3.id, name: "Branch Three", mobile: "9370066666", source: "Walk-in" });

    as("Salesperson", ["MB"], "MB");
    const { getEnquiry, getEnquiryBoard, getEnquiryExport } = await D();
    expect(await getEnquiry(theirs.id)).toBeNull();
    expect(await getEnquiry(b3.id)).toBeNull();
    expect((await getEnquiry(free.id))?.canTake).toBe(true);
    const board = await getEnquiryBoard({ q: "Someone Elses" });
    expect(board.cards.map((c) => c.id)).not.toContain(theirs.id);
    expect((await getEnquiryBoard({ q: "9370044444" })).cards).toHaveLength(0);
    const rows = await getEnquiryExport();
    expect(rows.map((r) => r.mobile)).not.toContain("9370044444");
    expect(rows.map((r) => r.mobile)).toContain("9370055555");
    // Their actions are refused too.
    const { addEnquiryNoteAction, takeEnquiryAction } = await A();
    expect((await addEnquiryNoteAction(theirs.id, "hello", key())).ok).toBe(false);
    // Taking the unassigned one makes it theirs.
    expect((await takeEnquiryAction(free.id)).ok).toBe(true);
    expect((await db.select().from(s.leads).where(eq(s.leads.id, free.id)))[0].assignedTo).toBe(TEST_TEAM_MEMBER_ID);

    as("Branch manager", ["B3"], "B3");
    expect(await getEnquiry(b3.id)).not.toBeNull();
    expect(await getEnquiry(theirs.id)).toBeNull();
    as("Accounts", "all");
    const acc = await getEnquiry(theirs.id);
    expect(acc).not.toBeNull();
    expect(acc?.canEdit).toBe(false);
    const { moveEnquiryAction } = await A();
    expect((await moveEnquiryAction(theirs.id, (await stage("Contacted")).id, null, key())).ok).toBe(false);
  });

  it("stage changes are in the history, and a double click saves once", async () => {
    as("Salesperson", ["MB"], "MB");
    const { createEnquiryAction, moveEnquiryAction, planFollowUpAction } = await A();
    const e = await createEnquiryAction({ name: "History Test", mobile: "9370077777", source: "Walk-in", requestKey: key() });
    if (!e.ok) throw new Error(e.message);
    const k = key();
    const contacted = await stage("Contacted");
    const [r1, r2] = await Promise.all([moveEnquiryAction(e.data.id, contacted.id, null, k), moveEnquiryAction(e.data.id, contacted.id, null, k)]);
    expect(r1.ok && r2.ok).toBe(true);
    const ck = key();
    const day = "2099-12-01";
    await Promise.all([planFollowUpAction(e.data.id, { type: "CALL", date: day }, ck), planFollowUpAction(e.data.id, { type: "CALL", date: day }, ck)]);
    const events = await db.select().from(s.leadEvents).where(eq(s.leadEvents.leadId, e.data.id));
    expect(events.filter((x) => x.type === "STAGE")).toHaveLength(1);
    expect(events.find((x) => x.type === "STAGE")?.message).toBe("Moved from New enquiry to Contacted");
    expect(events.filter((x) => x.type === "FOLLOW_UP")).toHaveLength(1);
    expect(await db.select().from(s.crmActivities).where(eq(s.crmActivities.leadId, e.data.id))).toHaveLength(1);
    const [l] = await db.select().from(s.leads).where(eq(s.leads.id, e.data.id));
    expect(l.nextFollowUp).toBe(day);
    // Two "Add enquiry" taps with one request key make one enquiry.
    const ak = key();
    await Promise.all([createEnquiryAction({ name: "Twice", mobile: "9370088888", source: "Walk-in", requestKey: ak }), createEnquiryAction({ name: "Twice", mobile: "9370088888", source: "Walk-in", requestKey: ak })]);
    const twice = await db.select().from(s.leads).where(and(eq(s.leads.mobile, "9370088888")));
    expect(twice).toHaveLength(1);
  });
});
