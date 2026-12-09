/**
 * Simple Mark done: results other than Done keep the visit open and log the attempt, Done needs a
 * work tile and happens once, only the Owner changes the tiles, and a service man can't attach a
 * photo or voice note to someone else's visit.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/current-user";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, TEST_USER_ID } from "./viraj-helpers";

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

describe.skipIf(skip)("simple Mark done", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const emp = async (name: string) => (await db.select().from(s.employees).where(eq(s.employees.name, name)))[0];
  const tile = async (en: string) => (await db.select().from(s.serviceWorkChoices).where(eq(s.serviceWorkChoices.labelEn, en)))[0];
  const visitRow = async (id: string) => (await db.select().from(s.serviceVisits).where(eq(s.serviceVisits.id, id)))[0];
  const pointsOf = async (visitId: string) => db.select().from(s.incentives).where(eq(s.incentives.serviceVisitId, visitId));

  beforeAll(async () => {
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    current = null;
    await db.update(s.employees).set({ userId: null }).where(eq(s.employees.userId, TEST_USER_ID));
    delete process.env.BLOB_READ_WRITE_TOKEN;
  });

  async function newVisit(manName: string, firm: "B3" | "MB" = "B3") {
    const { createVisit } = await import("@/db/service-writer");
    const [unit] = await db
      .select({ serial: s.serialUnits.serialNo })
      .from(s.serialUnits)
      .innerJoin(s.sales, eq(s.sales.id, s.serialUnits.saleId))
      .where(and(eq(s.serialUnits.status, "SOLD"), eq(s.sales.firmId, F[firm].id)))
      .limit(1);
    return createVisit(db, { firmId: F[firm].id, serialNo: unit.serial, visitType: "FREE_SERVICE", complaint: "First free service", employeeId: (await emp(manName)).id, plannedDate: TODAY }, { today: TODAY, by: { name: "Ganesh Jadhav" } });
  }
  async function signInAs(role: string, firms: string[] | "all", employeeName?: string) {
    current = dealerUser(role, firms, VIRAJ_MODULES);
    if (employeeName) await db.update(s.employees).set({ userId: TEST_USER_ID }).where(eq(s.employees.id, (await emp(employeeName)).id));
  }

  it("the demo starts with the ten work tiles, in order", async () => {
    const rows = await db.select().from(s.serviceWorkChoices).orderBy(s.serviceWorkChoices.sortOrder);
    expect(rows.map((r) => r.labelEn)).toEqual(["Blades changed", "Gearbox oil changed", "Oil seal changed", "Bearing changed", "Bolts tightened", "Chain or gear repaired", "Greasing done", "Welding done", "Checked, no fault", "Other"]);
    expect(rows[0].labelMr).toBe("ब्लेड बदलले");
  });

  it("Done without a work tile is refused on the server", async () => {
    const v = await newVisit("Vijay Kale");
    const { recordVisitResult } = await import("@/db/service-writer");
    await expect(recordVisitResult(db, v.id, { outcome: "DONE", workChoiceIds: [] }, { today: TODAY })).rejects.toThrow("Please choose the work you did.");
    await signInAs("Service man", [F.B3.id], "Vijay Kale");
    const { recordVisitResultAction } = await import("@/lib/actions/service");
    expect(await recordVisitResultAction(v.id, { outcome: "DONE" }, randomUUID())).toMatchObject({ ok: false, message: "Please choose the work you did." });
    expect(await recordVisitResultAction(v.id, { outcome: "FINISHED" }, randomUUID())).toMatchObject({ ok: false, message: "Please choose what happened." });
    expect((await visitRow(v.id)).status).toBe("OPEN");
    expect(await pointsOf(v.id)).toHaveLength(0);
  });

  it("Part needed keeps the visit open, earns nothing and logs the attempt; Done later works, once", async () => {
    const v = await newVisit("Vijay Kale");
    await signInAs("Service man", [F.B3.id], "Vijay Kale");
    const { recordVisitResultAction } = await import("@/lib/actions/service");
    const part = await recordVisitResultAction(v.id, { outcome: "PART_NEEDED" }, randomUUID());
    expect(part).toMatchObject({ ok: true, data: { outcome: "PART_NEEDED", points: 0 } });
    expect(await visitRow(v.id)).toMatchObject({ status: "OPEN", lastOutcome: "PART_NEEDED" });
    expect(await pointsOf(v.id)).toHaveLength(0);
    const tries = await db.select().from(s.serviceVisitAttempts).where(eq(s.serviceVisitAttempts.visitId, v.id));
    expect(tries).toHaveLength(1);
    expect(tries[0]).toMatchObject({ outcome: "PART_NEEDED", byName: "Test Service man", byUserId: TEST_USER_ID });

    // Open visits show it, so the Branch manager can plan the next trip.
    const { listVisits, getVisit } = await import("@/lib/service-data");
    expect((await listVisits()).open.find((x) => x.id === v.id)).toMatchObject({ lastOutcome: "Part needed" });

    const grease = await tile("Greasing done");
    const bolts = await tile("Bolts tightened");
    const key = randomUUID();
    const done = await recordVisitResultAction(v.id, { outcome: "DONE", workChoiceIds: [grease.id, bolts.id] }, key);
    expect(done).toMatchObject({ ok: true, data: { outcome: "DONE", points: 250 } });
    // The same tap again (same request key) answers the same, without a second save.
    expect(await recordVisitResultAction(v.id, { outcome: "DONE", workChoiceIds: [grease.id, bolts.id] }, key)).toMatchObject({ ok: true, data: { repeat: true } });
    // A new tap is refused: done only once.
    expect(await recordVisitResultAction(v.id, { outcome: "DONE", workChoiceIds: [grease.id] }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/already marked done/) });
    expect(await recordVisitResultAction(v.id, { outcome: "NOT_THERE" }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/already marked done/) });
    expect(await pointsOf(v.id)).toHaveLength(1);
    const row = await visitRow(v.id);
    expect(row).toMatchObject({ status: "DONE", lastOutcome: null, workDone: "Bolts tightened, Greasing done" });
    expect(row.workTiles.map((t) => t.en)).toEqual(["Bolts tightened", "Greasing done"]);
    const page = await getVisit(v.id);
    expect(page?.attempts.map((a) => a.outcome)).toEqual(["DONE", "PART_NEEDED"]);
    expect(page?.canMarkDone).toBe(false);
  });

  it("only the Owner can change the choices, and renaming one never changes saved visits", async () => {
    const v = await newVisit("Vijay Kale");
    const { recordVisitResult } = await import("@/db/service-writer");
    const blades = await tile("Blades changed");
    await recordVisitResult(db, v.id, { outcome: "DONE", workChoiceIds: [blades.id] }, { today: TODAY });

    const { saveWorkChoicesAction } = await import("@/lib/actions/service");
    const all = await db.select().from(s.serviceWorkChoices).orderBy(s.serviceWorkChoices.sortOrder);
    const list = all.map((r) => ({ id: r.id, en: r.id === blades.id ? "Blades replaced" : r.labelEn, mr: r.labelMr, isActive: r.labelEn !== "Welding done" }));
    for (const role of ["Accounts", "Branch manager", "Admin", "Service man", "Warranty desk"]) {
      await signInAs(role, "all");
      expect(await saveWorkChoicesAction(list), role).toMatchObject({ ok: false, message: expect.stringMatching(/permission/) });
    }
    await signInAs("Owner", "all");
    expect(await saveWorkChoicesAction([...list, { id: null, en: "Tyre changed", mr: "टायर बदलले", isActive: true }])).toMatchObject({ ok: true });
    expect(await saveWorkChoicesAction([{ id: null, en: "", mr: "", isActive: true }])).toMatchObject({ ok: false, message: expect.stringMatching(/English name/) });

    expect((await tile("Blades replaced")).id).toBe(blades.id);
    expect((await tile("Welding done")).isActive).toBe(false);
    expect((await tile("Tyre changed")).labelMr).toBe("टायर बदलले");
    // The saved visit keeps "Blades changed".
    expect((await visitRow(v.id)).workTiles).toEqual([{ id: blades.id, en: "Blades changed", mr: "ब्लेड बदलले" }]);
    // A switched-off choice can't be picked any more.
    const v2 = await newVisit("Vijay Kale");
    await expect(recordVisitResult(db, v2.id, { outcome: "DONE", workChoiceIds: [(await tile("Welding done")).id] }, { today: TODAY })).rejects.toThrow(/no longer in use/);
    // The form offers only the ones in use.
    const { markDoneChoices } = await import("@/lib/service-data");
    const offered = (await markDoneChoices()).map((c) => c.en);
    expect(offered).toContain("Tyre changed");
    expect(offered).not.toContain("Welding done");
  });

  it("a service man can't upload or attach a photo or voice note for someone else's visit", async () => {
    const mine = await newVisit("Vijay Kale");
    const theirs = await newVisit("Mahesh Kamble", "MB");
    await signInAs("Service man", [F.B3.id], "Vijay Kale");
    const { uploadAllowed } = await import("@/lib/upload-access");
    const me = current!;
    expect(await uploadAllowed(me, "VISIT", JSON.stringify({ visitId: mine.id }))).toBe(true);
    expect(await uploadAllowed(me, "VOICE", JSON.stringify({ visitId: mine.id }))).toBe(true);
    expect(await uploadAllowed(me, "VISIT", JSON.stringify({ visitId: theirs.id }))).toBe(false);
    expect(await uploadAllowed(me, "VOICE", JSON.stringify({ visitId: theirs.id }))).toBe(false);
    expect(await uploadAllowed(me, "VOICE", null)).toBe(false);
    expect(await uploadAllowed(me, "VISIT", "not json")).toBe(false);
    expect(await uploadAllowed(me, "PHOTO", null)).toBe(false); // expense photos aren't his

    const { registerUpload } = await import("@/lib/actions/orders");
    expect(await registerUpload({ pathname: "local/visit/x.jpg", fileName: "x.jpg", kind: "VISIT", visitId: theirs.id })).toMatchObject({ ok: false, message: "This visit could not be found." });
    expect(await registerUpload({ pathname: "local/voice/x.webm", fileName: "x.webm", kind: "VOICE", visitId: theirs.id })).toMatchObject({ ok: false, message: "This visit could not be found." });
    expect(await registerUpload({ pathname: "local/voice/x.webm", fileName: "x.webm", kind: "VOICE" })).toMatchObject({ ok: false, message: "This visit could not be found." });
    // His own visit gets past the check (storage isn't set up in tests).
    expect(await registerUpload({ pathname: "local/voice/x.webm", fileName: "x.webm", kind: "VOICE", visitId: mine.id })).toMatchObject({ ok: false, message: expect.not.stringMatching(/could not be found/) });

    // A file uploaded for another visit can't be attached here, and isn't his to open.
    const [f] = await db.insert(s.files).values({ kind: "VOICE", blobPath: "local/voice/y.webm", fileName: "y.webm", size: 10, mime: "audio/webm", refId: theirs.id }).returning();
    const { recordVisitResultAction } = await import("@/lib/actions/service");
    expect(await recordVisitResultAction(mine.id, { outcome: "NOT_THERE", voiceFileId: f.id }, randomUUID())).toMatchObject({ ok: false, message: expect.stringMatching(/voice note could not be found/) });
    const { GET } = await import("@/app/api/files/[id]/route");
    const res = await GET(new Request(`http://localhost/api/files/${f.id}`), { params: Promise.resolve({ id: f.id }) } as never);
    expect(res.status).toBe(403);
    // The Branch 3 manager can't open a Main Branch visit's voice note either; the Owner can.
    current = dealerUser("Branch manager", [F.B3.id], VIRAJ_MODULES);
    expect((await GET(new Request(`http://localhost/api/files/${f.id}`), { params: Promise.resolve({ id: f.id }) } as never)).status).toBe(403);
    current = dealerUser("Owner", "all", VIRAJ_MODULES);
    expect((await GET(new Request(`http://localhost/api/files/${f.id}`), { params: Promise.resolve({ id: f.id }) } as never)).status).not.toBe(403);
  });

  it("the unit history shows the result and the work tiles", async () => {
    const v = await newVisit("Vijay Kale");
    const { recordVisitResult } = await import("@/db/service-writer");
    await recordVisitResult(db, v.id, { outcome: "NOT_THERE" }, { today: TODAY, by: { name: "Vijay Kale" } });
    await recordVisitResult(db, v.id, { outcome: "DONE", workChoiceIds: [(await tile("Gearbox oil changed")).id] }, { today: TODAY, by: { name: "Vijay Kale" } });
    const { serialNo } = await visitRow(v.id);
    current = dealerUser("Branch manager", [F.B3.id], VIRAJ_MODULES);
    const { getUnitPage } = await import("@/lib/units-data");
    const page = await getUnitPage(serialNo!);
    const visits = page.units.flatMap((u) => u.timeline).filter((e) => e.visit);
    expect(visits.map((e) => e.visit!.outcome).slice(-2)).toEqual(["NOT_THERE", "DONE"]);
    expect(visits.at(-1)!.visit!.workTiles.map((t) => t.en)).toEqual(["Gearbox oil changed"]);
    expect(visits.at(-1)!.visit!.visitId).toBe(v.id);
  });
});
