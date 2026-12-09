/** Employees, salary and advances: pure rules (no database). */

export const JOBS = {
  SALESPERSON: "Salesperson",
  SERVICE_MAN: "Service man",
  BRANCH_MANAGER: "Branch manager",
  ACCOUNTS: "Accounts",
  DRIVER: "Driver",
  CRANE_OPERATOR: "Crane operator",
  HELPER: "Helper",
  OTHER: "Other",
} as const;
export type Job = keyof typeof JOBS;
export const isJob = (v: unknown): v is Job => typeof v === "string" && v in JOBS;

import { INCENTIVE_PAYMENT, POINTS_PAYOUT } from "./incentives";

/** The expense categories that are payroll (payroll.view only): salaries, advances and incentives paid on their own. */
export const SALARY = "Salary";
export const ADVANCE = "Advance to employee";
export const PAYROLL_CATEGORIES = [SALARY, ADVANCE, INCENTIVE_PAYMENT, POINTS_PAYOUT] as const;
export const isPayrollCategory = (c: string) => (PAYROLL_CATEGORIES as readonly string[]).includes(c);
export const SALARIES_NOT_INCLUDED = "Salaries not included";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
/** "2026-04" → "April 2026" (or just "April"). */
export function monthLabel(m: string, withYear = true) {
  if (!MONTH_REGEX.test(m)) return m;
  const name = MONTHS[Number(m.slice(5, 7)) - 1];
  return withYear ? `${name} ${m.slice(0, 4)}` : name;
}

/** "2026-12-08" (or "2026-12") minus k months, as "2026-11". */
export function monthsBefore(day: string, k: number) {
  const n = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 - k;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
}

/** Salary line by line: salary − taken back from advance + incentives = net paid. */
export function salaryNet(v: { salaryPaise: number; advanceBackPaise: number; incentivesPaise: number }) {
  return v.salaryPaise - v.advanceBackPaise + v.incentivesPaise;
}
