/**
 * npm run db:push:live
 * Adds the new tables and columns in db/schema.ts to the LIVE demo database (the one in .env.neon).
 *
 * - Reads .env.neon itself, for this one command only. Never reads or changes .env.local.
 * - Prints only the database host name (never a password) and asks you to type it to confirm.
 *   A wrong or empty answer stops here and changes nothing.
 * - Then runs drizzle-kit push with drizzle.live.config.ts, which reads only the live string this
 *   script hands it, so .env.local can't point it at another database.
 * - Then turns incentives saved in rupees into points (₹1 = 1 point; safe to run again).
 */
import { spawnSync } from "node:child_process";
import { createDb, createPool } from "../db/client";
import { backfillFollowUps } from "../db/enquiry-writer";
import { convertIncentivesToPoints } from "../db/incentive-writer";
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
  if (run.status !== 0) return;
  // Incentives saved in rupees become points (₹1 = 1 point). Safe to run again: only rows not changed yet.
  const pool = createPool(live.url, 1);
  try {
    const r = await convertIncentivesToPoints(createDb(pool));
    console.log(r.incentives || r.payouts || r.rules ? `Changed to points: ${r.incentives} incentives, ${r.rules} rules, ${r.payouts} payouts (₹1 = 1 point).` : "Points: nothing to change.");
    // Enquiries' old "next follow-up" dates become planned Calls. Safe to run again.
    const f = await backfillFollowUps(createDb(pool));
    console.log(f ? `Follow-ups: ${f} old follow-up date${f === 1 ? "" : "s"} moved into planned Calls.` : "Follow-ups: nothing to move.");
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  console.error("\nThe live push stopped. If the tables were already added, running it again is safe.");
  process.exit(1);
});
