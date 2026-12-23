/**
 * Shared by npm run db:push:live and npm run db:reset:live: reads .env.neon itself (never through the
 * shell, never .env.local) and asks you to type the live host name. Prints only the host, never a password.
 */
import { lookup, Resolver } from "node:dns/promises";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parse } from "dotenv";
import { createPool } from "../db/client";
import { list } from "@vercel/blob";
import { BLOB_TOKEN_STEPS, blobTokenProblem, confirmsHost, hostOf, liveUrl, lookupProblem, scrubSecrets } from "../lib/live-reset";

export const NEON_FILE = ".env.neon";

/** The settings in .env.neon and the live host, or null (with a plain message) when they can't be read. */
export function readNeon(): { neon: Record<string, string>; url: string; host: string } | null {
  if (!existsSync(NEON_FILE)) {
    console.log(`\n${NEON_FILE} was not found in this folder. Nothing was changed.\n`);
    return null;
  }
  const neon = parse(readFileSync(NEON_FILE));
  const url = liveUrl(neon);
  const host = hostOf(url);
  if (!url || !host) {
    console.log(`\n${NEON_FILE} has no readable DATABASE_URL_UNPOOLED or DATABASE_URL. Nothing was changed.\n`);
    return null;
  }
  return { neon, url, host };
}

/** Shows the host and asks for it. True only when it is typed exactly; otherwise says so and returns false. */
export async function confirmLiveHost(host: string, what: string): Promise<boolean> {
  console.log(`\n${what}:`);
  console.log(`\n    ${host}\n`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Type that host name to confirm: ");
  rl.close();
  if (confirmsHost(answer, host)) return true;
  console.log("That doesn't match. Stopped. Nothing was changed.");
  return false;
}

/** These commands ask questions (the host, and drizzle-kit's own), so they need a real Terminal window. */
export function inTerminal(command: string): boolean {
  if (process.stdin.isTTY && process.stdout.isTTY) return true;
  console.log(`\n${command} has to be run in the Terminal app, typed by you (it asks questions).`);
  console.log("It wasn't: its input or output is redirected or piped. Nothing was changed.\n");
  return false;
}

/**
 * Read-only: can this Mac look up and connect to the live database? Prints a plain reason and the fix
 * when it can't (never the connection string or password).
 */
export async function liveReachable(url: string, host: string): Promise<boolean> {
  try {
    await lookup(host);
  } catch {
    const pub = new Resolver({ timeout: 5000, tries: 2 });
    pub.setServers(["1.1.1.1", "8.8.8.8"]);
    const publicFinds = await pub.resolve4(host).then((a) => a.length > 0, () => false);
    console.log(`\n${lookupProblem(host, publicFinds)}\n`);
    return false;
  }
  const pool = createPool(url, 1);
  try {
    await pool.query("select 1");
    return true;
  } catch (e) {
    console.log(`\nCould not connect to the live database (${host}):`);
    console.log(`  ${scrubSecrets(e instanceof Error ? e.message : String(e))}`);
    console.log("Check the internet connection and the strings in .env.neon. Nothing was changed.\n");
    return false;
  } finally {
    await pool.end().catch(() => {});
  }
}

/**
 * Read-only: is the live file storage token in .env.neon there and working? Asks one tiny list call
 * (it changes nothing). Prints a plain reason and the steps when not; never prints the token.
 */
export async function liveFileStorageReady(neon: Record<string, string>): Promise<boolean> {
  const problem = blobTokenProblem(neon.BLOB_READ_WRITE_TOKEN);
  if (problem) {
    console.log(`\n${problem}\n\n${BLOB_TOKEN_STEPS}\n\nNothing was changed.\n`);
    return false;
  }
  try {
    await list({ limit: 1, prefix: "live/", token: neon.BLOB_READ_WRITE_TOKEN.trim() });
    return true;
  } catch (e) {
    console.log("\nThe file storage token in .env.neon didn't work (Vercel refused it):");
    console.log(`  ${scrubSecrets(e instanceof Error ? e.message : String(e))}`);
    console.log(`\nIt may be an old token or another store's. Copy it again.\n\n${BLOB_TOKEN_STEPS}\n\nNothing was changed.\n`);
    return false;
  }
}
