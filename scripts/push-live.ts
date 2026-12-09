/**
 * npm run db:push:live
 * Adds the new tables and columns in db/schema.ts to the LIVE demo database (the one in .env.neon).
 *
 * - Reads .env.neon itself, for this one command only. Never reads or changes .env.local.
 * - Prints only the database host name (never a password) and asks you to type it to confirm.
 *   A wrong or empty answer stops here and changes nothing.
 * - Then runs drizzle-kit push with drizzle.live.config.ts, which reads only the live string this
 *   script hands it, so .env.local can't point it at another database.
 */
import { spawnSync } from "node:child_process";
import { livePushEnv } from "../lib/live-reset";
import { confirmLiveHost, readNeon } from "./live-env";

async function main() {
  const live = readNeon();
  if (!live) {
    process.exitCode = 1;
    return;
  }
  if (!(await confirmLiveHost(live.host, "This adds the new tables to the LIVE demo database"))) {
    process.exitCode = 1;
    return;
  }
  const run = spawnSync("npx", ["drizzle-kit", "push", "--config", "drizzle.live.config.ts"], {
    stdio: "inherit",
    env: livePushEnv(process.env, live.neon),
  });
  process.exitCode = run.status ?? 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  console.error("\nThe live push did not start. Nothing was changed.");
  process.exit(1);
});
