/**
 * Helpers for npm run db:reset:live (scripts/reset-live.ts). Kept free of side effects so they can be
 * unit tested: nothing here reads files, prints or touches a database.
 */

/** The host name of a database connection string, or null when it can't be read. Never the password. */
export function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return host || null;
  } catch {
    return null;
  }
}

/** True only when the typed answer is exactly the host name (spaces around it and letter case ignored). */
export function confirmsHost(answer: string | null | undefined, host: string | null | undefined): boolean {
  const a = (answer ?? "").trim().toLowerCase();
  const h = (host ?? "").trim().toLowerCase();
  return a.length > 0 && h.length > 0 && a === h;
}

/** The live database string from .env.neon: the direct (unpooled) one first, as every script uses. */
export function liveUrl(neon: Record<string, string | undefined>): string | undefined {
  return neon.DATABASE_URL_UNPOOLED || neon.DATABASE_URL || undefined;
}

/** The one setting drizzle.live.config.ts reads. No env file ever sets it, so .env.local can't change it. */
export const LIVE_PUSH_VAR = "LIVE_PUSH_DATABASE_URL";

/** Settings for drizzle-kit in npm run db:push:live: the live reset's settings plus the live string under LIVE_PUSH_VAR. */
export function livePushEnv(base: Record<string, string | undefined>, neon: Record<string, string>): NodeJS.ProcessEnv {
  const env = liveResetEnv(base, neon);
  delete env[LIVE_PUSH_VAR];
  const url = liveUrl(neon);
  if (url) env[LIVE_PUSH_VAR] = url;
  return env;
}

/**
 * The settings the reset runs with: the caller's own (PATH and the like) with every database string
 * removed, then the values from .env.neon. The live site is a demo, so DEMO_MODE and DEMO_COMPANY
 * default to the live demo's values unless .env.neon sets them.
 */
export function liveResetEnv(base: Record<string, string | undefined>, neon: Record<string, string>): NodeJS.ProcessEnv {
  const env = { ...base } as NodeJS.ProcessEnv;
  delete env.DATABASE_URL;
  delete env.DATABASE_URL_UNPOOLED;
  Object.assign(env, neon);
  env.DEMO_MODE = neon.DEMO_MODE ?? "true";
  env.DEMO_COMPANY = neon.DEMO_COMPANY ?? "viraj";
  return env;
}

/** Removes connection strings and passwords from an error message before it is printed. */
export function scrubSecrets(msg: string): string {
  return msg
    .replace(/postgres(ql)?:\/\/[^\s'"]+/gi, "<database string>")
    .replace(/(password(=|:\s*)|npg_)[^\s'"&]+/gi, "$1<hidden>")
    .replace(/vercel_blob_rw_[^\s'"&]+/gi, "<file storage token>");
}

/**
 * Why the live database couldn't be looked up, in plain words, with what to do. `publicFinds`: the same
 * name was found through Cloudflare or Google DNS (so the Mac's own DNS, usually the Wi-Fi router, is the problem).
 */
export function lookupProblem(host: string, publicFinds: boolean): string {
  if (!publicFinds)
    return [
      `This Mac can't find the live database (${host}), and neither can Cloudflare or Google DNS.`,
      "Check the internet connection, and that .env.neon still has the database's current connection strings",
      "(Neon > your project > Connect). Nothing was changed.",
    ].join("\n");
  return [
    `This Mac can't look up the live database's address (${host}).`,
    "Cloudflare and Google DNS find it, so your Wi-Fi router's DNS is refusing it. Nothing was changed.",
    "",
    "Fix (once, takes a minute):",
    "  1. Apple menu > System Settings > Wi-Fi.",
    "  2. Click Details… next to the network you're on, then DNS.",
    "  3. Under DNS Servers click +, add 1.1.1.1, then + again and add 8.8.8.8. Click OK.",
    "  4. Run this command again.",
    "(Or connect to a phone hotspot and run it again.)",
  ].join("\n");
}

/** What a finished drizzle-kit run means, in plain words. */
export function pushOutcome(status: number | null, signal: string | null, spawnError?: string | null): { ok: boolean; message: string } {
  if (spawnError) return { ok: false, message: `drizzle-kit could not start (${spawnError}). Nothing was changed.` };
  if (signal) return { ok: false, message: `drizzle-kit was stopped (${signal}) before it finished.` };
  if (status === 0) return { ok: true, message: "drizzle-kit finished (exit code 0)." };
  return { ok: false, message: `drizzle-kit stopped early with exit code ${status ?? "unknown"}, without saying why.` };
}

/** What a file storage token from Vercel looks like (vercel_blob_rw_<store>_<secret>). Never printed. */
export const BLOB_TOKEN_FORMAT = /^vercel_blob_rw_[A-Za-z0-9]+_[A-Za-z0-9]+$/;

/** Is the BLOB_READ_WRITE_TOKEN line in .env.neon usable? A plain reason when it isn't, null when it looks right. */
export function blobTokenProblem(token: string | undefined): string | null {
  const t = (token ?? "").trim();
  if (!t) return ".env.neon has no BLOB_READ_WRITE_TOKEN line, so the sample documents (subsidy papers, bills, POs) can't be uploaded to the live file storage.";
  if (/^["']|["']$/.test(t) || /\s/.test(t)) return "The BLOB_READ_WRITE_TOKEN line in .env.neon has quotes or spaces in it. Put the token right after the = sign, with nothing around it.";
  if (!BLOB_TOKEN_FORMAT.test(t)) return "The BLOB_READ_WRITE_TOKEN in .env.neon doesn't look like a Vercel file storage token (it starts with vercel_blob_rw_). Copy it again.";
  return null;
}

/** Where to copy the token from in Vercel and where to put it (no token is ever shown). */
export const BLOB_TOKEN_STEPS = [
  "To add it (once):",
  "  1. Open vercel.com, then your project viraj-software, then the Storage tab.",
  "  2. Click the Blob store (erpone-viraj). Under Quickstart, choose the .env.local tab and click Show secret.",
  "  3. Copy only the BLOB_READ_WRITE_TOKEN=... line.",
  "  4. In VS Code, open erpone-viraj/.env.neon, paste that line on a new line at the end, and save.",
  "     (.env.neon is never committed. Don't paste the token in a chat.)",
  "  5. Run npm run db:reset:live again.",
].join("\n");
