/**
 * npm run firms:migrate
 * Moves an existing single-firm ERPOne database to firms, without losing anything:
 * 1. Creates the firms table and the primary firm (from Settings > Organisation profile).
 * 2. Applies the new tables and columns (drizzle-kit push). Every existing stock record, batch,
 *    count and movement gets the primary firm.
 * 3. Copies each item's stock and average cost into the primary firm's stock.
 * Safe to run more than once. Run `npm run inv:verify` afterwards: it should report no differences.
 */
import { execSync } from "node:child_process";
import { config } from "dotenv";
import { sql } from "drizzle-orm";
import { DEFAULT_FIRM_ID } from "../db/schema";
import { scriptDb } from "./demo-data";

config({ path: ".env.local" });

async function main() {
  const { db, pool, where } = scriptDb();
  try {
    console.log(`Moving ${where} to firms...`);
    await db.execute(sql`
      create table if not exists firms (
        id uuid primary key default gen_random_uuid(),
        code text not null,
        short_name text not null,
        legal_name text not null,
        owner_name text,
        gstin text,
        state_code text not null default '27',
        address text not null default '',
        phone text,
        email text,
        sales_prefix text not null,
        purchase_prefix text not null,
        delivery_prefix text not null,
        expense_prefix text not null,
        logo_file_id uuid,
        is_active boolean not null default true,
        is_primary boolean not null default false,
        sort_order integer not null default 0,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      )`);
    await db.execute(sql`
      insert into firms (id, code, short_name, legal_name, gstin, state_code, address, phone, email, sales_prefix, purchase_prefix, delivery_prefix, expense_prefix, is_primary)
      select ${DEFAULT_FIRM_ID}::uuid, 'HO', 'Head office', s.org_name, nullif(s.org_gstin, ''), coalesce(nullif(left(s.org_gstin, 2), ''), s.home_state_code, '27'),
        s.org_address, s.org_phone, s.org_email, 'HO', s.inv_in_prefix, 'HO/DN', 'HO/EXP', true
      from settings s where s.id = 1
      on conflict (id) do nothing`);
    console.log("1. Primary firm ready.");

    execSync("npx drizzle-kit push --force", { stdio: "inherit", env: process.env });
    console.log("2. New tables and columns added.");

    const r = await db.execute(sql`
      insert into inv_stock (firm_id, item_id, qty_on_hand, qty_in_transit, avg_cost)
      select ${DEFAULT_FIRM_ID}::uuid, i.id, i.qty_on_hand, 0, i.avg_cost from inv_items i
      on conflict (firm_id, item_id) do nothing`);
    console.log(`3. Copied the stock of ${r.rowCount ?? 0} item(s) into the primary firm.`);
    // Suppliers now need their own permission: every role that could see stock keeps seeing suppliers.
    const g = await db.execute(sql`
      insert into role_permissions (role_id, permission)
      select role_id, 'suppliers.view' from role_permissions where permission = 'inventory.view'
      on conflict do nothing`);
    console.log(`4. ${g.rowCount ?? 0} role(s) that see stock keep seeing suppliers.`);
    console.log("Done. Run `npm run inv:verify` to check every quantity against its movements.");
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
