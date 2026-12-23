/**
 * Who may upload each kind of file. One table for the upload ticket (app/api/files/upload) and
 * registerUpload: a visit photo or voice note also needs a visit this person may act on.
 */
import "server-only";
import { canAny } from "@/lib/auth/can";
import type { CurrentUser } from "@/lib/auth/current-user";
import type { Permission } from "@/lib/auth/permissions";
import { VISIT_FILE_KINDS, type FileKindName } from "@/lib/files";
import { visitForUser } from "@/lib/service-access";

export const UPLOAD_PERMS: Record<FileKindName, Permission[]> = {
  PO: ["orders.po"],
  INVOICE: ["orders.billing"],
  BILL: ["inventory.receive", "purchases.manage"],
  JOB: ["planning.book", "planning.operate"],
  PHOTO: ["expenses.create"],
  VISIT: ["service.do", "service.manage"],
  VOICE: ["service.do", "service.manage"],
  CRANE: ["crane.manage"],
  SUBSIDY: ["subsidy.manage"],
};

/** The visit id an upload ticket was asked for (sent as JSON {"visitId": "..."}), or null. */
export function visitIdOf(clientPayload: string | null | undefined): string | null {
  if (!clientPayload) return null;
  try {
    const v = (JSON.parse(clientPayload) as { visitId?: unknown }).visitId;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

/** May this person upload this kind of file (for this visit, for visit files)? */
export async function uploadAllowed(me: Pick<CurrentUser, "id" | "allFirms" | "firmIds" | "grants">, kind: FileKindName, clientPayload: string | null | undefined): Promise<boolean> {
  if (!canAny(me, UPLOAD_PERMS[kind])) return false;
  if (!VISIT_FILE_KINDS.includes(kind)) return true;
  return !!(await visitForUser(me, visitIdOf(clientPayload)));
}
