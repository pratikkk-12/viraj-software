/**
 * Meta ad leads (VIRAJ-CRM-META-PROMPT, Phase 2): the webhook, the connector route, the file import,
 * form mapping and the safety nets. The Graph API is mocked: nothing here ever calls Meta.
 */
import { createHmac } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/current-user";
import type { GraphLead } from "@/lib/meta-leads";
import { VIRAJ_MODULES } from "@/scripts/demo-data";
import { testDb } from "./helpers";
import { dealerUser, firmsByCode, freshVirajData } from "./viraj-helpers";

const skip = !!process.env.SKIP_DB_TESTS;
const { db, pool } = testDb();
let current: CurrentUser | null = null;
let firmCookie: string | undefined;
const afterQueue: Promise<unknown>[] = [];
/** Leads "at Meta" for the mocked Graph API. */
const graphLeads = new Map<string, GraphLead>();
let graphDown = false;
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => current }));
vi.mock("@/db", () => ({ db }));
vi.mock("next/server", () => ({ connection: async () => {}, after: (fn: () => Promise<unknown>) => void afterQueue.push(fn()) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (n === "erpone_firm" && firmCookie ? { value: firmCookie } : undefined), set: () => {}, delete: () => {} }) }));
vi.mock("@/lib/meta-graph", () => {
  const api = {
    fetchLead: async (id: string) => {
      if (graphDown) throw new Error("Meta could not be reached. It will be tried again.");
      const g = graphLeads.get(id);
      if (!g) throw new Error("Meta answered with an error (404).");
      return g;
    },
    fetchFormName: async () => "Rotavator offer - Kharif",
    fetchFormLeads: async (formId: string) => [...graphLeads.values()].filter((g) => g.form_id === formId),
  };
  return {
    graphApi: api,
    ...api,
    metaConnected: () => true,
    metaEnv: () => ({ appSecret: "test-app-secret", verifyToken: "test-verify-token", token: "x", pageId: "1", version: "v25.0" }),
  };
});

afterAll(async () => {
  await pool.end();
});

const sign = (body: string, secret = "test-app-secret") => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
const graph = (id: string, phone: string, extra: Partial<GraphLead> = {}): GraphLead => ({
  id,
  created_time: "2026-11-20T10:00:00+0000",
  form_id: "990001",
  campaign_name: "Kharif",
  ad_name: "Video",
  field_data: [
    { name: "full_name", values: [`Farmer ${id}`] },
    { name: "phone_number", values: [phone] },
    { name: "city", values: ["Supe"] },
    { name: "Which machine?", values: ["7 ft rotavator"] },
  ],
  ...extra,
});
const hook = (ids: string[]) => JSON.stringify({ object: "page", entry: [{ id: "1", time: 1, changes: ids.map((id) => ({ field: "leadgen", value: { leadgen_id: id, form_id: "990001", page_id: "1" } })) }] });
async function postHook(body: string, sig: string | null) {
  const { POST } = await import("@/app/api/meta/webhook/route");
  const res = await POST(new Request("http://x/api/meta/webhook", { method: "POST", body, headers: sig ? { "x-hub-signature-256": sig, "content-type": "application/json" } : {} }));
  await Promise.all(afterQueue.splice(0));
  return res;
}
const leadByMeta = async (id: string) => (await db.select().from(s.leads).where(eq(s.leads.metaLeadId, id)))[0];

describe.skipIf(skip)("Meta ad leads", () => {
  let F: Awaited<ReturnType<typeof firmsByCode>>;
  const as = (role: string, firms: (keyof typeof F)[] | "all", firm?: keyof typeof F) => {
    current = dealerUser(role, firms === "all" ? "all" : firms.map((c) => F[c].id), VIRAJ_MODULES);
    firmCookie = firm ? F[firm].id : undefined;
  };
  beforeAll(async () => {
    await freshVirajData(db);
  }, 180_000);
  beforeEach(async () => {
    F = await firmsByCode(db);
    graphDown = false;
  });

  it("webhook: the verify handshake answers the challenge only with the right token", async () => {
    const { GET } = await import("@/app/api/meta/webhook/route");
    const good = await GET(new Request("http://x/api/meta/webhook?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=4242"));
    expect(good.status).toBe(200);
    expect(await good.text()).toBe("4242");
    expect((await GET(new Request("http://x/api/meta/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=4242"))).status).toBe(403);
  });

  it("webhook: a wrong or missing signature is refused and saves nothing", async () => {
    graphLeads.set("5001", graph("5001", "+919822050001"));
    const body = hook(["5001"]);
    expect((await postHook(body, null)).status).toBe(401);
    expect((await postHook(body, sign(body, "wrong-secret"))).status).toBe(401);
    expect((await postHook(body, sign(`${body} `))).status).toBe(401);
    expect(await db.select().from(s.metaLeads).where(eq(s.metaLeads.leadgenId, "5001"))).toHaveLength(0);
  });

  it("webhook: a signed lead becomes a New enquiry (Meta ad, Main Branch, “Needs a firm”); the same leadgen_id twice makes one enquiry", async () => {
    const body = hook(["5001"]);
    const res = await postHook(body, sign(body));
    expect(res.status).toBe(200);
    const l = await leadByMeta("5001");
    expect(l).toMatchObject({ mobile: "9822050001", firmId: F.MB.id, needsFirm: true, village: "Supe", metaFormId: "990001", metaCampaign: "Kharif", metaAd: "Video", assignedTo: null });
    expect(l.notes).toBe("Which machine?: 7 ft rotavator");
    const [src] = await db.select().from(s.crmSources).where(eq(s.crmSources.id, l.sourceId));
    expect(src.name).toBe("Meta ad");
    const [st] = await db.select().from(s.crmStages).where(eq(s.crmStages.id, l.stageId));
    expect(st.name).toBe("New enquiry");
    // Meta sends it again (and twice at once): still one enquiry.
    await Promise.all([postHook(body, sign(body)), postHook(body, sign(body))]);
    expect(await db.select().from(s.leads).where(eq(s.leads.metaLeadId, "5001"))).toHaveLength(1);
    // The form was seen, with its question, for the Owner to map.
    const [form] = await db.select().from(s.metaForms).where(eq(s.metaForms.formId, "990001"));
    expect(form.questions).toContain("Which machine?");
  });

  it("webhook: when Meta can't be reached the lead stays Waiting with the reason, and the retry adds it", async () => {
    graphLeads.set("5002", graph("5002", "9822050002"));
    graphDown = true;
    const body = hook(["5002"]);
    expect((await postHook(body, sign(body))).status).toBe(200);
    const [w] = await db.select().from(s.metaLeads).where(eq(s.metaLeads.leadgenId, "5002"));
    expect(w).toMatchObject({ status: "WAITING", error: "Meta could not be reached. It will be tried again." });
    expect(await leadByMeta("5002")).toBeUndefined();
    graphDown = false;
    const { retryWaiting } = await import("@/db/meta-lead-writer");
    const { graphApi } = await import("@/lib/meta-graph");
    expect((await retryWaiting(db, graphApi)).done).toBeGreaterThanOrEqual(1);
    expect(await leadByMeta("5002")).toBeDefined();
    expect((await db.select().from(s.metaLeads).where(eq(s.metaLeads.leadgenId, "5002")))[0].status).toBe("DONE");
  });

  it("a lead whose mobile has an open enquiry adds to its history (and moves it to the top) instead of a new card", async () => {
    const before = await leadByMeta("5001");
    graphLeads.set("5003", graph("5003", "09822050001"));
    const body = hook(["5003"]);
    await postHook(body, sign(body));
    expect(await leadByMeta("5003")).toBeUndefined();
    const ev = await db.select().from(s.leadEvents).where(eq(s.leadEvents.leadId, before.id));
    expect(ev.some((e) => e.type === "AGAIN" && e.message.startsWith("Came again from Meta ad"))).toBe(true);
    const after = (await db.select().from(s.leads).where(eq(s.leads.id, before.id)))[0];
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await db.select().from(s.leads).where(eq(s.leads.mobile, "9822050001"))).toHaveLength(1);
  });

  it("form mapping puts answers in the right fields; a mapped form sends its leads to its firm, turn by turn", async () => {
    as("Owner", "all");
    const { saveMetaFormAction } = await import("@/lib/actions/meta-leads");
    const r = await saveMetaFormAction("990001", { firmId: F.B2.id, turnByTurn: false, mapping: { which_machine: "interested" } });
    expect(r.ok).toBe(true);
    // The earlier lead still marked "Needs a firm" moves to Branch 2.
    expect((await leadByMeta("5001")).firmId).toBe(F.B2.id);
    graphLeads.set("5004", graph("5004", "9822050004", { field_data: [{ name: "full_name", values: ["Mapped Farmer"] }, { name: "phone_number", values: ["9822050004"] }, { name: "Which machine?", values: ["Cultivator"] }, { name: "Your village?", values: ["Patas"] }] }));
    const body = hook(["5004"]);
    await postHook(body, sign(body));
    const l = await leadByMeta("5004");
    expect(l).toMatchObject({ firmId: F.B2.id, needsFirm: false, interestedText: "Cultivator", notes: "Your village?: Patas" });
    // A Salesperson can't change the form settings.
    as("Salesperson", ["B2"], "B2");
    expect((await saveMetaFormAction("990001", { firmId: F.MB.id, turnByTurn: false, mapping: {} })).ok).toBe(false);
  });

  it("a phone that isn't a valid mobile is kept, with “Check number”", async () => {
    const { enquiryFromLead } = await import("@/db/meta-lead-writer");
    const r = await enquiryFromLead(db, { metaLeadId: "5005", name: "Short Number", phone: "12345", answers: [] }, "inbound");
    const [l] = await db.select().from(s.leads).where(eq(s.leads.id, r.leadId));
    expect(l).toMatchObject({ mobile: "12345", checkNumber: true });
  });

  it("inbound route: a wrong or switched-off key is refused; a good key makes an enquiry; the per-minute limit holds", async () => {
    const { makeLeadKey, setLeadKeyActive, KEY_CALLS_PER_MINUTE } = await import("@/db/meta-lead-writer");
    const { POST } = await import("@/app/api/leads/inbound/route");
    const call = (key: string | null, body: unknown) => POST(new Request("http://x/api/leads/inbound", { method: "POST", body: JSON.stringify(body), headers: key ? { "x-lead-key": key, "content-type": "application/json" } : {} }));
    const k = await makeLeadKey(db, "Pabbly");
    // Only the hash is stored.
    const [row] = await db.select().from(s.leadSourceKeys).where(eq(s.leadSourceKeys.id, k.id));
    expect(row.keyHash).not.toContain(k.key);
    expect(JSON.stringify(row)).not.toContain(k.key);
    expect((await call(null, { name: "A", phone: "9822060001" })).status).toBe(401);
    expect((await call("vak_wrong", { name: "A", phone: "9822060001" })).status).toBe(401);
    const missing = await call(k.key, { name: "A" });
    expect(missing.status).toBe(400);
    expect((await missing.json()).error).toBe("Missing phone.");
    const ok = await call(k.key, { name: "Inbound Farmer", phone: "+91 98220 60001", village: "Kedgaon", form_name: "Cultivator enquiry", meta_lead_id: "6001" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, result: "created" });
    expect(await leadByMeta("6001")).toMatchObject({ mobile: "9822060001", village: "Kedgaon", metaFormName: "Cultivator enquiry" });
    await setLeadKeyActive(db, k.id, false);
    expect((await call(k.key, { name: "B", phone: "9822060002" })).status).toBe(401);
    // The limit on calls per minute.
    const k2 = await makeLeadKey(db, "Make");
    await db.update(s.leadSourceKeys).set({ windowStart: new Date(), windowCount: KEY_CALLS_PER_MINUTE }).where(eq(s.leadSourceKeys.id, k2.id));
    expect((await call(k2.key, { name: "C", phone: "9822060003" })).status).toBe(429);
  });

  it("file import: the preview finds the duplicates; importing twice adds nothing new", async () => {
    as("Branch manager", ["B3"], "B3");
    const csv = ["id,created_time,ad_name,campaign_name,form_name,full_name,phone_number,city", "l:7001,2026-11-20T10:00:00+05:30,Photo,Rabi,Cultivator enquiry,File Farmer One,p:+919822070001,Akluj", "l:7002,2026-11-20T11:00:00+05:30,Photo,Rabi,Cultivator enquiry,File Farmer Two,p:+919822070002,Karmala", "l:5001,2026-11-20T11:00:00+05:30,Photo,Rabi,Cultivator enquiry,Already Here,p:+919822050001,Supe", ",,,,,No Id Farmer,9822070003,Patas"].join("\n");
    const file = () => {
      const f = new FormData();
      f.set("file", new File([csv], "leads.csv", { type: "text/csv" }));
      return f;
    };
    const { previewMetaImportAction, importMetaFileAction } = await import("@/lib/actions/meta-leads");
    const p = await previewMetaImportAction(file());
    if (!p.ok) throw new Error(p.message);
    expect(p.data.rows.map((r) => r.status)).toEqual(["new", "new", "already", "new"]);
    const first = await importMetaFileAction(file());
    if (!first.ok) throw new Error(first.message);
    expect(first.data).toMatchObject({ added: 3, already: 1, failed: [] });
    // An unmapped form, imported by Branch 3's manager: the leads go to Branch 3.
    expect((await leadByMeta("7001")).firmId).toBe(F.B3.id);
    const second = await importMetaFileAction(file());
    if (!second.ok) throw new Error(second.message);
    expect(second.data).toMatchObject({ added: 0, already: 4 });
    expect(await db.select().from(s.leads).where(eq(s.leads.mobile, "9822070003"))).toHaveLength(1);
    // A Salesperson may not import.
    as("Salesperson", ["MB"], "MB");
    expect((await previewMetaImportAction(file())).ok).toBe(false);
  });

  it("catch-up: a mapped form's recent leads that never arrived are added once", async () => {
    graphLeads.set("5010", graph("5010", "9822050010"));
    const { catchUp } = await import("@/db/meta-lead-writer");
    const { graphApi } = await import("@/lib/meta-graph");
    const a = await catchUp(db, graphApi);
    expect(a.added).toBeGreaterThanOrEqual(1);
    expect((await leadByMeta("5010")).firmId).toBe(F.B2.id);
    const b = await catchUp(db, graphApi);
    expect(b.added).toBe(0);
    const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from leads where meta_lead_id = '5010'`)).rows;
    expect(n).toBe(1);
  });
});
