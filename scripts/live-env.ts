/**
 * Shared by npm run db:push:live and npm run db:reset:live: reads .env.neon itself (never through the
 * shell, never .env.local) and asks you to type the live host name. Prints only the host, never a password.
 */
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parse } from "dotenv";
import { confirmsHost, hostOf, liveUrl } from "../lib/live-reset";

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
