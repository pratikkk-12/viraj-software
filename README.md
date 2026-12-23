# Viraj Agro Products (demo)

Sales, stock and warranty software for a dealer of agricultural machinery (rotavators, cultivators and spare parts) with **4 firms**, each its own legal firm with its own GSTIN.

**Working now**
- **Firms:** a firm picker and a group view for owners. Each firm has its own stock, number series and documents.
- **Serial numbers and QR labels:** one serial number per unit, labels on an A4 sheet or 50 × 25 mm thermal, and a unit page with its full history.
- **Scanning:** phone camera or USB / Bluetooth scanner.
- **Supplier purchase:** a serial number for every unit.
- **Interfirm sale:**
  - Finalising creates the matching purchase in the buyer firm.
  - Dispatch moves stock to In transit; receiving is done by scanning.
- **Customer sale:** GST invoice PDF with serial numbers and warranty terms, delivery and payments.
- **Warranty lookup:** by name, mobile, bill number or serial number.
- **Expenses:** with approval.
- **Enquiries:** a 5-stage board (New enquiry, Contacted, Negotiation, Won, Lost) with follow-ups, Lost reasons and "Make the sale". Salespeople see their own enquiries, branch managers their firm, the owner all firms.
- **Meta ad leads:** three ways in: the Meta webhook, a connector tool (Pabbly, Make, Zapier) with a key, or the file downloaded from Meta. Setup: [docs/META-LEADS-SETUP.md](docs/META-LEADS-SETUP.md).
- **Firm dashboard.**
- **Settings > Modules.**
- **Every save is protected:** a double click, retry or timeout never posts twice.

**Shown as Coming soon (8):**
- Subsidy & MahaDBT
- Receipts, refunds & bank matching
- Firm accounts & ledgers
- Corrections, returns & credit notes
- CA registers
- Warranty claims
- Tally sync
- Purchase orders

The demo walkthrough is in **`DEMO-SCRIPT-VIRAJ.md`**.

Built with Next.js 16, TypeScript, Tailwind CSS, shadcn/ui, Drizzle ORM on Postgres (Neon), @react-pdf/renderer, ExcelJS, Recharts, qrcode, ZXing (`@zxing/browser`, MIT) and Vercel Blob.

## Setup on a Mac (zsh)

You need Node.js 22 and a local Postgres.

```zsh
npm install
cp .env.example .env.local        # then fill in the values (see below)
createdb erpone_viraj
npm run db:push                   # create the tables
npm run db:reset                  # load the Viraj demo (type RESET)
npm run dev                       # http://localhost:3000
```

### Settings (`.env.local`, never committed)

| Name | What it is |
|---|---|
| `DATABASE_URL` | The database the app uses. On Neon: the **pooled** string. |
| `DATABASE_URL_UNPOOLED` | Neon's **direct** string. Used by `db:push` and `db:reset`. |
| `AUTH_SECRET` | Long random text for sign-in cookies: `openssl rand -base64 48`. |
| `DEMO_MODE` | `true`: the demo people under "Try it as…", and `db:reset`. |
| `DEMO_COMPANY` | `viraj`: the Viraj demo data and people. |
| `CRON_SECRET` | Vercel only: lets the nightly clean-up run. |
| `BLOB_READ_WRITE_TOKEN` | The Vercel Blob store, for bills and photos of bills. |
| `DEMO_PASSWORD` | Optional: a shared password in front of the whole site. |
| `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`, `META_GRAPH_VERSION` | Optional: Meta ad leads straight from Meta ([docs/META-LEADS-SETUP.md](docs/META-LEADS-SETUP.md)). Without them, the file import and connector keys still work. |

## Commands

```zsh
npm test            # all tests (database tests use a local "acdri_test" database, or TEST_DATABASE_URL)
npm run lint
npm run typecheck
npm run build
npm run test:pages  # opens every page as every demo person; fails on any error
npm run inv:verify  # recalculates all stock from its movements and reports any difference
npm run db:reset    # wipes and reloads the demo (demo databases only)
npm run db:push:live   # adds new tables to the live demo in .env.neon (type its host name to confirm); run before db:reset:live
npm run db:reset:live  # same reset on the live demo in .env.neon (type its host name to confirm)
```

## Demo data (`DEMO_COMPANY=viraj`)

**Firms:** Main Branch (MB), Branch 2 (B2), Branch 3 (B3) and Branch 4 (B4). Their GSTINs and addresses are samples.

**Products:**
- With serial numbers: Rotavator 5 / 6 / 7 ft and Cultivator 9 tyne.
- By quantity: blades, gearbox oil and bolt kit.
- GST rates and HSN codes are samples: confirm with the CA.

**Their worked example, exactly:**
1. MB buys RT-101 and RT-102 at ₹60,000.
2. MB sells both to B2 at ₹65,000, finalised and dispatched on 5 Jan 2026.
3. B2 received RT-101; RT-102 stays In transit.
4. RT-101 was delivered to Customer A on 10 Jan 2026 at ₹78,000 before tax (DEL-042).

**Plus:**
- About 6 months of sales in all firms, retail and interfirm.
- Around 40 units.
- 10 farmers.
- Expenses, some still waiting for approval.

**Fixed seed:** every reset tells the same story, with dates relative to today.

## Deployment

Its own **Neon project**, **Vercel project** (`viraj-software`, from this repository) and **Blob store**. Live demo: https://viraj-software.vercel.app Set these on Vercel:
- `DEMO_MODE=true`
- `DEMO_COMPANY=viraj`
- `AUTH_SECRET`
- `CRON_SECRET`
- the two database strings
- `BLOB_READ_WRITE_TOKEN`
- when Meta is set up: the five `META_…` values

Then run `npm run db:push` and `npm run db:reset` against the Neon database.

## Brand

The app name lives in `lib/brand.ts` (Viraj Agro Products / Viraj Agro). The "VA" icon is a placeholder until Viraj's real logo arrives: replace the SVGs in `public/brand/`, then run `node scripts/brand-icons.mjs`. Internal names (database `erpone_viraj`, cookie and package names) are left as they are on purpose: renaming them would sign everyone out or break the live database.

## History

This project started from the ERPOne codebase.

## Assumptions to confirm with Viraj's owner or CA

1. **Firm details:** firm names, legal names, GSTINs, addresses and number prefixes. They are placeholders, e.g. `B2/2026-27/0081`, `B2/PUR/…`, `B2/DN/…`, `B2/EXP/…`.
2. **Tax:** GST rates and HSN codes per product are samples.
3. **Warranty:**
   - It starts on the delivery date.
   - A part with N months is covered until the same date N months later.
   - "Partly covered" shows when parts differ.
4. **Interfirm:**
   - The buyer's purchase rate is the seller's interfirm rate (before GST).
   - Stock in transit stays with the seller until it is received.
   - Interfirm balances are gross totals of finalised interfirm invoices; settlement comes with Firm accounts.
5. **Stock count:** a count by scanning reports missing and unexpected units but doesn't adjust them. Fixing them comes with Corrections, returns & credit notes.
6. **Customers:** they are shared by all firms, and their purchases show only for firms the person can use.
