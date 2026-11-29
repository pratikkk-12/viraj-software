/**
 * A key for one save (see db/request-key.ts). Made once per form and kept while retrying, so a
 * double click, a retry or a timeout can never post twice. A new one is made after a save succeeds.
 */
export function newRequestKey(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, "");
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 32);
}
