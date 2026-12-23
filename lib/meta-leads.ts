/**
 * Meta ad leads: the pure parts (no database, no network). Used by the webhook, the connector route,
 * the Meta file import and the tests.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { META_CITY_FIELDS, META_NAME_FIELDS, META_PHONE_FIELDS, questionKey } from "./enquiries";

/** A lead from any way in, before it becomes an enquiry. Only these fields are kept. */
export interface IncomingLead {
  metaLeadId?: string | null;
  formId?: string | null;
  formName?: string | null;
  campaign?: string | null;
  ad?: string | null;
  createdAt?: Date | null;
  name: string;
  phone: string;
  city?: string | null;
  product?: string | null;
  /** The form's own questions and answers ("Which machine?" → "7 ft rotavator"). */
  answers: { question: string; value: string }[];
}

export const META_SOURCE_NAME = "Meta ad";

/** Meta's X-Hub-Signature-256: "sha256=" + HMAC-SHA256 of the raw body with the app secret (constant-time compare). */
export function validMetaSignature(rawBody: string, header: string | null | undefined, appSecret: string | null | undefined): boolean {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  const given = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The webhook's Meta check: the challenge, only when the token matches. */
export function verifyChallenge(params: URLSearchParams, verifyToken: string | null | undefined): string | null {
  if (!verifyToken) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  const token = params.get("hub.verify_token") ?? "";
  const a = Buffer.from(token);
  const b = Buffer.from(verifyToken);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return params.get("hub.challenge");
}

/** The leadgen ids (and form ids) in a webhook body. Anything else is ignored. */
export function leadgenIdsFromWebhook(body: unknown): { leadgenId: string; formId: string | null }[] {
  const out: { leadgenId: string; formId: string | null }[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) {
    const changes = (e as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const ch = c as { field?: string; value?: { leadgen_id?: unknown; form_id?: unknown } };
      if (ch?.field !== "leadgen") continue;
      const id = ch.value?.leadgen_id;
      if ((typeof id === "string" || typeof id === "number") && /^\d{1,30}$/.test(String(id))) out.push({ leadgenId: String(id), formId: ch.value?.form_id != null ? String(ch.value.form_id).slice(0, 40) : null });
    }
  }
  return out;
}

const text = (v: unknown, max = 300) => {
  const t = String(v ?? "").trim().replace(/\s+/g, " ");
  return t ? t.slice(0, max) : null;
};
/** Meta writes phones as "p:+919876543210" and ids as "l:123" in its files. */
const unprefix = (v: string) => v.replace(/^[a-z]{1,3}:/i, "");

/** Splits name / phone / city from the form's own questions. */
export function splitFields(fields: { name: string; value: string }[]): Pick<IncomingLead, "name" | "phone" | "city" | "answers"> {
  let first = "";
  let last = "";
  let full = "";
  let phone = "";
  let city: string | null = null;
  const answers: { question: string; value: string }[] = [];
  for (const f of fields) {
    const k = questionKey(f.name);
    const v = (f.value ?? "").trim();
    if (!v) continue;
    if (k === "full_name" || k === "name") full = v;
    else if (k === "first_name") first = v;
    else if (k === "last_name") last = v;
    else if (META_PHONE_FIELDS.includes(k)) phone ||= unprefix(v);
    else if (META_CITY_FIELDS.includes(k)) city = v;
    else if (!META_NAME_FIELDS.includes(k)) answers.push({ question: f.name.trim().slice(0, 200), value: v.slice(0, 500) });
  }
  return { name: (full || [first, last].filter(Boolean).join(" ")).slice(0, 120), phone: phone.slice(0, 20), city: city?.slice(0, 80) ?? null, answers: answers.slice(0, 30) };
}

/** A lead as the Graph API returns it (GET /<leadgen_id>). */
export interface GraphLead {
  id: string;
  created_time?: string;
  form_id?: string;
  ad_name?: string;
  campaign_name?: string;
  field_data?: { name: string; values?: string[] }[];
}
export function leadFromGraph(g: GraphLead, formName?: string | null): IncomingLead {
  const fields = (g.field_data ?? []).map((f) => ({ name: f.name, value: (f.values ?? []).join(", ") }));
  const created = g.created_time ? new Date(g.created_time) : null;
  return {
    metaLeadId: String(g.id),
    formId: g.form_id ? String(g.form_id) : null,
    formName: formName ?? null,
    campaign: text(g.campaign_name, 200),
    ad: text(g.ad_name, 200),
    createdAt: created && !Number.isNaN(created.getTime()) ? created : null,
    ...splitFields(fields),
  };
}

/** The connector route's JSON (Pabbly, Make, Zapier). */
export function leadFromInbound(body: unknown): { lead: IncomingLead } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Please send a JSON object." };
  const b = body as Record<string, unknown>;
  const name = text(b.name ?? b.full_name, 120);
  const phone = text(b.phone ?? b.phone_number ?? b.mobile, 20);
  if (!name && !phone) return { error: "Missing name and phone." };
  if (!name) return { error: "Missing name." };
  if (!phone) return { error: "Missing phone." };
  const answers: { question: string; value: string }[] = [];
  const extra = b.answers ?? b.questions;
  if (Array.isArray(extra)) {
    for (const a of extra.slice(0, 30)) {
      const q = text((a as Record<string, unknown>)?.question, 200);
      const v = text((a as Record<string, unknown>)?.answer ?? (a as Record<string, unknown>)?.value, 500);
      if (q && v) answers.push({ question: q, value: v });
    }
  } else if (extra && typeof extra === "object") {
    for (const [q, v] of Object.entries(extra as Record<string, unknown>).slice(0, 30)) {
      const val = text(v, 500);
      if (val) answers.push({ question: q.slice(0, 200), value: val });
    }
  }
  const id = text(b.meta_lead_id ?? b.leadgen_id ?? b.lead_id, 40);
  const created = b.created_time ? new Date(String(b.created_time)) : null;
  return {
    lead: {
      metaLeadId: id ? unprefix(id) : null,
      formId: text(b.form_id, 40),
      formName: text(b.form_name ?? b.form, 200),
      campaign: text(b.campaign_name ?? b.campaign, 200),
      ad: text(b.ad_name ?? b.ad, 200),
      createdAt: created && !Number.isNaN(created.getTime()) ? created : null,
      name,
      phone: unprefix(phone),
      city: text(b.village ?? b.city, 80),
      product: text(b.product, 200),
      answers,
    },
  };
}

// ---- The file from Meta (Leads Center or Instant forms > Download) ---------------------------------

/** Standard columns in Meta's lead files (everything else is one of the form's questions). */
const FILE_COLUMNS: Record<string, keyof IncomingLead | "skip"> = {
  id: "metaLeadId",
  lead_id: "metaLeadId",
  created_time: "createdAt",
  form_id: "formId",
  form_name: "formName",
  campaign_name: "campaign",
  ad_name: "ad",
  ad_id: "skip",
  adset_id: "skip",
  adset_name: "skip",
  campaign_id: "skip",
  is_organic: "skip",
  platform: "skip",
  lead_status: "skip",
  inbox_url: "skip",
  email: "skip",
};

/** Text of an uploaded CSV: Meta's files are often UTF-16 with tabs. */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  const t = new TextDecoder("utf-8").decode(bytes);
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
}

/** Rows of a CSV (comma or tab, quotes allowed). */
export function parseCsv(t: string): string[][] {
  const firstLine = t.slice(0, t.indexOf("\n") < 0 ? t.length : t.indexOf("\n"));
  const sep = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** Leads from a table with a header row (CSV or the first sheet of an XLSX). Rows without name and phone are skipped. */
export function leadsFromTable(table: string[][]): { leads: (IncomingLead & { rowNo: number })[]; skipped: number[] } {
  const [header, ...rest] = table;
  if (!header) return { leads: [], skipped: [] };
  const cols = header.map((h) => ({ raw: h.trim(), key: questionKey(h) }));
  if (!cols.some((c) => META_PHONE_FIELDS.includes(c.key))) throw new Error("NO_PHONE_COLUMN");
  const leads: (IncomingLead & { rowNo: number })[] = [];
  const skipped: number[] = [];
  rest.forEach((r, i) => {
    const fields: { name: string; value: string }[] = [];
    const meta: Partial<Record<keyof IncomingLead, string>> = {};
    cols.forEach((c, j) => {
      const v = (r[j] ?? "").trim();
      if (!v) return;
      const known = FILE_COLUMNS[c.key];
      if (known === "skip") return;
      if (known) meta[known] = unprefix(v);
      else fields.push({ name: c.raw, value: v });
    });
    const f = splitFields(fields);
    if (!f.name || !f.phone) return void skipped.push(i + 2);
    const created = meta.createdAt ? new Date(meta.createdAt) : null;
    leads.push({
      rowNo: i + 2,
      metaLeadId: meta.metaLeadId && /^\d{1,30}$/.test(meta.metaLeadId) ? meta.metaLeadId : null,
      formId: meta.formId?.slice(0, 40) ?? null,
      formName: meta.formName?.slice(0, 200) ?? null,
      campaign: meta.campaign?.slice(0, 200) ?? null,
      ad: meta.ad?.slice(0, 200) ?? null,
      createdAt: created && !Number.isNaN(created.getTime()) ? created : null,
      ...f,
    });
  });
  return { leads, skipped };
}

/** The mapped answers: where each of the form's questions goes. Unmapped answers go into the notes as "Question: answer". */
export function applyMapping(lead: Pick<IncomingLead, "answers" | "city" | "product">, mapping: Record<string, string>) {
  const out = { village: null as string | null, taluka: null as string | null, district: null as string | null, interested: [] as string[], notes: [] as string[] };
  for (const a of lead.answers) {
    const to = mapping[questionKey(a.question)];
    if (to === "village" || to === "taluka" || to === "district") out[to] ||= a.value.slice(0, 80);
    else if (to === "interested") out.interested.push(a.value);
    else out.notes.push(`${a.question}: ${a.value}`);
  }
  if (!out.village && lead.city) out.village = lead.city;
  if (lead.product) out.interested.unshift(lead.product);
  return { village: out.village, taluka: out.taluka, district: out.district, interestedText: out.interested.join(", ").slice(0, 300) || null, notes: out.notes.join("\n").slice(0, 2000) || null };
}
