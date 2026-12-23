/**
 * npm run db:reset:live
 * Resets the LIVE demo database (the one in .env.neon) with the same steps as db:reset.
 *
 * - Reads .env.neon for this one command only. Never reads or changes .env.local.
 * - First checks that the live database has every table, column and choice in db/schema.ts
 *   (read-only). If anything is missing it stops: run npm run db:push:live first.
 * - Prints only the database host name (never a password) and asks you to type it to confirm.
 *   A wrong or empty answer stops here and changes nothing.
 * - Then runs scripts/reset.ts (which also asks you to type RESET) with only the live settings.
 * - Sample PDFs upload only if .env.neon also holds the live BLOB_READ_WRITE_TOKEN.
 */
import { spawnSync } from "node:child_process";
import { createPool } from "../db/client";
import * as schema from "../db/schema";
import { liveResetEnv } from "../lib/live-reset";
import { missingFromDb, NEEDS_PUSH_MESSAGE, readDbShape, schemaShape } from "../lib/live-schema";
import { confirmLiveHost, inTerminal, liveReachable, NEON_FILE, readNeon } from "./live-env";

async function main() {
  const live = readNeon();
  if (!live) {
    process.exitCode = 1;
    return;
  }
  if (!inTerminal("npm run db:reset:live") || !(await liveReachable(live.url, live.host))) {
    process.exitCode = 1;
    return;
  }

  const pool = createPool(live.url, 1);
  let missing: string[];
  try {
    missing = missingFromDb(schemaShape(schema), await readDbShape(pool));
  } finally {
    await pool.end();
  }
  if (missing.length) {
    console.log(`\n${NEEDS_PUSH_MESSAGE}`);
    console.log(`\nMissing (${missing.length}): ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? ", …" : ""}`);
    console.log("Nothing was changed.\n");
    process.exitCode = 1;
    return;
  }

  if (!(await confirmLiveHost(live.host, "This resets the LIVE demo database"))) {
    process.exitCode = 1;
    return;
  }

  if (!live.neon.BLOB_READ_WRITE_TOKEN) console.log(`(${NEON_FILE} has no BLOB_READ_WRITE_TOKEN, so sample PDFs will be recorded but not uploaded.)`);
  const run = spawnSync("npx", ["tsx", "scripts/reset.ts"], { stdio: "inherit", env: liveResetEnv(process.env, live.neon) });
  process.exitCode = run.status ?? 1;
  if (run.status !== 0) console.log(`\nThe reset stopped (${run.signal ?? `exit code ${run.status ?? "unknown"}`}). Scroll up for the reason.\n`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  console.error("\nThe live reset did not start. Nothing was changed.");
  process.exit(1);
});
