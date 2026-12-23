/**
 * Objects whose costs are already at the Accountant's rate (lib/cost-view). Shared with the
 * redaction walkers so a copy they make keeps the mark (a loader used inside another is never
 * marked up twice).
 */
const marked = new WeakSet<object>();
export const isMarked = (o: object) => marked.has(o);
export const mark = <T extends object>(o: T): T => (marked.add(o), o);
/** A copy made by a walker keeps the original's mark. */
export const keepMark = <T extends object>(from: object, to: T): T => (marked.has(from) ? mark(to) : to);
