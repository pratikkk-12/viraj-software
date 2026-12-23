/** Settings > Enquiries > Meta ad leads: status, forms and connector keys (Owner). No secrets are ever read here. */
import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { crmSources, firms, leads, leadSourceKeys, metaForms, metaLeads } from "@/db/schema";
import { need } from "@/lib/auth/guard";
import { questionKey } from "@/lib/enquiries";
import { metaConnected } from "@/lib/meta-graph";
import { META_SOURCE_NAME } from "@/lib/meta-leads";

export async function getMetaSettings() {
  await connection();
  await need(["crm.meta_settings"]);
  const [forms, keys, waiting, firmList, [stats]] = await Promise.all([
    db.select().from(metaForms).orderBy(desc(metaForms.lastLeadAt), asc(metaForms.name)),
    db.select({ id: leadSourceKeys.id, name: leadSourceKeys.name, hint: leadSourceKeys.hint, isActive: leadSourceKeys.isActive, lastUsedAt: leadSourceKeys.lastUsedAt, createdAt: leadSourceKeys.createdAt }).from(leadSourceKeys).orderBy(desc(leadSourceKeys.createdAt)),
    db.select().from(metaLeads).where(eq(metaLeads.status, "WAITING")).orderBy(desc(metaLeads.receivedAt)).limit(50),
    db.select({ id: firms.id, shortName: firms.shortName }).from(firms).orderBy(asc(firms.sortOrder)),
    db
      .select({
        last: sql<string | null>`max(${leads.createdAt})::text`,
        week: sql<number>`count(*) filter (where ${leads.createdAt} > now() - interval '7 days')::int`,
      })
      .from(leads)
      .innerJoin(crmSources, eq(crmSources.id, leads.sourceId))
      .where(eq(crmSources.name, META_SOURCE_NAME)),
  ]);
  return {
    connected: metaConnected(),
    lastLeadAt: stats?.last ?? null,
    leadsThisWeek: Number(stats?.week ?? 0),
    waiting: waiting.map((w) => ({ id: w.leadgenId, error: w.error, attempts: w.attempts, receivedAt: w.receivedAt.toISOString(), via: w.via })),
    forms: forms.map((f) => ({
      formId: f.formId,
      name: f.name,
      firmId: f.firmId,
      turnByTurn: f.turnByTurn,
      fromMeta: /^\d+$/.test(f.formId),
      lastLeadAt: f.lastLeadAt?.toISOString() ?? null,
      questions: f.questions.map((q) => ({ question: q, key: questionKey(q), to: f.mapping[questionKey(q)] ?? "notes" })),
    })),
    keys: keys.map((k) => ({ ...k, lastUsedAt: k.lastUsedAt?.toISOString() ?? null, createdAt: k.createdAt.toISOString() })),
    firms: firmList,
  };
}
export type MetaSettings = Awaited<ReturnType<typeof getMetaSettings>>;
