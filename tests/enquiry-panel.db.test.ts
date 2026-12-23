/**
 * Enquiries: calmer cards and a side panel. The panel opens only an enquiry the person may open,
 * stage chips are logged (Lost needs a reason), follow-ups are planned activities (the next one is
 * the earliest open one; old dates are moved across), sorting and filters, and one save per double click.
 */
import { eq, sql } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/current-user";
import { todayInIndia, addDays } from "@/lib/tickets";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData, TEST_TEAM_MEMBER_ID, TEST_USER_ID } from "./viraj-helpers";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (n === "erpone_firm" && firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {}, refresh: () => {} }),
  usePathname: () => "/enquiries",
  useSearchParams: () => new URLSearchParams(),
}));

afterAll(async () => {
  await pool.end();
});

const key = () => `k-${Math.random().toString(36).slice(2)}-${Date.now()}`;

describe.skipIf(skip)("Enquiries: cards and side panel", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const as = (role: string, firms: (keyof typeof F)[] | "all", firm?: keyof typeof F) => {
    current = dealerUser(role, firms === "all" ? "all" : firms.map((c) => F[c].id), VIRAJ_MODULES);
    firmCookie = firm ? F[firm].id : undefined;
  };
  const A = () => import("@/lib/actions/enquiries");
  const D = () => import("@/lib/enquiries-data");
  const stage = async (name: string) => (await db.select().from(s.crmStages).where(eq(s.crmStages.name, name)))[0];
  const today = todayInIndia();

  beforeAll(async () => {
    await freshVirajData(db);
    F = await firmsByCode(db);
    const [role] = await db.select().from(s.roles).where(eq(s.roles.name, "Salesperson"));
    await db.update(s.appUsers).set({ canSignIn: true }).where(eq(s.appUsers.id, TEST_USER_ID));
    if (role) await db.insert(s.userRoles).values({ userId: TEST_USER_ID, roleId: role.id }).onConflictDoNothing();
    await db.insert(s.userFirms).values({ userId: TEST_USER_ID, firmId: F.MB.id }).onConflictDoNothing();
  }, 180_000);

  it("cards have no call button; the panel opens from the link only for someone who may open the enquiry", async () => {
    as("Branch manager", ["MB"], "MB");
    const { getEnquiryBoard, getEnquiry } = await D();
    const board = await getEnquiryBoard({});
    expect(board.cards.length).toBeGreaterThan(3);
    const { EnquiriesBoard } = await import("@/components/enquiries/board");
    const html = renderToStaticMarkup(createElement(EnquiriesBoard, { board, panel: null, today }));
    expect(html).toContain('data-testid="enquiry-card"');
    expect(html).not.toMatch(/href="tel:/);
    expect(html).not.toContain("Move to…");

    // Rahul More's enquiry: the test salesperson (also at Main Branch) gets nothing by changing the link.
    const [rahul] = await db.select().from(s.teamMembers).where(eq(s.teamMembers.name, "Rahul More"));
    const [theirs] = await db.select().from(s.leads).where(eq(s.leads.assignedTo, rahul.id)).limit(1);
    expect(await getEnquiry(theirs.id)).not.toBeNull();
    as("Salesperson", ["MB"], "MB");
    expect(await getEnquiry(theirs.id)).toBeNull();
    const { planFollowUpAction, setEnquiryPriorityAction } = await A();
    expect((await planFollowUpAction(theirs.id, { type: "CALL", date: addDays(today, 1) }, key())).ok).toBe(false);
    expect((await setEnquiryPriorityAction(theirs.id, 3)).ok).toBe(false);
  });

  it("each firm numbers its enquiries in its own series, and a column's + starts the enquiry in that stage", async () => {
    as("Salesperson", ["MB"], "MB");
    const { createEnquiryAction } = await A();
    const contacted = await stage("Contacted");
    const a = await createEnquiryAction({ name: "Series Test", mobile: "9371100001", source: "Walk-in", stageId: contacted.id, requestKey: key() });
    if (!a.ok) throw new Error(a.message);
    expect(a.data.leadNo).toMatch(/^MB\/EN\/\d{2}-\d{2}\/\d{4}$/);
    const [row] = await db.select().from(s.leads).where(eq(s.leads.id, a.data.id));
    expect(row.stageId).toBe(contacted.id);
    // An older enquiry numbered in the old shared series (seq 900): the firm's series carries on after it.
    const [old] = await db.select().from(s.leads).where(eq(s.leads.id, a.data.id));
    await db.update(s.leads).set({ seq: 900 }).where(eq(s.leads.id, old.id));
    await db.delete(s.leadCounters).where(eq(s.leadCounters.fy, `MB:${old.fy}`));
    const next = await createEnquiryAction({ name: "After Old", mobile: "9371100009", source: "Walk-in", requestKey: key() });
    if (!next.ok) throw new Error(next.message);
    expect(next.data.leadNo).toMatch(/\/0901$/);
    const won = await stage("Won");
    const b = await createEnquiryAction({ name: "Not Won Yet", mobile: "9371100002", source: "Walk-in", stageId: won.id, requestKey: key() });
    expect(b.ok).toBe(false);
  });

  it("moving from the stage chips is in the history, and Lost needs a reason", async () => {
    as("Salesperson", ["MB"], "MB");
    const { createEnquiryAction, moveEnquiryAction } = await A();
    const e = await createEnquiryAction({ name: "Chip Test", mobile: "9371100003", source: "Walk-in", requestKey: key() });
    if (!e.ok) throw new Error(e.message);
    expect((await moveEnquiryAction(e.data.id, (await stage("Negotiation")).id, null, key())).ok).toBe(true);
    const lost = await stage("Lost");
    const noReason = await moveEnquiryAction(e.data.id, lost.id, null, key());
    expect(noReason.ok).toBe(false);
    const { getEnquiry } = await D();
    const d = await getEnquiry(e.data.id);
    expect(d?.history.map((h) => h.message)).toContain("Moved from New enquiry to Negotiation");
    expect(d?.stage.name).toBe("Negotiation");
  });

  it("follow-ups: plan one, mark it done with a result; the next follow-up is the earliest open one; Home shows them", async () => {
    as("Salesperson", ["MB"], "MB");
    const { createEnquiryAction, planFollowUpAction, doneFollowUpAction } = await A();
    const e = await createEnquiryAction({ name: "Follow Test", mobile: "9371100004", source: "Walk-in", nextFollowUp: today, requestKey: key() });
    if (!e.ok) throw new Error(e.message);
    // The form's date became a planned Call for today.
    const { getEnquiry, getFollowUpsToday } = await D();
    let d = await getEnquiry(e.data.id);
    expect(d?.followUps.map((f) => [f.type, f.date])).toEqual([["CALL", today]]);
    // A Visit to farm tomorrow, and a Demo next week; a past date is refused.
    expect((await planFollowUpAction(e.data.id, { type: "VISIT_FARM", date: addDays(today, 1), time: "10:30" }, key())).ok).toBe(true);
    expect((await planFollowUpAction(e.data.id, { type: "DEMO", date: addDays(today, 7) }, key())).ok).toBe(true);
    expect((await planFollowUpAction(e.data.id, { type: "CALL", date: addDays(today, -1) }, key())).ok).toBe(false);
    let [l] = await db.select().from(s.leads).where(eq(s.leads.id, e.data.id));
    expect(l.nextFollowUp).toBe(today);
    // Today's Call: No answer. The next follow-up moves to tomorrow's Visit.
    d = await getEnquiry(e.data.id);
    const call = d!.followUps.find((f) => f.type === "CALL")!;
    const k = key();
    const [r1, r2] = await Promise.all([doneFollowUpAction(call.id, { result: "No answer", note: "Phone off" }, k), doneFollowUpAction(call.id, { result: "No answer", note: "Phone off" }, k)]);
    expect(r1.ok && r2.ok).toBe(true);
    [l] = await db.select().from(s.leads).where(eq(s.leads.id, e.data.id));
    expect(l.nextFollowUp).toBe(addDays(today, 1));
    d = await getEnquiry(e.data.id);
    expect(d?.followUps.map((f) => f.label)).toEqual(["Visit to farm", "Demo"]);
    expect(d?.doneFollowUps[0].outcome).toBe("No answer: Phone off");
    expect(d?.history.filter((h) => h.message.startsWith("Call done"))).toHaveLength(1);
    // Home "Follow-ups today": the done Call (with its result) and tomorrow's Visit, with their types.
    const home = await getFollowUpsToday();
    const mine = home.list.filter((x) => x.id === e.data.id);
    expect(mine.map((x) => [x.type, x.when])).toEqual(expect.arrayContaining([["Call", "done"], ["Visit to farm", "tomorrow"]]));
    expect(mine.find((x) => x.when === "done")?.outcome).toBe("No answer: Phone off");
    // Accounts can look but not plan.
    as("Accounts", "all");
    expect((await getEnquiry(e.data.id))?.canEdit).toBe(false);
    expect((await planFollowUpAction(e.data.id, { type: "CALL", date: addDays(today, 2) }, key())).ok).toBe(false);
  });

  it("old next follow-up dates are moved across into planned Calls, once", async () => {
    const { createEnquiry, backfillFollowUps } = await import("@/db/enquiry-writer");
    const e = await createEnquiry(db, { firmId: F.MB.id, name: "Old Style", mobile: "9371100005", source: "Walk-in" });
    await db.update(s.leads).set({ nextFollowUp: addDays(today, 2) }).where(eq(s.leads.id, e.id));
    expect(await backfillFollowUps(db)).toBeGreaterThanOrEqual(1);
    expect(await backfillFollowUps(db)).toBe(0);
    const acts = await db.select().from(s.crmActivities).where(eq(s.crmActivities.leadId, e.id));
    expect(acts.map((a) => [a.type, a.dueDate, a.doneAt])).toEqual([["CALL", addDays(today, 2), null]]);
  });

  it("sorting by priority and each filter return the right cards", async () => {
    as("Branch manager", ["MB"], "MB");
    const { createEnquiryAction, setEnquiryPriorityAction } = await A();
    const three = await createEnquiryAction({ name: "Three Stars", mobile: "9371100006", source: "Reference", nextFollowUp: addDays(today, 3), requestKey: key() });
    const none = await createEnquiryAction({ name: "No Plan", mobile: "9371100007", source: "Walk-in", requestKey: key() });
    if (!three.ok || !none.ok) throw new Error("not created");
    expect((await setEnquiryPriorityAction(three.data.id, 3)).ok).toBe(true);
    const { getEnquiryBoard } = await D();
    const byPriority = (await getEnquiryBoard({ sort: "priority" })).cards;
    expect(byPriority[0].priority).toBe(3);
    expect(byPriority.map((c) => c.priority)).toEqual([...byPriority.map((c) => c.priority)].sort((a, b) => b - a));
    const ids = async (f: Parameters<typeof getEnquiryBoard>[0]) => (await getEnquiryBoard(f)).cards.map((c) => c.id);
    expect(await ids({ priority: "3" })).toContain(three.data.id);
    expect(await ids({ priority: "3" })).not.toContain(none.data.id);
    expect(await ids({ follow: "week" })).toContain(three.data.id);
    expect(await ids({ follow: "none" })).toContain(none.data.id);
    expect(await ids({ follow: "none" })).not.toContain(three.data.id);
    expect(await ids({ follow: "overdue" })).not.toContain(three.data.id);
    expect(await ids({ added: "today" })).toEqual(expect.arrayContaining([three.data.id, none.data.id]));
    expect(await ids({ added: "pick", from: addDays(today, -400), to: addDays(today, -200) })).not.toContain(three.data.id);
    const [ref] = await db.select().from(s.crmSources).where(eq(s.crmSources.name, "Reference"));
    const refs = (await getEnquiryBoard({ source: ref.id })).cards;
    expect(refs.every((c) => c.source === "Reference")).toBe(true);
    expect(refs.map((c) => c.id)).toContain(three.data.id);
    expect(await ids({ assigned: "none" })).toContain(none.data.id);
    // Overdue: a planned date in the past (demo data has some).
    const overdue = (await getEnquiryBoard({ follow: "overdue" })).cards;
    expect(overdue.every((c) => c.overdue)).toBe(true);
    // Details missing: no village on these two.
    expect((await getEnquiryBoard({ q: "No Plan" })).cards[0].missing).toBe(true);
  });

  it("a double click saves once everywhere: note, plan, new enquiry", async () => {
    as("Salesperson", ["MB"], "MB");
    const { addEnquiryNoteAction, createEnquiryAction, planFollowUpAction } = await A();
    const ck = key();
    const [a, b] = await Promise.all([
      createEnquiryAction({ name: "Twice Panel", mobile: "9371100008", source: "Walk-in", requestKey: ck }),
      createEnquiryAction({ name: "Twice Panel", mobile: "9371100008", source: "Walk-in", requestKey: ck }),
    ]);
    if (!a.ok || !b.ok) throw new Error("not created");
    const id = a.data.id;
    const nk = key();
    await Promise.all([addEnquiryNoteAction(id, "Wants the 7 ft", nk), addEnquiryNoteAction(id, "Wants the 7 ft", nk)]);
    const pk = key();
    await Promise.all([planFollowUpAction(id, { type: "SHOWROOM", date: addDays(today, 2) }, pk), planFollowUpAction(id, { type: "SHOWROOM", date: addDays(today, 2) }, pk)]);
    const events = await db.select().from(s.leadEvents).where(eq(s.leadEvents.leadId, id));
    expect(events.filter((e) => e.type === "NOTE")).toHaveLength(1);
    expect(events.filter((e) => e.type === "FOLLOW_UP")).toHaveLength(1);
    expect((await db.execute<{ n: number }>(sql`select count(*)::int as n from leads where mobile = '9371100008'`)).rows[0].n).toBe(1);
    const { getEnquiry } = await D();
    const d = await getEnquiry(id);
    expect(d?.notesList.map((n) => n.text)).toEqual(["Wants the 7 ft"]);
    expect(d?.assignedTo).toBe(TEST_TEAM_MEMBER_ID);
  });
});
