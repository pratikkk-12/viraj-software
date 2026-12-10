import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { buildGrants } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { DEALER_ROLES } from "@/lib/auth/permissions";
import { withoutOffModules } from "@/lib/modules";
import { loadDemoData, wipe } from "@/scripts/demo-data";

/** A fresh dealer demo (DEMO_COMPANY=viraj) in the test database. */
export async function freshVirajData(db: DB, opts: { einvoice?: boolean } = {}) {
  await db.transaction(async (tx) => {
    await wipe(tx);
    await loadDemoData(tx, { quiet: true, company: "viraj" });
    // The person dealerUser() signs in as, so records that name who saved them point to a real user.
    await tx.insert(s.teamMembers).values({ id: TEST_TEAM_MEMBER_ID, name: "Test person" });
    await tx.insert(s.appUsers).values({ id: TEST_USER_ID, teamMemberId: TEST_TEAM_MEMBER_ID, fullName: "Test person" });
    // E-invoices are off in tests unless a test switches them on (tests/einvoice.db.test.ts).
    await tx.update(s.firms).set({ einvoiceNeeded: opts.einvoice ?? false });
  });
}

export const TEST_USER_ID = "00000000-0000-4000-8000-0000000000aa";
export const TEST_TEAM_MEMBER_ID = "00000000-0000-4000-8000-0000000000bb";

export async function firmsByCode(db: DB) {
  return Object.fromEntries((await db.select().from(s.firms)).map((f) => [f.code, f])) as Record<"MB" | "B2" | "B3" | "B4", s.Firm>;
}

export async function productByName(db: DB, name: string) {
  return (await db.select().from(s.invItems).where(eq(s.invItems.name, name)))[0];
}

/** A signed-in person with one of the dealer roles, in these firms ("all" = every firm). */
export function dealerUser(role: string, firmIds: string[] | "all", modulesOn: readonly string[]): CurrentUser {
  const r = DEALER_ROLES.find((x) => x.name === role)!;
  const grants = withoutOffModules(buildGrants([{ scopeOwnDepartments: false, permissions: r.permissions as string[] }], { allDepartments: true, departments: [] }), modulesOn);
  return {
    id: TEST_USER_ID,
    authUserId: "t",
    sessionId: "t",
    name: `Test ${role}`,
    email: "t@example.com",
    mobile: null,
    teamMemberId: TEST_TEAM_MEMBER_ID,
    mustChangePassword: false,
    isDemo: false,
    allDepartments: true,
    departments: [],
    allFirms: firmIds === "all",
    firmIds: firmIds === "all" ? [] : firmIds,
    roles: [{ id: 1, name: role }],
    grants,
  };
}

/** forbidden() as thrown by Next.js. */
export const isForbidden = (e: unknown) => (e as { digest?: string })?.digest === "NEXT_HTTP_ERROR_FALLBACK;403";
