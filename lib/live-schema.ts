/**
 * Does a database have every table, column and choice (enum value) in db/schema.ts?
 * Used by npm run db:reset:live before it changes anything: a live database without the newest
 * tables must get npm run db:push:live first.
 */
import { is } from "drizzle-orm";
import { getTableConfig, isPgEnum, PgTable } from "drizzle-orm/pg-core";

export const NEEDS_PUSH_MESSAGE = "The live database needs the new tables first. Run npm run db:push:live.";

/** Tables to their column names, and choice lists to their values. Names outside "public" carry their schema. */
export interface DbShape {
  columns: Record<string, string[]>;
  enums: Record<string, string[]>;
}

const key = (schema: string | undefined, name: string) => (!schema || schema === "public" ? name : `${schema}.${name}`);

/** What the code expects, read from the schema module's tables and enums. */
export function schemaShape(mod: Record<string, unknown>): DbShape {
  const shape: DbShape = { columns: {}, enums: {} };
  for (const v of Object.values(mod)) {
    if (is(v, PgTable)) {
      const t = getTableConfig(v);
      shape.columns[key(t.schema, t.name)] = t.columns.map((c) => c.name);
    } else if (isPgEnum(v)) {
      shape.enums[key(v.schema, v.enumName)] = [...v.enumValues];
    }
  }
  return shape;
}

/** Plain lines for everything the code expects that the database lacks. Empty when nothing is missing. */
export function missingFromDb(expected: DbShape, actual: DbShape): string[] {
  const out: string[] = [];
  for (const [table, cols] of Object.entries(expected.columns)) {
    const have = actual.columns[table];
    if (!have) {
      out.push(`table ${table}`);
      continue;
    }
    for (const c of cols) if (!have.includes(c)) out.push(`column ${table}.${c}`);
  }
  for (const [name, values] of Object.entries(expected.enums)) {
    const have = actual.enums[name];
    if (!have) {
      out.push(`choice list ${name}`);
      continue;
    }
    for (const v of values) if (!have.includes(v)) out.push(`choice ${v} in ${name}`);
  }
  return out;
}

interface Queryable {
  query: (sql: string) => Promise<{ rows: Record<string, string>[] }>;
}

/** What a database has. Read-only. */
export async function readDbShape(db: Queryable): Promise<DbShape> {
  const shape: DbShape = { columns: {}, enums: {} };
  const cols = await db.query(
    `select table_schema as s, table_name as t, column_name as c from information_schema.columns
     where table_schema not in ('pg_catalog', 'information_schema')`,
  );
  for (const r of cols.rows) (shape.columns[key(r.s, r.t)] ??= []).push(r.c);
  const enums = await db.query(
    `select n.nspname as s, t.typname as t, e.enumlabel as v from pg_type t
     join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace`,
  );
  for (const r of enums.rows) (shape.enums[key(r.s, r.t)] ??= []).push(r.v);
  return shape;
}
