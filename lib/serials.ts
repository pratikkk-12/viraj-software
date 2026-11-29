/**
 * Serial numbers: how they are written, generated, pasted and scanned. Pure (browser and server).
 */

/** "rt-101 " -> "RT-101". Letters, numbers and / - _ . only, up to 40 characters. */
export function normalizeSerial(v: string): string {
  return v.trim().toUpperCase().replace(/\s+/g, "");
}

export function serialProblem(v: string): string | null {
  const s = normalizeSerial(v);
  if (!s) return "Please enter the serial number.";
  if (s.length > 40) return `${s.slice(0, 12)}… is too long for a serial number (up to 40 characters).`;
  if (!/^[A-Z0-9/_.-]+$/.test(s)) return `“${v.trim()}” doesn't look like a serial number. Use letters, numbers and / - _ . only.`;
  return null;
}

/**
 * The serial number in a scan: a QR label holds the unit's link (…/u/RT-101), a barcode scanner
 * types the serial itself. Returns the serial, upper case.
 */
export function serialFromScan(text: string): string {
  const t = text.trim();
  const m = t.match(/\/u\/([^/?#\s]+)/i);
  return normalizeSerial(m ? decodeURIComponent(m[1]) : t);
}

/** The link a unit's QR label holds (any phone camera opens it). */
export const unitPath = (serial: string) => `/u/${encodeURIComponent(normalizeSerial(serial))}`;

/**
 * "Generate serials": RT-101 to RT-110 -> RT-101, RT-102, ... RT-110 (keeps leading zeros:
 * VC-0098 to VC-0102). Both ends must share the same letters before the number.
 */
export function generateSerials(from: string, to: string, max = 500): { serials: string[] } | { error: string } {
  const a = normalizeSerial(from).match(/^(.*?)(\d+)$/);
  const b = normalizeSerial(to).match(/^(.*?)(\d+)$/);
  if (!a || !b) return { error: "Both serial numbers should end in a number, e.g. RT-101 to RT-110." };
  if (a[1] !== b[1]) return { error: `Both serial numbers should start the same way (${a[1] || "no letters"} and ${b[1] || "no letters"}).` };
  const start = Number(a[2]);
  const end = Number(b[2]);
  if (end < start) return { error: "The last serial number should come after the first." };
  if (end - start + 1 > max) return { error: `That's ${end - start + 1} serial numbers. Up to ${max} at a time.` };
  const width = a[2].length;
  return { serials: Array.from({ length: end - start + 1 }, (_, i) => `${a[1]}${String(start + i).padStart(width, "0")}`) };
}

/** A pasted list: one per line, or separated by commas, spaces or tabs. Empty entries dropped. */
export function parseSerialList(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map(normalizeSerial)
    .filter(Boolean);
}

/** Serial numbers that appear more than once in a list. */
export function duplicateSerials(list: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const s of list.map(normalizeSerial)) (seen.has(s) ? dup : seen).add(s);
  return [...dup];
}
