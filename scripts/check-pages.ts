/**
 * Page safety check (npm run test:pages): opens every page on the dev server in every state and
 * fails on any Next.js error, either in the page or printed in the server console. This catches what
 * only the dev server reports, such as "Next.js encountered the unstable value Date.now() while
 * prerendering" (Cache Components rules), which a build or a browser-only check can miss.
 *
 * States: signed out; signed in as each demo role (the same kind of session "Try it as" makes); a
 * shared shop-floor device with nobody signed in; a PIN session on it; an Admin on it.
 *
 * PAGES_FORBID="acdri|auto ?cluster" also fails on any page containing those words (e.g. for a generic demo).
 * PAGES_STATES="shared device" checks only the states whose names contain that text (comma-separated).
 * PAGES_ONLY="^/sales/,^/inventory/correct" checks only the pages matching those patterns (comma-separated).
 *
 * Runs against the local demo database only (DEMO_MODE=true, a localhost DATABASE_URL). It starts its
 * own dev server, or uses one already running when BASE and DEV_LOG (that server's log file) are set.
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { DEMO_USERS, tryAsRoles, VIRAJ_DEMO_USERS } from "../db/demo-users";
import { visibleComingSoon } from "../lib/coming-soon";
import { isModuleOn, moduleOfPath } from "../lib/modules";
import { DEALER_ROLES, DEFAULT_ROLES } from "../lib/auth/permissions";
import { SETTINGS_TABS } from "../lib/settings-tabs";
import { appUsers, sharedDevices } from "../db/schema";
import { createAuth } from "../lib/auth/better-auth";
import { createSessionToken, SESSION_COOKIE } from "../lib/auth/demo-gate";
import { isDemoMode } from "../lib/auth/demo-mode";
import { DEVICE_COOKIE, FLOOR_COOKIE, floorExpiry, hashToken, newDeviceToken, signFloor } from "../lib/auth/floor-core";
import { scriptDb } from "./demo-data";

const PORT = Number(process.env.PAGES_PORT ?? 3107);
const FORBID = process.env.PAGES_FORBID ? new RegExp(process.env.PAGES_FORBID, "i") : null;
/** The old product name, in any spelling (ERPOne, ERP One, ERP-One, erpone). */
export const OLD_NAME = /erp[\s-]?one/i;

/** A page's text without this project's folder path (it shows in dev-server debug info, never in production). */
export function stripProjectPath(body: string) {
  const roots = [path.resolve("."), path.resolve("..")];
  let out = body;
  for (const r of roots) for (const v of [r, encodeURI(r), r.replaceAll(" ", "%20"), r.replaceAll("/", "\\/")]) out = out.replaceAll(v, "");
  // Internal names that are kept on purpose (never shown as text): the firm picker cookie and the project folder.
  return out.replaceAll("erpone_firm", "").replaceAll("erpone-viraj", "");
}

const ERROR_LINE = /(^|\s)(Error:|⨯|Unhandled|TypeError|ReferenceError)|unstable value|while prerendering|Hydration failed/;

/** Every page in app/, as a URL pattern ("/crm/enquiries/[id]"). Route groups like (app) don't count. */
function pages(dir = path.resolve("app"), base = ""): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) {
      if (e.name === "api" || e.name.startsWith("_")) return [];
      const seg = /^\(.*\)$/.test(e.name) ? "" : `/${e.name}`;
      return pages(path.join(dir, e.name), base + seg);
    }
    return e.name === "page.tsx" ? [base || "/"] : [];
  });
}

async function main() {
  if (!isDemoMode()) throw new Error("Run this against the local demo database (DEMO_MODE=true).");
  const { db, pool } = scriptDb();
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "";
  if (!/localhost|127\.0\.0\.1/.test(url) && !process.env.PAGES_ALLOW_REMOTE) throw new Error("This check signs in as demo users and marks a device as shared: local database only.");
  const auth = createAuth(db);
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set.");

  // ---- real ids for the [id] pages ----
  const one = async (q: ReturnType<typeof sql>) => (await db.execute<{ id: string }>(q)).rows[0]?.id;
  const [set] = (await db.execute<{ modules_on: string[]; coming_soon_set: string }>(sql`select modules_on, coming_soon_set from settings where id = 1`)).rows;
  const COMING_SOON = visibleComingSoon(set?.coming_soon_set, set?.modules_on);
  const ids: Record<string, string | undefined> = {
    "/settings/firms/[id]": await one(sql`select id from firms order by sort_order limit 1`),
    "/settings/employees/[id]": await one(sql`select e.id from employees e where exists (select 1 from expenses x where x.employee_id = e.id and x.advance_back_paise > 0) limit 1`),
    "/service/[id]": await one(sql`select v.id from service_visits v join employees e on e.id = v.employee_id where e.name = 'Vijay Kale' and v.status = 'OPEN' limit 1`),
    "/crane/[id]": await one(sql`select id from crane_jobs order by job_date desc limit 1`),
    // A Branch 3 case, so the Branch manager (Branch 3) opens it too; the rest of the roles are refused.
    "/subsidy/[id]": await one(sql`select c.id from subsidy_cases c join firms f on f.id = c.firm_id order by (f.code = 'B3') desc, c.case_no limit 1`),
    "/inventory/purchases/[id]": await one(sql`select id from purchases order by purchase_date limit 1`),
    "/interfirm/receive/[id]": await one(sql`select id from sales where kind = 'INTERFIRM' and dispatched_at is not null order by invoice_date limit 1`),
    "/interfirm/[id]": await one(sql`select id from sales where kind = 'INTERFIRM' order by invoice_date limit 1`),
    // A bill whose e-way bill is still to make, when there is one (the panel's full form).
    "/sales/[id]": await one(sql`select s.id from sales s left join eway_bills e on e.sale_id = s.id where s.kind = 'RETAIL' order by (e.status = 'NEEDED') desc nulls last, s.invoice_date limit 1`),
    "/u/[serial]": (await one(sql`select serial_no as id from serial_units order by serial_no limit 1`)) ?? "NO-UNITS",
    "/enquiries/[id]": await one(sql`select l.id from leads l join team_members tm on tm.id = l.assigned_to where tm.name = 'Rahul More' and l.deleted_at is null order by l.created_at limit 1`),
    "/crm/enquiries/[id]": await one(sql`select id from leads where deleted_at is null limit 1`),
    "/customers/[id]": await one(sql`select id from customers where deleted_at is null limit 1`),
    "/quotations/[id]": await one(sql`select id from quotations where deleted_at is null limit 1`),
    // An RPT machine: every demo person may see RPT (a machine of another department is refused on purpose).
    "/planning/machines/[id]": await one(sql`select id from machines where dept_code = 'RPT' limit 1`),
    "/inventory/items/[id]": await one(sql`select id from inv_items limit 1`),
    "/inventory/suppliers/[id]": await one(sql`select id from inv_suppliers limit 1`),
    "/inventory/movements/[id]": await one(sql`select id from inv_documents limit 1`),
    "/inventory/counts/[id]": await one(sql`select id from inv_counts limit 1`),
    "/warranty/claims/[id]": await one(sql`select id from warranty_claims limit 1`),
    "/settings/users/[id]": await one(sql`select id from app_users limit 1`),
    "/settings/roles/[id]": await one(sql`select id::text as id from roles limit 1`),
    "/soon/[slug]": COMING_SOON[0]?.slug,
  };
  const urls: string[] = [];
  const problems: string[] = [];
  for (const p of pages()) {
    if (!p.includes("[")) {
      urls.push(p);
      continue;
    }
    const key = Object.keys(ids).find((k) => p.startsWith(k));
    const id = key ? ids[key] : undefined;
    // Nothing left in Coming soon (the dealer list): there's no page to open; old links are checked below.
    if (key === "/soon/[slug]" && !COMING_SOON.length) continue;
    // A page of a module that is switched off is still opened (it must refuse cleanly), with a made-up id.
    const off = (() => {
      const m = moduleOfPath(p.replace(/\[[^\]]+\]/g, "x"));
      return m ? !isModuleOn(set?.modules_on, m) : false;
    })();
    if ((!key || !id) && off) {
      urls.push(p.replace(/\[[^\]]+\]/g, "00000000-0000-4000-8000-000000000000"));
      continue;
    }
    if (!key || !id) problems.push(`No record to open ${p} with: add it to the ids list in scripts/check-pages.ts`);
    else urls.push(p.replace(/\[[^\]]+\]/, id));
    // Every coming-soon page, not just the first.
    if (key === "/soon/[slug]") for (const m of COMING_SOON.slice(1)) urls.push(`/soon/${m.slug}`);
  }
  // Corrections: a cancelled bill, a bill with a credit note, and the interfirm sale RT-102 is on (its Return goods form).
  if (set?.coming_soon_set === "dealer") {
    for (const q of [
      sql`select '/sales/' || id as id from sales where kind = 'RETAIL' and status = 'CANCELLED' limit 1`,
      sql`select case when s.kind = 'INTERFIRM' then '/interfirm/' else '/sales/' end || s.id as id from trade_notes n join sales s on s.id = n.sale_id limit 1`,
      sql`select '/interfirm/' || sale_id as id from serial_units where serial_no = 'RT-102' and status = 'IN_TRANSIT'`,
      sql`select '/inventory/correct' as id`,
      sql`select '/service/' || visit_id as id from service_visit_parts limit 1`,
      sql`select '/service/' || v.id as id from service_visits v where v.service_bill_id is not null limit 1`,
      sql`select '/statements?customer=' || customer_id as id from sales where kind = 'RETAIL' and customer_id is not null order by invoice_date limit 1`,
      sql`select '/statements?a=' || (select id from firms where code = 'MB') || '&b=' || (select id from firms where code = 'B2') as id`,
      // Enquiries: the side panel for Rahul More's enquiry, the list view, and a few filters.
      sql`select '/enquiries?enquiry=' || l.id as id from leads l join team_members tm on tm.id = l.assigned_to where tm.name = 'Rahul More' and l.deleted_at is null order by l.created_at limit 1`,
      sql`select '/enquiries?view=list&sort=priority' as id`,
      sql`select '/enquiries?follow=overdue&priority=1&added=month' as id`,
    ]) {
      const u = await one(q);
      if (u && !urls.includes(u)) urls.push(u);
    }
  }
  // A cancelled coming-soon page: old links show the normal "Page not found", with no errors.
  const GONE = ["/soon/subsidy", "/soon/firm-accounts"];
  if (set?.coming_soon_set === "dealer") urls.push(...GONE);
  // PAGES_ONLY="^/sales/,^/interfirm/" (comma-separated patterns) checks only the pages that match.
  const onlyUrls = (process.env.PAGES_ONLY ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => new RegExp(x));
  if (onlyUrls.length) urls.splice(0, urls.length, ...urls.filter((u) => onlyUrls.some((re) => re.test(u))));

  // ---- the states ----
  const cookieFrom = (res: Response) =>
    res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .filter((c) => c.includes("session_token"))
      // PAGES_SECURE_COOKIES=1: checking a production server (next start), whose cookies have the __Secure- prefix.
      .map((c) => (process.env.PAGES_SECURE_COOKIES && !c.startsWith("__Secure-") ? `__Secure-${c}` : c))
      .join("; ");
  const signIn = async (name: string) => {
    const [u] = await db.select().from(appUsers).where(eq(appUsers.fullName, name));
    if (!u?.authUserId || !u.email) throw new Error(`Demo user ${name} is missing: run db:reset first.`);
    const password = randomBytes(24).toString("base64url");
    const ctx = await auth.$context;
    await ctx.internalAdapter.updatePassword(u.authUserId, await ctx.password.hash(password));
    const res = (await auth.api.signInEmail({ body: { email: u.email, password, rememberMe: false }, asResponse: true })) as Response;
    const c = cookieFrom(res);
    if (!c) throw new Error(`Could not sign in as ${name}.`);
    return { cookie: c, user: u };
  };
  const gate = process.env.DEMO_PASSWORD ? `${SESSION_COOKIE}=${createSessionToken(Date.now())}` : "";
  const deviceToken = newDeviceToken();
  const [device] = await db.insert(sharedDevices).values({ name: "Page check (temporary)", deptCodes: ["RPT"], tokenHash: hashToken(deviceToken) }).returning();
  const deviceCookie = `${DEVICE_COOKIE}=${deviceToken}`;
  const states: { name: string; cookie: string; perms?: string[] }[] = [{ name: "signed out", cookie: gate }];
  const dealer = (process.env.DEMO_COMPANY ?? "").toLowerCase() === "viraj";
  /** The permissions of a demo person's roles (to tell which Settings tabs they have). */
  const personPerms = (name: string) => {
    const person = [...VIRAJ_DEMO_USERS, ...DEMO_USERS].find((u) => u.name === name);
    const roles = dealer ? DEALER_ROLES : DEFAULT_ROLES;
    return person ? person.roles.flatMap((r) => (roles.find((x) => x.name === r)?.permissions as string[] | undefined) ?? []) : undefined;
  };
  for (const r of tryAsRoles()) states.push({ name: `${r.role} (${r.name})`, cookie: [gate, (await signIn(r.name)).cookie].filter(Boolean).join("; "), perms: personPerms(r.name) });
  const pinName = dealer ? "Santosh Gaikwad" : "Rohan Deshpande";
  const rohan = await signIn(pinName);
  const floor = `${FLOOR_COOKIE}=${signFloor({ u: rohan.user.id, d: device.id, exp: floorExpiry(Date.now()) + 50 * 60_000 }, secret)}`;
  states.push({ name: "shared device, nobody signed in", cookie: [gate, deviceCookie].filter(Boolean).join("; ") });
  states.push({ name: `shared device, PIN session (${pinName.split(" ")[0]})`, cookie: [gate, deviceCookie, floor].filter(Boolean).join("; ") });
  states.push({ name: "shared device, Admin signed in", cookie: [gate, deviceCookie, (await signIn(dealer ? "Anil Pawar" : "Demo Admin")).cookie].filter(Boolean).join("; ") });

  // PAGES_STATES="shared device" (comma-separated parts of state names) checks only those states.
  const only = (process.env.PAGES_STATES ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (only.length) states.splice(0, states.length, ...states.filter((st) => only.some((o) => st.name.toLowerCase().includes(o))));
  if (!states.length) throw new Error(`No state matches PAGES_STATES="${process.env.PAGES_STATES}".`);

  // ---- the dev server ----
  let server: ChildProcess | null = null;
  let base = process.env.BASE ?? "";
  let readLog: () => string;
  if (base && process.env.DEV_LOG) {
    const file = process.env.DEV_LOG;
    readLog = () => fs.readFileSync(file, "utf8");
  } else {
    base = `http://localhost:${PORT}`;
    let out = "";
    // Hundreds of page renders: give the dev server room.
    server = spawn("npx", ["next", "dev", "-p", String(PORT)], { env: { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=6144`.trim() }, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
    server.stdout?.on("data", (d) => (out += d));
    server.stderr?.on("data", (d) => (out += d));
    readLog = () => out;
    for (let i = 0; i < 120; i++) {
      if (/Another next dev server is already running|EADDRINUSE/.test(out)) throw new Error("Another dev server is running here. Stop it, or set BASE and DEV_LOG to use it.");
      try {
        if ((await fetch(`${base}/sign-in`, { redirect: "manual" })).status < 500) break;
      } catch {
        /* still starting */
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  // ---- open every page in every state ----
  let opened = 0;
  try {
    for (const st of states) {
      for (const u of urls) {
        const before = readLog().length;
        let status = 0;
        let body = "";
        try {
          const res = await fetch(base + u, { headers: { cookie: st.cookie }, redirect: "manual" });
          status = res.status;
          body = await res.text();
        } catch (e) {
          problems.push(`${st.name}: ${u} could not load (${e instanceof Error ? e.message : e})`);
          continue;
        }
        opened++;
        await new Promise((r) => setTimeout(r, 150)); // let the server finish writing its log
        const logged = readLog().slice(before).split("\n").filter((l) => ERROR_LINE.test(l));
        if (status >= 500) problems.push(`${st.name}: ${u} answered ${status}`);
        if (body.includes('id="__next_error__"')) problems.push(`${st.name}: ${u} showed a Next.js error page`);
        // A "no access" page in an area this person's own menu offers is a bug (e.g. a loader asking for a permission
        // the page doesn't need). Adding, editing, importing and Insights can legitimately be refused inside an area.
        // (The menu streams in after the first HTML, so its links are looked for anywhere in the page.)
        const area = `/${u.split("/")[1] ?? ""}`;
        // The friendly page is drawn in the browser when the refusal comes after streaming starts: look for Next's marker too.
        const refused = /You don(&#x27;|')t have access to/.test(body) || body.includes("NEXT_HTTP_ERROR_FALLBACK;403");
        // Purchases and suppliers are refused inside Stock for people who may not see suppliers (sales, receipt staff);
        // in Interfirm, billing staff can't receive and receipt staff can't open the invoice (it has rates).
        // In Expenses, paying salaries and giving advances is the owner's (payroll.manage); so is Pay now in Incentives.
        // Settings tabs each have their own permission: a tab the person's role doesn't have may refuse.
        const tab = area === "/settings" ? [...SETTINGS_TABS].sort((a, b) => b.href.length - a.href.length).find((t) => u === t.href || u.startsWith(`${t.href}/`)) : undefined;
        const tabNotTheirs = !!tab && !!st.perms && !tab.perms.some((p) => st.perms!.includes(p));
        if (refused && area !== "/" && !tabNotTheirs && body.includes(`href="${area}"`) && !/\/(new|edit|import)(\/|$)|\/insights|\/inventory\/(purchases|suppliers|correct|reorder)|\/warranty\/claims|\/expenses\/(salary|advance)|\/incentives\/pay|\/interfirm\/(receive|pay|[0-9a-f-]{36})/.test(u)) problems.push(`${st.name}: ${u} showed "no access" although their menu offers ${area}`);
        // Words that must not appear anywhere in a page (its HTML and the data streamed with it): the old
        // product name always (the app is "Viraj Agro Products"), plus PAGES_FORBID="acdri|auto ?cluster".
        // The dev server's debug info carries this project's folder path (which has the old name in it);
        // production pages don't, so the path is left out before checking.
        const visible = stripProjectPath(body);
        for (const re of [OLD_NAME, FORBID]) {
          const hit = re ? visible.match(re) : null;
          if (hit) problems.push(`${st.name}: ${u} contains "${hit[0]}" (…${visible.slice(Math.max(0, hit.index! - 60), hit.index! + 60).replace(/\s+/g, " ")}…)`);
        }
        // Points are never money: no ₹ on the points pages, and never a ₹ next to points, for these people.
        if (dealer && /^(Service man|Salesperson)/.test(st.name)) {
          const main = visible.match(/<main[\s\S]*?<\/main>/)?.[0] ?? "";
          const text = main.replace(/<[^>]+>/g, " ");
          if (u.startsWith("/incentives") && text.includes("₹")) problems.push(`${st.name}: ${u} shows a ₹ sign on a points page (…${text.slice(Math.max(0, text.indexOf("₹") - 80), text.indexOf("₹") + 40).replace(/\s+/g, " ")}…)`);
          const near = text.match(/₹\s*[\d,.]+\s*points?\b|\bpoints?\W{0,3}₹/i);
          if (near) problems.push(`${st.name}: ${u} shows a ₹ next to points ("${near[0]}")`);
        }
        // Signed out (or a shared device with nobody signed in) is sent to sign in first, which is right.
        // Nothing left in Coming soon: the menus must not show it.
        if (!COMING_SOON.length && /Coming soon \(\d+\)|>Coming soon</.test(body)) problems.push(`${st.name}: ${u} still shows Coming soon in the menu`);
        if (GONE.includes(u) && !/^(signed out|shared device, nobody)/.test(st.name) && !/couldn(&#x27;|')t find that page|NEXT_HTTP_ERROR_FALLBACK;404/.test(body)) problems.push(`${st.name}: ${u} should show "Page not found"`);
        // The simple Mark done form must really show for the people who mark visits done.
        if (dealer && ids["/service/[id]"] && u === `/service/${ids["/service/[id]"]}` && /^(Owner|Branch manager|Service man)/.test(st.name) && !body.includes("What happened?")) problems.push(`${st.name}: ${u} didn't show the Mark done form ("What happened?"): ${status} ${body.length} ${["couldn&#x27;t find", "NEXT_HTTP_ERROR_FALLBACK;404", "NEXT_HTTP_ERROR_FALLBACK;403", "have access", "NEXT_REDIRECT", "Visit", "Branch 3"].map((w) => `${w}:${body.includes(w)}`).join(" ")}`);
        // Enquiries: the cards are calm (no call links; Call is in each card's menu and the panel), and the
        // panel opens for its own salesperson but not for a salesperson of another firm.
        if (dealer && /^\/enquiries(\?(?!enquiry=)|$)/.test(u) && body.includes('data-testid="enquiry-card"') && /href="tel:/.test(body)) problems.push(`${st.name}: ${u} has a call link on the board (only the panel should)`);
        if (dealer && u.startsWith("/enquiries?enquiry=")) {
          // The panel is drawn in the browser; its data (with "doneFollowUps") is in the page only when it may open.
          const panel = /doneFollowUps/.test(body);
          if (/Rahul More/.test(st.name) && !panel) problems.push(`${st.name}: ${u} didn't open the enquiry panel`);
          if (/Priya Shinde/.test(st.name) && panel) problems.push(`${st.name}: ${u} opened another salesperson's enquiry`);
        }
        // The Accountant's login shows no sign that his costs are adjusted (the setting, its name or its %).
        if (/^Accountant /.test(st.name)) {
          // (On /settings/accountant itself the address he typed is in the page, nothing more.)
          const sign = visible.match(u === "/settings/accountant" ? /accountant[ _-]?(view|costs?|cost_pct)/i : /accountant[ _-]?(view|costs?|cost_pct)|settings\/accountant/i);
          if (sign) problems.push(`${st.name}: ${u} shows a sign of the Accountant view ("${sign[0]}")`);
        }
        const title = body.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
        if (OLD_NAME.test(title)) problems.push(`${st.name}: ${u} has the old name in its browser tab title ("${title}")`);
        if (logged.length) problems.push(`${st.name}: ${u} printed in the server console:\n      ${logged.slice(0, 3).map((l) => l.trim().slice(0, 220)).join("\n      ")}`);
      }
      console.log(`  ${st.name}: ${urls.length} pages opened`);
    }
  } finally {
    server?.kill();
    await db.update(sharedDevices).set({ revokedAt: new Date() }).where(eq(sharedDevices.id, device.id));
    await pool.end();
  }
  console.log(`\nOpened ${opened} pages in ${states.length} states.`);
  if (problems.length) {
    console.log(`\n${problems.length} problem(s):\n  ${problems.join("\n  ")}`);
    process.exitCode = 1;
  } else console.log("No Next.js errors and nothing printed in the server console.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
