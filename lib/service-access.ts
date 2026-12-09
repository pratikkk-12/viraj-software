/**
 * Who may act on a service visit and its photo or voice note: a manager (service.manage) for visits in
 * the firms they may use, and a service man (service.do) only for his own visits. Used by the upload
 * ticket, the file registration, the save and the file viewer, so the rule lives in one place.
 */
import "server-only";
import { eq, or } from "drizzle-orm";
import { db } from "@/db";
import { employees, files, serviceVisitAttempts, serviceVisits } from "@/db/schema";
import { can } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import { firmAllowed } from "@/lib/firm-context";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Me = Pick<CurrentUser, "id" | "allFirms" | "firmIds" | "grants">;

/** The visit when this person may act on it, otherwise null (also for a bad id). */
export async function visitForUser(me: Me, visitId: unknown) {
  if (typeof visitId !== "string" || !UUID.test(visitId)) return null;
  const [v] = await db
    .select({ id: serviceVisits.id, firmId: serviceVisits.firmId, status: serviceVisits.status, manUser: employees.userId })
    .from(serviceVisits)
    .innerJoin(employees, eq(employees.id, serviceVisits.employeeId))
    .where(eq(serviceVisits.id, visitId));
  if (!v) return null;
  if (can(me, "service.manage") && firmAllowed(me, v.firmId)) return v;
  if (can(me, "service.do") && v.manUser === me.id) return v;
  return null;
}

/** The visit a photo or voice note belongs to (by the upload's record, or where it is used). */
async function visitOfFile(f: { id: string; refId: string | null }) {
  if (f.refId) return f.refId;
  const [v] = await db.select({ id: serviceVisits.id }).from(serviceVisits).where(or(eq(serviceVisits.photoFileId, f.id), eq(serviceVisits.voiceFileId, f.id)));
  if (v) return v.id;
  const [a] = await db.select({ id: serviceVisitAttempts.visitId }).from(serviceVisitAttempts).where(or(eq(serviceVisitAttempts.photoFileId, f.id), eq(serviceVisitAttempts.voiceFileId, f.id)));
  return a?.id ?? null;
}

/** May this person open this visit photo or voice note? */
export async function visitFileAllowed(me: Me, f: Pick<typeof files.$inferSelect, "id" | "refId">) {
  return !!(await visitForUser(me, await visitOfFile(f)));
}
