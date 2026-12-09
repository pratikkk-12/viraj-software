/** The db:reset:live table check against a real database: the test database, built from db/schema.ts. */
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { missingFromDb, readDbShape, schemaShape } from "@/lib/live-schema";
import { testDb } from "./helpers";

const skip = !!process.env.SKIP_DB_TESTS;

describe.skipIf(skip)("db:reset:live table check (database)", () => {
  const { pool } = testDb();
  afterAll(() => pool.end());

  it("finds nothing missing in a database built from the schema", async () => {
    expect(missingFromDb(schemaShape(schema), await readDbShape(pool))).toEqual([]);
  });

  it("notices a dropped column and a missing choice", async () => {
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("alter table cranes drop column vehicle_no");
      const shape = await readDbShape(client);
      shape.enums = Object.fromEntries(Object.entries(shape.enums).map(([k, v]) => [k, v.filter((x) => x !== "CRANE")]));
      const missing = missingFromDb(schemaShape(schema), shape);
      expect(missing).toContain("column cranes.vehicle_no");
      expect(missing.some((m) => m.startsWith("choice CRANE in "))).toBe(true);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});
