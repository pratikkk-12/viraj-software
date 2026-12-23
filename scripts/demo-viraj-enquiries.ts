/**
 * Viraj demo: about 40 enquiries over the last 3 months, mostly at Main Branch and Branch 2.
 * About half come from Meta ads. Some follow-ups are overdue or due today. Won ones are linked to
 * real demo sales; Lost ones have their reasons. Sample names and mobiles only.
 */
import { and, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import type { DB, Tx } from "../db/client";
import { createEnquiry, doneFollowUp, ensureDealerCrmDefaults, markWonWithSale, moveEnquiry, planFollowUp } from "../db/enquiry-writer";
import * as s from "../db/schema";
import { addDays } from "../lib/tickets";
import { ist, seeded, type VirajContext } from "./demo-viraj";

/** The demo salespeople and branch manager, as team members (their sign-in is added with the demo users). */
export const ENQUIRY_PEOPLE = { MB: "Rahul More", B2: "Priya Shinde", B3: "Ganesh Jadhav" } as const;

const NAMES = [
  "Pandurang Shelke", "Nitin Waghmare", "Ramesh Taware", "Sachin Khade", "Kailas Dhumal", "Rajendra Bhor", "Vikas Lonkar", "Ganesh Holkar",
  "Tukaram Mane", "Shivaji Kadam", "Anil Chavan", "Prakash Yadav", "Santosh Ghule", "Bhausaheb Thorat", "Mohan Salunkhe", "Dnyaneshwar Jadhav",
  "Ravindra Pawar", "Sunil Gawade", "Hanumant Bhosale", "Amol Deshmukh", "Yogesh Kale", "Machhindra Shinde", "Bapu Jagtap", "Kisan More",
  "Somnath Garje", "Balu Wable", "Vilas Gore", "Popat Kshirsagar", "Satish Dhole", "Laxman Gholap", "Navnath Phule", "Sandip Bankar",
];
const VILLAGES: [string, string, string][] = [
  ["Bhigwan", "Indapur", "Pune"], ["Nimgaon", "Indapur", "Pune"], ["Supe", "Baramati", "Pune"], ["Morgaon", "Baramati", "Pune"],
  ["Patas", "Daund", "Pune"], ["Kedgaon", "Daund", "Pune"], ["Lonand", "Khandala", "Satara"], ["Phaltan", "Phaltan", "Satara"],
  ["Karmala", "Karmala", "Solapur"], ["Akluj", "Malshiras", "Solapur"],
];
const META_FORMS = [
  { id: "1180000000000001", name: "Rotavator offer - Kharif", campaign: "Rotavator Kharif 2026", ad: "7 ft rotavator video" },
  { id: "1180000000000002", name: "Cultivator enquiry", campaign: "Cultivator Rabi 2026", ad: "9 tyne photo" },
];
const OTHER_SOURCES = ["Walk-in", "Phone call", "Reference", "Mela or exhibition"];

type Plan = { stage: "New enquiry" | "Contacted" | "Negotiation" | "Won" | "Lost"; follow?: number; lost?: [string, string?] };
// 40 enquiries: what happened to each one.
const PLANS: Plan[] = [
  ...Array.from({ length: 9 }, (_, i): Plan => ({ stage: "New enquiry", follow: [0, -1, 1, 0, 2, -3, 1, 0, 3][i] })),
  ...Array.from({ length: 9 }, (_, i): Plan => ({ stage: "Contacted", follow: [0, -2, 1, 3, -1, 5, 0, 2, 7][i] })),
  ...Array.from({ length: 6 }, (_, i): Plan => ({ stage: "Negotiation", follow: [1, -4, 0, 2, 4, -1][i] })),
  ...Array.from({ length: 8 }, (): Plan => ({ stage: "Won" })),
  { stage: "Lost", lost: ["Price too high"] },
  { stage: "Lost", lost: ["Bought elsewhere"] },
  { stage: "Lost", lost: ["Not interested now"] },
  { stage: "Lost", lost: ["No answer"] },
  { stage: "Lost", lost: ["Loan or finance not approved"] },
  { stage: "Lost", lost: ["Price too high"] },
  { stage: "Lost", lost: ["Other", "Wants a tractor-mounted sprayer, which we don't sell"] },
  { stage: "Lost", lost: ["Bought elsewhere"] },
];

/** The team members for the salespeople (before the demo users, who take them over by name). */
export async function virajEnquiryPeople(db: DB | Tx) {
  const ids: Record<string, string> = {};
  for (const name of Object.values(ENQUIRY_PEOPLE)) {
    const [tm] = await db.select().from(s.teamMembers).where(eq(s.teamMembers.name, name));
    ids[name] = tm?.id ?? (await db.insert(s.teamMembers).values({ name, sortOrder: 50 }).returning())[0].id;
  }
  return ids;
}

export async function virajEnquiries(db: DB | Tx, x: VirajContext) {
  await ensureDealerCrmDefaults(db);
  const people = await virajEnquiryPeople(db);
  const rnd = seeded(20260601);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const [stages, reasons] = await Promise.all([db.select().from(s.crmStages), db.select().from(s.crmLostReasons)]);
  const stage = (n: string) => stages.find((st) => st.name === n)!;
  const machines = [x.products.RT5, x.products.RT6, x.products.RT7, x.products.CV9];
  const loadStart = new Date();
  // The two demo lead forms: the rotavator one goes to Main Branch (questions mapped), the cultivator one isn't set up yet.
  await db.insert(s.metaForms).values([
    { formId: META_FORMS[0].id, name: META_FORMS[0].name, firmId: x.firms.MB.id, questions: ["Which machine?", "Your village?"], mapping: { which_machine: "interested", your_village: "village" }, lastLeadAt: ist(addDays(x.today, -1), 18) },
    { formId: META_FORMS[1].id, name: META_FORMS[1].name, questions: ["Tractor HP?"], mapping: {}, lastLeadAt: ist(addDays(x.today, -2), 18) },
  ]);
  // Won ones: real demo sales to farmers (one per customer), most recent first.
  const wonSales = await db
    .select({ id: s.sales.id, firmId: s.sales.firmId, customerId: s.sales.customerId, day: s.sales.invoiceDate, name: s.customers.companyName, mobile: s.customers.mobile, village: s.customers.village, taluka: s.customers.taluka, district: s.customers.district })
    .from(s.sales)
    .innerJoin(s.customers, eq(s.customers.id, s.sales.customerId))
    .where(and(isNotNull(s.customers.mobile), sql`${s.customers.gstin} is null`, eq(s.sales.status, "FINAL"), gt(s.sales.invoiceDate, addDays(x.today, -90))))
    .orderBy(desc(s.sales.invoiceDate));
  const seenCust = new Set<string>();
  const wonPool = wonSales.filter((w) => w.firmId !== x.firms.B4.id && !seenCust.has(w.customerId!) && seenCust.add(w.customerId!));

  const firmFor = (i: number) => (i % 10 < 5 ? x.firms.MB : i % 10 < 8 ? x.firms.B2 : x.firms.B3);
  const personFor = (firmId: string) => (firmId === x.firms.MB.id ? people[ENQUIRY_PEOPLE.MB] : firmId === x.firms.B2.id ? people[ENQUIRY_PEOPLE.B2] : people[ENQUIRY_PEOPLE.B3]);
  let n = 0;
  let won = 0;
  for (const [i, plan] of PLANS.entries()) {
    const fromMeta = i % 2 === 0;
    const sale = plan.stage === "Won" ? wonPool[won++] : undefined;
    if (plan.stage === "Won" && !sale) continue;
    const firm = sale ? (sale.firmId === x.firms.MB.id ? x.firms.MB : sale.firmId === x.firms.B2.id ? x.firms.B2 : x.firms.B3) : firmFor(i);
    // Enquiries come in over 3 months; the open ones are more recent.
    const ageDays = sale ? Math.max(3, Math.round((Date.parse(x.today) - Date.parse(sale.day)) / 86_400_000) + 4 + Math.floor(rnd() * 10)) : plan.stage === "Lost" ? 20 + Math.floor(rnd() * 60) : plan.stage === "New enquiry" ? Math.floor(rnd() * 4) : 4 + Math.floor(rnd() * 30);
    const createdDay = addDays(x.today, -ageDays);
    const at = ist(createdDay, 9 + Math.floor(rnd() * 9), Math.floor(rnd() * 60));
    const [village, taluka, district] = pick(VILLAGES);
    const product = pick(machines);
    const form = pick(META_FORMS);
    // Unassigned: a few new ones, so "Take this enquiry" and assigning can be tried.
    const assigned = plan.stage === "New enquiry" && i % 3 === 0 ? null : personFor(firm.id);
    const e = await createEnquiry(db, {
      firmId: firm.id,
      name: sale?.name ?? NAMES[i % NAMES.length],
      mobile: sale?.mobile ?? `98${String(22000000 + i * 7919).padStart(8, "0")}`,
      village: sale?.village ?? village,
      taluka: sale?.taluka ?? taluka,
      district: sale?.district ?? district,
      productIds: [product.id],
      interestedText: fromMeta ? null : pick(["Wants to see it working first", "Asking about loan", "Comparing with another brand", null]),
      source: fromMeta ? "Meta ad" : pick(OTHER_SOURCES),
      assignedTo: assigned,
      // New ones: the first call is still to do. The others: a first call the day after, done below.
      nextFollowUp: plan.stage === "New enquiry" ? (plan.follow != null ? addDays(x.today, plan.follow) : null) : addDays(createdDay, 1),
      meta: fromMeta ? { leadId: `${9_000_000_000_000_000 + i}`, formId: form.id, formName: form.name, campaign: form.campaign, ad: form.ad, createdAt: at } : null,
      by: { name: "Demo data" },
      at,
      demoLoad: true,
    });
    n++;
    if (fromMeta) await db.insert(s.metaLeads).values({ leadgenId: `${9_000_000_000_000_000 + i}`, via: "webhook", formId: form.id, status: "DONE", leadId: e.id, receivedAt: at, processedAt: at });
    const later = (d: number, hh = 12) => ist(addDays(createdDay, Math.min(d, ageDays)), hh);
    const stamp = async (when: Date) => {
      await db.update(s.leadEvents).set({ createdAt: when }).where(and(eq(s.leadEvents.leadId, e.id), gt(s.leadEvents.createdAt, loadStart)));
      await db.update(s.leads).set({ updatedAt: when }).where(eq(s.leads.id, e.id));
    };
    // Priority stars on some open ones, so sorting by priority shows something.
    if (plan.follow != null && i % 3 !== 1) await db.update(s.leads).set({ priority: [3, 2, 1, 0][i % 4] }).where(eq(s.leads.id, e.id));
    if (plan.stage === "New enquiry") continue;
    const [first] = await db.select({ id: s.crmActivities.id }).from(s.crmActivities).where(eq(s.crmActivities.leadId, e.id));
    await doneFollowUp(db, first.id, { result: "Answered", note: pick(["Interested, wants the price", "Will visit the shop", "Asked for a demo on his field"]) }, { by: { name: "Demo data" } });
    await db.update(s.crmActivities).set({ doneAt: later(1) }).where(eq(s.crmActivities.id, first.id));
    if (plan.follow != null) {
      const type = (["CALL", "VISIT_FARM", "CALL", "DEMO", "SHOWROOM"] as const)[i % 5];
      await planFollowUp(db, e.id, { type, date: addDays(x.today, plan.follow), time: i % 2 ? "11:00" : null, assignedTo: assigned, note: type === "DEMO" ? "Demo on his field" : null }, { by: { name: "Demo data" }, today: "2000-01-01" });
    }
    await moveEnquiry(db, e.id, stage("Contacted").id);
    await stamp(later(1));
    if (plan.stage === "Contacted") continue;
    if (plan.stage === "Lost") {
      const r = reasons.find((rr) => rr.name === plan.lost![0])!;
      await moveEnquiry(db, e.id, stage("Lost").id, { lostReasonId: r.id, lostNote: plan.lost![1] ?? null });
      const when = later(5 + Math.floor(rnd() * 10), 16);
      await stamp(when);
      await db.update(s.leads).set({ lostAt: when }).where(eq(s.leads.id, e.id));
      continue;
    }
    await moveEnquiry(db, e.id, stage("Negotiation").id);
    await stamp(later(3, 15));
    if (plan.stage === "Negotiation") continue;
    await markWonWithSale(db, e.id, sale!.id, { name: "Demo data" });
    const when = ist(sale!.day, 17);
    await stamp(when);
    await db.update(s.leads).set({ wonAt: when }).where(eq(s.leads.id, e.id));
  }
  x.log(`  ${n} enquiries (${won} won with their bills, ${PLANS.filter((p) => p.stage === "Lost").length} lost, the rest open; half from Meta ads).`);
}
