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
