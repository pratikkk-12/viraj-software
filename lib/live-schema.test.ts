import { pgEnum, pgTable, text } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { missingFromDb, NEEDS_PUSH_MESSAGE, schemaShape, type DbShape } from "./live-schema";

describe("db:reset:live table check", () => {
  const kind = pgEnum("kind", ["A", "B"]);
  const things = pgTable("things", { id: text("id"), name: text("name"), kind: kind("kind") });
  const shape = schemaShape({ kind, things, helper: () => 1, label: "not a table" });

  it("reads tables, columns and choices from a schema module", () => {
    expect(shape).toEqual({ columns: { things: ["id", "name", "kind"] }, enums: { kind: ["A", "B"] } });
  });

  it("finds nothing missing when the database matches (extra tables are fine)", () => {
    const db: DbShape = { columns: { things: ["id", "name", "kind", "old"], other: ["x"] }, enums: { kind: ["A", "B", "C"] } };
    expect(missingFromDb(shape, db)).toEqual([]);
  });

  it("lists missing tables, columns and choices", () => {
    expect(missingFromDb(shape, { columns: {}, enums: {} })).toEqual(["table things", "choice list kind"]);
    expect(missingFromDb(shape, { columns: { things: ["id"] }, enums: { kind: ["A"] } })).toEqual([
      "column things.name",
      "column things.kind",
      "choice B in kind",
    ]);
  });

  it("covers the real schema, including the newest tables", () => {
    const real = schemaShape(schema);
    expect(real.columns.cranes).toContain("vehicle_no");
    expect(real.columns.crane_jobs).toContain("amount_paise");
    expect(real.columns.receipts).toContain("crane_job_id");
    expect(Object.values(real.enums).some((v) => v.includes("CRANE"))).toBe(true);
    const lacking = structuredClone(real);
    delete lacking.columns.cranes;
    expect(missingFromDb(real, lacking)).toEqual(["table cranes"]);
  });

  it("says plainly what to do", () => {
    expect(NEEDS_PUSH_MESSAGE).toBe("The live database needs the new tables first. Run npm run db:push:live.");
  });
});
