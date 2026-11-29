/**
 * Never double-post. A form makes one key per save (and keeps it while retrying). The first save
 * inserts the key, does the work and stores its result, all in one transaction. A second save with
 * the same key (double click, retry after a timeout, a second tab) waits for the first to finish,
 * then gets the same result back and posts nothing.
 */
import { eq } from "drizzle-orm";
import type { Tx } from "./client";
import { UserFacingError } from "./quote-writer";
import { requestKeys } from "./schema";

const KEY_RE = /^[A-Za-z0-9_-]{8,80}$/;

export function checkRequestKey(key: string | null | undefined): string | null {
  if (key == null || key === "") return null;
  if (!KEY_RE.test(key)) throw new UserFacingError("This form is out of date. Please reload the page and try again.");
  return key;
}

/** Runs `fn` once per key, inside the caller's transaction. Repeats get the first result with `repeat: true`. */
export async function once<T extends object>(tx: Tx, key: string | null | undefined, kind: string, fn: () => Promise<T>): Promise<T & { repeat?: boolean }> {
  const k = checkRequestKey(key);
  if (!k) return fn();
  // A second save with this key waits here until the first commits (or rolls back).
  const mine = await tx.insert(requestKeys).values({ key: k, kind }).onConflictDoNothing().returning({ key: requestKeys.key });
  if (!mine.length) {
    const [row] = await tx.select().from(requestKeys).where(eq(requestKeys.key, k));
    if (!row || row.kind !== kind) throw new UserFacingError("This form is out of date. Please reload the page and try again.");
    if (row.result) return { ...(row.result as T), repeat: true };
    throw new UserFacingError("This is still being saved. Please wait a moment and check again.");
  }
  const result = await fn();
  await tx.update(requestKeys).set({ result: result as Record<string, unknown> }).where(eq(requestKeys.key, k));
  return result;
}
