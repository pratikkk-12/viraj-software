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
import * as schema from "../db/schema";
import { livePushEnv, pushOutcome, scrubSecrets } from "../lib/live-reset";
import { missingFromDb, readDbShape, schemaShape } from "../lib/live-schema";
import { confirmLiveHost, inTerminal, liveReachable, readNeon } from "./live-env";

/** Read-only: what db/schema.ts has that the live database doesn't. */
async function missingOnLive(url: string) {
  const pool = createPool(url, 1);
  try {
    return missingFromDb(schemaShape(schema), await readDbShape(pool));
  } finally {
    await pool.end();
  }
}

const list = (m: string[]) => m.map((x) => `  - ${x}`).join("\n");

async function main() {
  process.exitCode = 1;
  const live = readNeon();
  if (!live) return;
  if (!inTerminal("npm run db:push:live")) return;
  // Before asking anything: can this Mac reach the live database at all? (Read-only.)
  if (!(await liveReachable(live.url, live.host))) return;
  const before = await missingOnLive(live.url);
  console.log(before.length ? `\nThe live database still needs:\n${list(before)}` : "\nThe live database already has every table and column (drizzle-kit will still check indexes and defaults).");
  if (!(await confirmLiveHost(live.host, "This adds the new tables to the LIVE demo database"))) return;

  // drizzle-kit gets the Terminal itself (it may ask questions), with --verbose so it shows every statement.
  console.log("\nRunning drizzle-kit push (full output below)...\n");
  const run = spawnSync("npx", ["drizzle-kit", "push", "--verbose", "--config", "drizzle.live.config.ts"], {
    stdio: "inherit",
    env: livePushEnv(process.env, live.neon),
  });
  const outcome = pushOutcome(run.status, run.signal, run.error?.message ?? null);
  console.log(`\n${outcome.message}`);

  // Whatever drizzle-kit said, check what the live database has now (read-only).
  const after = await missingOnLive(live.url);
  if (after.length) {
    console.log(`\nThe live database still doesn't have:\n${list(after)}`);
    console.log("\nThe push did not finish. Scroll up for drizzle-kit's message. Running npm run db:push:live again is safe.\n");
    return;
  }
  if (!outcome.ok) {
    console.log("Every table and column is there, but drizzle-kit didn't finish cleanly (scroll up for its message). Running it again is safe.\n");
    return;
  }
  console.log("The live database has every table and column the app needs.");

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
  console.log("\nDone. Next: npm run db:reset:live\n");
  process.exitCode = 0;
}

main().catch((e) => {
  console.error(scrubSecrets(e instanceof Error ? e.message : String(e)));
  console.error("\nThe live push stopped. If the tables were already added, running it again is safe.");
  process.exit(1);
});
