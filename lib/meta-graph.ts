/**
 * Meta Graph API (server only): fetch one lead, a form's name, and a form's recent leads.
 * The Page access token goes in the Authorization header (never in a URL, so never in a log).
 * Tests mock this module: nothing here is ever called from a test.
 */
import "server-only";
import type { GraphLead } from "./meta-leads";

const LEAD_FIELDS = "created_time,field_data,form_id,ad_id,ad_name,adset_name,campaign_name,platform";

export function metaEnv() {
  return {
    appSecret: process.env.META_APP_SECRET || null,
    verifyToken: process.env.META_VERIFY_TOKEN || null,
    token: process.env.META_PAGE_ACCESS_TOKEN || null,
    pageId: process.env.META_PAGE_ID || null,
    version: (process.env.META_GRAPH_VERSION || "v25.0").replace(/[^v0-9.]/g, ""),
  };
}
/** Connected = the webhook can check signatures and fetch leads. */
export const metaConnected = () => {
  const e = metaEnv();
  return !!(e.appSecret && e.verifyToken && e.token);
};

export class MetaFetchError extends Error {}

async function graph<T>(pathAndQuery: string): Promise<T> {
  const e = metaEnv();
  if (!e.token) throw new MetaFetchError("Meta isn't connected yet (no Page access token in the settings).");
  const url = pathAndQuery.startsWith("https://") ? pathAndQuery : `https://graph.facebook.com/${e.version}/${pathAndQuery}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${e.token}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new MetaFetchError("Meta could not be reached. It will be tried again.");
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: number } }) | null;
  if (!res.ok || !body || body.error) {
    const code = body?.error?.code;
    if (code === 190) throw new MetaFetchError("Meta refused the Page access token (it may have expired). Please make a new one.");
    if (code === 10 || code === 200) throw new MetaFetchError("The app doesn't have permission to read leads yet (leads_retrieval).");
    throw new MetaFetchError(`Meta answered with an error (${res.status}).`);
  }
  return body;
}

export async function fetchLead(leadgenId: string): Promise<GraphLead> {
  return graph<GraphLead>(`${encodeURIComponent(leadgenId)}?fields=${LEAD_FIELDS}`);
}

export async function fetchFormName(formId: string): Promise<string | null> {
  try {
    return (await graph<{ name?: string }>(`${encodeURIComponent(formId)}?fields=name`)).name ?? null;
  } catch {
    return null;
  }
}

/** A form's leads since a time (at most 500, newest first). */
export async function fetchFormLeads(formId: string, since: Date): Promise<GraphLead[]> {
  const filtering = encodeURIComponent(JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: Math.floor(since.getTime() / 1000) }]));
  let next: string | null = `${encodeURIComponent(formId)}/leads?fields=${LEAD_FIELDS}&filtering=${filtering}&limit=100`;
  const out: GraphLead[] = [];
  while (next && out.length < 500) {
    const page: { data?: GraphLead[]; paging?: { next?: string } } = await graph(next);
    out.push(...(page.data ?? []));
    const n = page.paging?.next;
    // Only follow Meta's own links.
    next = n && n.startsWith("https://graph.facebook.com/") ? n.replace(/([?&])access_token=[^&]*&?/, "$1") : null;
  }
  return out;
}

/** The real Graph API, for the webhook, the cron and Settings (tests pass their own). */
export const graphApi = { fetchLead, fetchFormName, fetchFormLeads };
