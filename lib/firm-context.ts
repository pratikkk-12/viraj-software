/**
 * Which firm the signed-in person is looking at (the "Firm: Branch 2" picker in the header).
 * Remembered per device in a cookie, and always limited on the server to the firms the person
 * may use. Every firm-scoped loader and action goes through here.
 */
import "server-only";
import { asc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "@/db";
import { ensurePrimaryFirm } from "@/db/firm-writer";
import { UserFacingError } from "@/db/quote-writer";
import { firms, type Firm } from "@/db/schema";
import { can } from "@/lib/auth/can";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/current-user";
import { GROUP_VIEW } from "@/lib/firms";

export const FIRM_COOKIE = "erpone_firm";

export interface FirmContext {
  /** Firms this person may use (active ones), in order. */
  firms: Firm[];
  /** The firm on screen, or null in the group view. */
  current: Firm | null;
  /** The firms whose records are on screen: [current], or all of `firms` in the group view. */
  inView: string[];
  /** May choose "All firms (group view)". */
  canGroup: boolean;
  /** More than one active firm in the business (otherwise no picker anywhere). */
  multi: boolean;
}

/** May this person act in (or see) this firm at all? */
export function firmAllowed(me: Pick<CurrentUser, "allFirms" | "firmIds"> | null | undefined, firmId: string | null | undefined): boolean {
  if (!me || !firmId) return false;
  return me.allFirms || me.firmIds.includes(firmId);
}

export const getFirmContext = cache(async (): Promise<FirmContext> => {
  const me = await getCurrentUser();
  let all = await db.select().from(firms).where(eq(firms.isActive, true)).orderBy(asc(firms.sortOrder), asc(firms.shortName));
  if (!all.length) all = [await ensurePrimaryFirm(db)];
  const mine = me ? all.filter((f) => firmAllowed(me, f.id)) : [];
  const canGroup = !!me && can(me, "firms.group_view") && mine.length > 1;
  const chosen = (await cookies()).get(FIRM_COOKIE)?.value;
  if (chosen === GROUP_VIEW && canGroup) return { firms: mine, current: null, inView: mine.map((f) => f.id), canGroup, multi: all.length > 1 };
  const current = mine.find((f) => f.id === chosen) ?? mine[0] ?? null;
  return { firms: mine, current, inView: current ? [current.id] : [], canGroup, multi: all.length > 1 };
});

/** The firm to act in (one firm, never the group view). Throws a plain message otherwise. */
export async function actingFirm(): Promise<Firm> {
  const ctx = await getFirmContext();
  if (ctx.current) return ctx.current;
  if (!ctx.firms.length) throw new UserFacingError("You don't have access to any firm yet. Ask your admin to add you to one.");
  throw new UserFacingError("You're looking at all firms. Choose one firm at the top of the screen first.");
}

/** For a record of another firm: refuses unless the person may use that firm. */
export async function assertFirmAccess(firmId: string, what = "this record") {
  const me = await getCurrentUser();
  if (!firmAllowed(me, firmId)) {
    const [f] = await db.select({ n: firms.shortName }).from(firms).where(eq(firms.id, firmId));
    throw new UserFacingError(`${what[0].toUpperCase()}${what.slice(1)} belongs to ${f?.n ?? "another firm"}, which you don't have access to.`);
  }
}
