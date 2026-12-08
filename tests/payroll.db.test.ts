/**
 * Phase 4: employees, salaries and advances, against the Viraj demo data.
 * Pay (salary, advances) reaches only people with payroll.view: everyone else gets it removed on the server.
 */
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/auth/current-user";
import * as s from "@/db/schema";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, isForbidden } from "./viraj-helpers";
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

async function sheetText(res: Response) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const out: string[] = [];
  wb.eachSheet((ws) => ws.eachRow((r) => out.push(JSON.stringify(r.values))));
  return out.join("\n");
}

describe.skipIf(skip)("employees, salaries and advances", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  let emp: s.Employee;
  beforeAll(async () => {
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    current = null;
    const { saveEmployee } = await import("@/db/payroll-writer");
    emp = await saveEmployee(db, null, { firmId: F.B3.id, name: `Test Worker ${randomUUID().slice(0, 6)}`, job: "HELPER", salaryPaise: 12_000_00 }, { canPay: true });
  });

  const cash = (amountPaise: number) => [{ mode: "CASH", amountPaise }];
  async function advance(rupees: number, date = "2026-03-02") {
    const { giveAdvance } = await import("@/db/payroll-writer");
    return giveAdvance(db, { employeeId: emp.id, amountPaise: rupees * 100, date, reason: "Test advance", payments: cash(rupees * 100) }, { today: TODAY });
  }
  async function salary(month: string, backRupees = 0, opts: { requestKey?: string; salaryPaise?: number } = {}) {
    const { paySalary } = await import("@/db/payroll-writer");
    const sal = opts.salaryPaise ?? 12_000_00;
    const net = sal - backRupees * 100;
    return paySalary(db, { employeeId: emp.id, month, date: `${month}-28`, salaryPaise: sal, advanceBackPaise: backRupees * 100, payments: net ? cash(net) : [] }, { today: TODAY, requestKey: opts.requestKey });
  }

  it("the advance balance is advances given minus what salaries took back; taking back too much is refused", async () => {
    const { advanceBalance } = await import("@/db/payroll-writer");
    await advance(10_000);
    await advance(2_500);
    expect(await advanceBalance(db, emp.id)).toBe(12_500_00);
    await salary("2026-03", 5_000);
    expect(await advanceBalance(db, emp.id)).toBe(7_500_00);
    await expect(salary("2026-04", 7_501)).rejects.toThrow(/more than|advance/i);
    expect(await advanceBalance(db, emp.id)).toBe(7_500_00);
    await salary("2026-04", 7_500);
    expect(await advanceBalance(db, emp.id)).toBe(0);
  });

  it("an advance is never an expense: it isn't approved spending in the expense totals", async () => {
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const { getDashboard } = await import("@/lib/dealer-data");
    const { giveAdvance, saveEmployee } = await import("@/db/payroll-writer");
    const today = (await import("@/lib/tickets")).todayInIndia();
    const month = today.slice(0, 7);
    // The dashboard opens on Main Branch.
    const mb = await saveEmployee(db, null, { firmId: F.MB.id, name: "Test Driver", job: "DRIVER", salaryPaise: 10_000_00 }, { canPay: true });
    const before = (await getDashboard({ from: `${month}-01`, to: today })).cards;
    await giveAdvance(db, { employeeId: mb.id, amountPaise: 4_000_00, date: today, reason: "Test advance", payments: cash(4_000_00) });
    const after = (await getDashboard({ from: `${month}-01`, to: today })).cards;
    expect(after.expensesMonthPaise).toBe(before.expensesMonthPaise);
    expect(after.advancesMonthPaise).toBe((before.advancesMonthPaise ?? 0) + 4_000_00);
  });

  it("one salary per employee per month", async () => {
    await salary("2026-05");
    await expect(salary("2026-05")).rejects.toThrow(/May 2026 salary for Test is already saved/);
    const rows = await db.select().from(s.expenses).where(and(eq(s.expenses.employeeId, emp.id), eq(s.expenses.salaryMonth, "2026-05")));
    expect(rows).toHaveLength(1);
  });

  it("net paid adds up in paise (salary − advance taken back), and the payment rows must equal it", async () => {
    await advance(1_000);
    const r = await salary("2026-06", 333.33, { salaryPaise: 12_345_67 });
    expect(r.netPaidPaise).toBe(12_345_67 - 333_33);
    const [row] = await db.select().from(s.expenses).where(eq(s.expenses.id, r.id));
    expect(row).toMatchObject({ category: "Salary", status: "APPROVED", salaryPaise: 12_345_67, advanceBackPaise: 333_33, incentivesPaise: 0, netPaidPaise: 12_012_34, amountPaise: 12_345_67 });
    const lines = await db.select().from(s.expensePaymentLines).where(eq(s.expensePaymentLines.expenseId, r.id));
    expect(lines.reduce((a, l) => a + l.amountPaise, 0)).toBe(12_012_34);
    const { paySalary } = await import("@/db/payroll-writer");
    await expect(paySalary(db, { employeeId: emp.id, month: "2026-07", date: "2026-07-28", salaryPaise: 12_000_00, payments: cash(11_999_00) }, { today: TODAY })).rejects.toThrow(/add up to/);
  });

  it("a double click saves the salary once", async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([salary("2026-08", 0, { requestKey: key }), salary("2026-08", 0, { requestKey: key })]);
    expect(a.id).toBe(b.id);
    expect(await db.select().from(s.expenses).where(and(eq(s.expenses.employeeId, emp.id), eq(s.expenses.salaryMonth, "2026-08")))).toHaveLength(1);
  });

  it("only payroll.manage pays salaries and gives advances; only employees.manage adds employees", async () => {
    const { giveAdvanceAction, paySalaryAction, saveEmployeeAction } = await import("@/lib/actions/payroll");
    for (const role of ["Accounts", "Branch manager", "Salesperson"]) {
      current = dealerUser(role, "all", VIRAJ_MODULES);
      expect(await giveAdvanceAction({ employeeId: emp.id, amountPaise: 100_00, date: "2026-03-01", reason: "x", payments: cash(100_00) }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
      expect(await paySalaryAction({ employeeId: emp.id, month: "2026-01", date: "2026-01-28", salaryPaise: 1, payments: cash(1) }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
    }
    current = dealerUser("Branch manager", [F.B3.id], VIRAJ_MODULES);
    expect(await saveEmployeeAction(null, { firmId: F.B3.id, name: "Someone", job: "HELPER" })).toMatchObject({ ok: false });
    // Accounts may add an employee, but the salary they type is ignored (pay is payroll.manage).
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const r = await saveEmployeeAction(null, { firmId: F.B3.id, name: "New Helper", job: "HELPER", salaryPaise: 99_000_00 });
    expect(r.ok).toBe(true);
    const [row] = await db.select().from(s.employees).where(eq(s.employees.id, (r as { data: { id: string } }).data.id));
    expect(row.salaryPaise).toBe(0);
  });

  it("Accounts and a Branch manager never get salary or advance amounts: lists, Excel and dashboard", async () => {
    await advance(2_000);
    await salary("2026-02");
    const { listEmployees, getEmployee } = await import("@/lib/payroll-data");
    const { listExpenses, getDashboard } = await import("@/lib/dealer-data");
    const { GET: payExcel } = await import("@/app/api/employees/[id]/export/route");
    const { GET: expensesExcel } = await import("@/app/api/expenses/export/route");
    const ctx = { params: Promise.resolve({ id: emp.id }) };

    // Accounts: may manage employees, but sees no pay.
    current = dealerUser("Accounts", "all", VIRAJ_MODULES);
    const list = await listEmployees();
    expect(list.canPay).toBe(false);
    expect(list.rows.length).toBeGreaterThan(10);
    expect(list.rows.every((r) => r.salaryPaise === null && r.advancePaise === null)).toBe(true);
    expect((await getEmployee(emp.id))?.pay).toBeNull();
    const ex = await listExpenses();
    expect(ex.payrollHidden).toBe(true);
    expect(ex.rows.some((r) => r.category === "Salary" || r.category === "Advance to employee")).toBe(false);
    const accText = await sheetText(await expensesExcel());
    expect(accText).not.toMatch(/Salary|Advance to employee/);
    expect((await payExcel(new Request("http://x"), ctx)).status).toBe(403);

    // Branch manager: no employees page at all, and the dashboard leaves salaries out.
    current = dealerUser("Branch manager", [F.B3.id], VIRAJ_MODULES);
    await expect(listEmployees()).rejects.toSatisfy(isForbidden);
    await expect(getEmployee(emp.id)).rejects.toSatisfy(isForbidden);
    expect((await payExcel(new Request("http://x"), ctx)).status).toBe(403);
    const d = await getDashboard({ from: "2026-01-01", to: TODAY });
    expect(d.cards.salariesHidden).toBe(true);
    expect(d.cards.advancesMonthPaise).toBeNull();
    expect(JSON.stringify(d)).not.toMatch(/Salary|Advance to employee|salaryPaise|advanceBack/);
    const bm = await listExpenses();
    expect(bm.rows.some((r) => r.category === "Salary" || r.category === "Advance to employee")).toBe(false);

    // Owner: sees it all, Excel included.
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    const own = await getEmployee(emp.id);
    expect(own?.pay).toMatchObject({ salaryPaise: 12_000_00, advanceBalancePaise: 2_000_00 });
    expect(own?.pay?.salaries).toHaveLength(1);
    const ownText = await sheetText(await payExcel(new Request("http://x"), ctx));
    expect(ownText).toMatch(/February 2026/);
    expect(ownText).toMatch(/Still to take back/);
  });

  it("the demo has employees with six months of salaries and advances", async () => {
    const all = await db.select().from(s.employees);
    expect(all.filter((e) => !e.name.startsWith("Test Worker") && e.name !== "New Helper" && e.name !== "Test Driver").length).toBeGreaterThanOrEqual(14);
    expect(all.filter((e) => e.job === "SERVICE_MAN").length).toBe(4);
    const sal = await db.select().from(s.expenses).where(eq(s.expenses.category, "Salary"));
    expect(new Set(sal.map((x) => x.salaryMonth)).size).toBeGreaterThanOrEqual(6);
    expect(sal.some((x) => x.advanceBackPaise > 0)).toBe(true);
  });
});
