/**
 * npm run db:reset:live
 * Resets the LIVE demo database (the one in .env.neon) with the same steps as db:reset.
 *
 * - Reads .env.neon for this one command only. Never reads or changes .env.local.
 * - Prints only the database host name (never a password) and asks you to type it to confirm.
 *   A wrong or empty answer stops here and changes nothing.
 * - Then runs scripts/reset.ts (which also asks you to type RESET) with only the live settings.
 * - Sample PDFs upload only if .env.neon also holds the live BLOB_READ_WRITE_TOKEN.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parse } from "dotenv";
import { confirmsHost, hostOf, liveResetEnv } from "../lib/live-reset";

const FILE = ".env.neon";

async function main() {
  if (!existsSync(FILE)) {
    console.log(`\n${FILE} was not found in this folder. Nothing was changed.\n`);
    process.exitCode = 1;
    return;
  }
  const neon = parse(readFileSync(FILE));
  const host = hostOf(neon.DATABASE_URL_UNPOOLED || neon.DATABASE_URL);
  if (!host) {
    console.log(`\n${FILE} has no readable DATABASE_URL_UNPOOLED or DATABASE_URL. Nothing was changed.\n`);
    process.exitCode = 1;
    return;
  }

  console.log("\nThis resets the LIVE demo database:");
  console.log(`\n    ${host}\n`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Type that host name to confirm: ");
  rl.close();
  if (!confirmsHost(answer, host)) {
    console.log("That doesn't match. Stopped. Nothing was changed.");
    process.exitCode = 1;
    return;
  }

  if (!neon.BLOB_READ_WRITE_TOKEN) console.log(`(${FILE} has no BLOB_READ_WRITE_TOKEN, so sample PDFs will be recorded but not uploaded.)`);
  const run = spawnSync("npx", ["tsx", "scripts/reset.ts"], { stdio: "inherit", env: liveResetEnv(process.env, neon) });
  process.exitCode = run.status ?? 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  console.error("\nThe live reset did not start. Nothing was changed.");
  process.exit(1);
});
