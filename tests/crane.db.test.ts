/**
 * Phase 6: crane income, against the Viraj demo data (Main Branch's Crane 1).
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData } from "./viraj-helpers";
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

afterAll(async () => {
  await pool.end();
});

describe.skipIf(skip)("crane income", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let crane: s.Crane;
  let today: string;
  beforeAll(async () => {
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    [crane] = await db.select().from(s.cranes).where(eq(s.cranes.name, "Crane 1"));
    today = (await import("@/lib/tickets")).todayInIndia();
    current = null;
    firmCookie = F.MB.id;
  });

  it("hours × rate is exact in paise; the job is numbered in the crane firm's CRN series", async () => {
    const { saveCraneJob } = await import("@/db/crane-writer");
    const j = await saveCraneJob(db, { craneId: crane.id, jobDate: today, partyName: "Test Borewells", partyMobile: "9822399999", workDone: "Lifted borewell pipes", chargeBy: "HOURS", qty: "3.33", ratePaise: 1_234_57 }, { today });
    expect(j.amountPaise).toBe(4_111_12); // 4111.1181 → 4111.12
    expect(j.jobNo).toMatch(/^MB\/CRN\/\d{4}-\d{2}\/\d{4}$/);
    expect(j.duePaise).toBe(j.amountPaise);
    const [row] = await db.select().from(s.craneJobs).where(eq(s.craneJobs.id, j.id));
    expect(row).toMatchObject({ qty: "3.33", ratePaise: 1_234_57, amountPaise: 4_111_12, partyName: "Test Borewells" });
    await expect(saveCraneJob(db, { craneId: crane.id, jobDate: today, partyName: "X Y", workDone: "Work", chargeBy: "HOURS", qty: "3.333", ratePaise: 100 }, { today })).rejects.toThrow(/number of hours/);
  });

  it("split payment now, then Receive payment for the rest; never more than due", async () => {
    const { saveCraneJob, receiveCranePayment, receivedOnCraneJob } = await import("@/db/crane-writer");
    const [bank] = await db.select().from(s.bankAccounts).where(eq(s.bankAccounts.firmId, F.MB.id));
    const j = await saveCraneJob(
      db,
      { craneId: crane.id, jobDate: today, partyName: "Patil Construction", workDone: "Placed RCC pipes", chargeBy: "DAYS", qty: "2", ratePaise: 12_000_00, payments: [{ mode: "CASH", amountPaise: 5_000_00 }, { mode: "UPI", amountPaise: 10_000_00, bankAccountId: bank.id, reference: "UPI 1" }] },
      { today },
    );
    expect(j).toMatchObject({ amountPaise: 24_000_00, duePaise: 9_000_00 });
    await expect(receiveCranePayment(db, j.id, { lines: [{ mode: "CASH", amountPaise: 9_000_01 }] }, { today })).rejects.toThrow(/Only ₹9,000 is due on this job/);
    await receiveCranePayment(db, j.id, { lines: [{ mode: "NEFT", amountPaise: 9_000_00, bankAccountId: bank.id, reference: "UTR123" }] }, { today });
    expect(await receivedOnCraneJob(db, j.id)).toBe(24_000_00);
    await expect(receiveCranePayment(db, j.id, { lines: [{ mode: "CASH", amountPaise: 1 }] }, { today })).rejects.toThrow(/already fully paid/);
    // Crane money shows in Payments received, but never in the dashboard's sales money.
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const { listPaymentsReceived, moneyReceivedSummary } = await import("@/lib/receipts-data");
    const list = await listPaymentsReceived({ from: today, to: today, mode: "", bank: "" });
    expect(list.rows.some((r) => r.billNo === `crane job ${j.jobNo}`)).toBe(true);
    const before = await moneyReceivedSummary([F.MB.id], today, today);
    await saveCraneJob(db, { craneId: crane.id, jobDate: today, partyName: "Someone Else", workDone: "Shifted a tank", chargeBy: "FIXED", ratePaise: 3_000_00, payments: [{ mode: "CASH", amountPaise: 3_000_00 }] }, { today });
    expect((await moneyReceivedSummary([F.MB.id], today, today)).cashPaise).toBe(before.cashPaise);
  });

  it("tagged expenses count in the crane's Net; rejected ones don't", async () => {
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const { craneReport } = await import("@/lib/crane-data");
    const f = { from: today, to: today, crane: crane.id };
    const before = (await craneReport(f)).per[0];
    const { addExpense, decideExpense } = await import("@/db/expense-writer");
    const a = await addExpense(db, { firmId: F.MB.id, expenseDate: today, category: "Fuel", amountPaise: 3_100_00, craneId: crane.id });
    const b = await addExpense(db, { firmId: F.MB.id, expenseDate: today, category: "Repairs", amountPaise: 900_00, craneId: crane.id });
    await decideExpense(db, b.id, { approve: false, reason: "Not the crane" });
    const after = (await craneReport(f)).per[0];
    expect(after.expensesPaise).toBe(before.expensesPaise + 3_100_00);
    expect(after.netPaise).toBe(after.incomePaise - after.expensesPaise);
    expect(after.incomePaise - after.receivedPaise).toBe(after.duePaise);
    expect(a.id).toBeTruthy();
    // A crane of another firm can't be tagged.
    await expect(addExpense(db, { firmId: F.B2.id, expenseDate: today, category: "Fuel", amountPaise: 100_00, craneId: crane.id })).rejects.toThrow(/doesn't belong to this firm/);
  });

  it("a Branch manager can view the Crane page and Excel but not add; a Salesperson can't view", async () => {
    current = dealerUser("Branch manager", "all", VIRAJ_MODULES);
    const { craneReport, getCraneJob } = await import("@/lib/crane-data");
    const r = await craneReport({ from: "2020-01-01", to: today, crane: "" });
    expect(r.canAdd).toBe(false);
    expect(r.per[0].jobs.length).toBeGreaterThan(40);
    const job = await getCraneJob(r.per[0].jobs[0].id);
    expect(job?.canReceive).toBe(false);
    const { saveCraneJobAction, receiveCranePaymentAction } = await import("@/lib/actions/crane");
    expect(await saveCraneJobAction({ craneId: crane.id, jobDate: today, partyName: "A B", workDone: "Work", chargeBy: "FIXED", ratePaise: 100 }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
    expect(await receiveCranePaymentAction(r.per[0].jobs[0].id, [{ mode: "CASH", amountPaise: 1 }], randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
    const { GET } = await import("@/app/api/crane/export/route");
    expect((await GET(new Request("http://x/api/crane/export"))).status).toBe(200);
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect((await GET(new Request("http://x/api/crane/export"))).status).toBe(403);
  });

  it("a double click saves one job", async () => {
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const { saveCraneJobAction } = await import("@/lib/actions/crane");
    const key = randomUUID();
    const go = () => saveCraneJobAction({ craneId: crane.id, jobDate: today, partyName: "Double Click Farms", workDone: "Lifted a pump", chargeBy: "HOURS", qty: "2", ratePaise: 1_800_00, payments: [{ mode: "CASH", amountPaise: 3_600_00 }] }, key);
    const [a, b] = await Promise.all([go(), go()]);
    expect(a.ok && b.ok).toBe(true);
    expect((a as { data: { id: string } }).data.id).toBe((b as { data: { id: string } }).data.id);
    expect(await db.select().from(s.craneJobs).where(eq(s.craneJobs.partyName, "Double Click Farms"))).toHaveLength(1);
    expect(await db.select().from(s.receipts).where(eq(s.receipts.craneJobId, (a as { data: { id: string } }).data.id))).toHaveLength(1);
  });

  it("the dashboard shows crane income apart from sales; the demo has about 60 jobs and tagged expenses", async () => {
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const { getDashboard } = await import("@/lib/dealer-data");
    const d = await getDashboard({ from: "2020-01-01", to: today });
    expect(d.cards.crane?.jobs).toBeGreaterThanOrEqual(60);
    expect(d.cards.crane?.incomePaise).toBeGreaterThan(0);
    current = dealerUser("Salesperson", [F.MB.id], VIRAJ_MODULES);
    expect(await db.select().from(s.expenses).where(eq(s.expenses.craneId, crane.id)).then((x) => x.length)).toBeGreaterThan(10);
  });
});
