# Viraj Agro Products: next build
Split payments, bank accounts, terms, e-way bill, salary and advances, incentives, service visits, crane income

Read AGENTS.md first. Before writing any Next.js code, read the matching pages in node_modules/next/dist/docs/ (Next.js 16 differs from older versions). Work phase by phase. Commit and push after each phase.

## 1. What the owner asked for, and what we build

| #  | Owner's list                       | What we build |
|----|------------------------------------|---------------|
| 1  | Cash + UPI + RTGS + NEFT           | One bill can be paid in parts, by different payment modes |
| 2  | Choose a bank option               | For UPI, RTGS and NEFT, the operator picks which of the firm's bank accounts got the money |
| 3  | E-way bill (GST bill)              | E-way bill details on invoices, a file to upload on the government e-way bill site, and the e-way bill number saved back on the bill |
| 4  | Terms & conditions (customisable)  | Terms per firm, picked and adjusted on each tax invoice (and quotation when that module is on), printed on the PDF |
| 5  | Employee advance & salary          | Owner records salary paid and advances given, per employee, in Expenses |
| 6  | Privileges (incentives)            | Incentives for employees: automatic per product sold, or added by the owner by hand |
| 7  | Accountant hide info (interfirm)   | NOT in this round. Don't touch. |
| 8  | Warranty claims & service          | Service visits: log a visit against a unit, assign a service man, mark it done |
| 9  | Service man incentive              | Each completed service visit earns the service man ₹250 (owner can change the amount) |
| 10 | Crane income (tracker)             | A Crane tab to record income from the owners' crane, counted as income |

## 2. House rules (keep all of them, in every phase)
- Plain language on screen. No technical words. Use the plain words in section 3.
- Money is integer paise (bigint). Quantity × rate and hours × rate use decimal.js. Never floats.
- Every permission is checked on the server: allow() in actions, need() in page loaders, routeAllow() in routes. Hiding a button is never the protection.
- Restricted data is removed on the server. Purchase rates, stock values, supplier names and supplier invoices never reach Salesperson, Branch manager, Stock receipt or the new Service man role. Salary, advance and incentive amounts never reach anyone without payroll.view (except a person's own incentives, see Phase 5). This applies to pages, search, unit history, linked records, direct URLs, Excel and PDFs.
- Never double-post. Every new save (Receive payment, Save salary, Save advance, Pay incentive, Mark visit done, Save crane job, Enter e-way bill number) sends a request key and uses once() from db/request-key.ts. Row changes that depend on balances lock rows (SELECT … FOR UPDATE) in one transaction.
- Posted records are never edited. Corrections are a future module.
- Mobile-first: works on phones at 360 px wide, no sideways scrolling, big tap targets.
- New permissions go in lib/auth/permissions.ts, DEALER_ROLES, and tests/permission-matrix.db.test.ts (every new action and route with its permission).
- Never print secrets. Env files stay gitignored.

## 3. Plain words

| Say this on screen                                   | Not this |
|------------------------------------------------------|----------|
| Payment mode                                         | Payment method, tender |
| Bank account (shown as "SBI Current ••4417")         | Bank master, ledger |
| Received, Balance due, Fully paid                    | Settled, outstanding, receivable |
| Receipt                                              | Voucher |
| Terms                                                | T&C template |
| E-way bill, E-way bill number, E-way bill file       | EWB, JSON, Part A, Part B |
| Vehicle number, Distance (km)                        | Conveyance details |
| Employee                                             | Staff master, HR record |
| Salary paid, Advance given, Taken back, Advance balance | Payroll run, loan, recovery |
| Incentive                                            | Commission, privilege |
| Service visit, Service man                           | Ticket, job card, technician |
| Crane job, Crane income                              | Revenue, other income ledger |

## 4. Reuse / Build / Coming soon

**Reuse**
- Payment step in Save and deliver (db/sale-writer.ts), request keys (db/request-key.ts), firm number series (db/firm-writer.ts), Settings > Firms, module switches (lib/modules.ts)
- Expenses (categories, bill photo, approval, Excel), Scan box (components/scan/scan-box.tsx), lib/warranty.ts, unit page /u/<serial>
- Invoice PDF (lib/pdf/invoice-pdf.tsx), dashboard cards and charts, Dealer Home tiles, permission matrix test, npm run test:pages, demo seed (scripts/demo-viraj.ts)

**Build**: Phases 0 to 6 below.

**Coming soon** (update DEALER_COMING_SOON in lib/coming-soon.ts)
- Rename "Receipts, refunds & bank matching" to "Refunds, customer advances, interfirm settlement & bank matching"
- Rename "Warranty claims & service" to "Warranty claims to the maker, parts used & paid service bills"
- Add "E-way bill made straight from the app (needs a GST Suvidha Provider account)"
- Add "E-invoice (IRN), if any firm's yearly turnover is above ₹5 crore"
- Add "Salary slips"
- Add "GST bill for crane hire (if the CA says it's needed)"
- Keep the rest as they are.

## 5. Phase 0: safe live reset command (small, do first)
This build changes demo data, so the live demo will need a reset at the end.
1. Add `npm run db:reset:live`. It loads .env.neon for that one command only and never touches .env.local. It prints only the database host name (no passwords), asks me to type that host name to confirm, then runs the same reset as db:reset.
2. Wrong or empty confirmation means it stops and changes nothing.
3. Add a unit test for the confirmation helper. Add one line to the README.
4. Checks, commit "Add safe live reset command", push.

## 6. Phase 1: bank accounts and split payments (#1, #2)

**Firm bank accounts**
- New table for each firm's bank accounts: nickname, bank name, account number, IFSC, branch, UPI ID (optional), "Print on invoice" (at most one per firm), active.
- Settings > Firms > Bank accounts. Only bank_accounts.manage can add, edit or switch off an account. An account that has payments can be switched off, never deleted.
- Everyone else sees only the nickname and last 4 digits: "SBI Current ••4417". The full number shows only in Settings (for bank_accounts.manage) and in the bank details block on the invoice PDF.

**Payment modes**
- One list in lib/payment-modes.ts: Cash, UPI, RTGS, NEFT. Adding Cheque later must be a one-line change.

**Receipts**
- A receipt has its own number in the firm's series (B2/RCT/2026-27/0001), the bill, date, received by, and one or more lines.
- Each line: payment mode, amount (paise), bank account (required for UPI, RTGS and NEFT, not allowed for Cash), reference number (required for RTGS and NEFT, optional for UPI).

**Screens**
- Save and deliver: the payment section gets rows with "Add another mode". Each row has big mode buttons, amount, bank account (hidden for Cash) and reference. A live line shows "Received ₹60,000 · Balance due ₹18,000". "Pay the rest" fills the remaining amount into the current row. The total can't go over the bill total. Saving with no payment is allowed (full amount due).
- Bill page: list of receipts, "Balance due" or a "Fully paid" chip, and a "Receive payment" button (same rows) whenever something is due.
- Sales > Payments received: filters for date range, firm (follows the firm picker), mode and bank account; totals per mode; Excel download.
- Receipt PDF (route /api/receipts/[id]/pdf): firm legal name and GSTIN, receipt number and date, customer, bill number, each line with mode, bank nickname and reference, total in words, balance due after this receipt, signature. Reprints keep the number and log "Reprinted by …".
- Invoice PDF: add a bank details block (bank, account number, IFSC, UPI ID) for the firm's "Print on invoice" account, under the totals. Payments are not printed on the invoice.
- Dashboard: "Received" card split into Cash, UPI and Bank (RTGS + NEFT), and a "Balance due from customers" card. Both follow the firm picker and date range.

**Writer**
- New db/payment-writer.ts. Lock the bill row (FOR UPDATE), add up its existing receipts inside the same transaction, and refuse if the new total would go over the bill total, with a plain message: "Only ₹18,000 is due on this bill". Use a request key with once(). Save and deliver calls this writer inside its own transaction.
- Existing payments: move each one into a receipt with one line. The old "bank" mode becomes "Bank transfer (old entry)" with no bank account. It is not offered for new entries.

**Permissions**
- payments.receive: Owner, Accounts, Branch manager, Salesperson. People can receive payments only on bills they can already see.
- bank_accounts.manage: Owner, Accounts.

**Tests**
- Three lines (Cash + UPI + NEFT) add up exactly in paise
- Can't go over the bill total. Two people receiving the last balance at the same moment: one succeeds, the other gets the plain message
- Double click with the same request key makes one receipt
- Cash with a bank account is refused; RTGS or NEFT without a reference is refused
- Full account numbers never appear in a Salesperson's pages, search or Excel (only in the invoice PDF bank block)
- Old payments are moved correctly

Checks, commit "Split payments and firm bank accounts", push.

## 7. Phase 2: terms (#4)
- New terms table: firm, document type (Tax invoice, Interfirm invoice, Quotation), name, numbered lines (plain text), default for that firm and document type, active. At most 20 lines of 300 characters each.
- Settings > Terms: list per firm, add, edit, set default, and a preview that looks the way the PDF prints it.
- On a new tax invoice, interfirm invoice or quotation, the "Terms" section shows the default terms. "Change" picks another set. "Edit for this bill" (terms.edit_on_document only) lets you add, remove or change lines for this bill only.
- On Save and deliver or Finalise, the lines are copied onto the bill and locked. Later changes to the terms never change saved bills (same idea as warranty).
- PDFs (invoice, interfirm invoice, quotation): a numbered "Terms & conditions" list under the totals and above the signatures. A long list flows onto the next page and never overlaps the signatures. Reprints show the same terms.
- Quotations is switched off for Viraj. Build it so it works when the module is on and test it with the module on. Nothing about quotations shows while it is off.
- Demo data: each firm gets "Standard" terms (default for tax invoice and interfirm invoice) with sample lines marked "(sample, owner to confirm)":
  1. Goods once sold will not be taken back.
  2. Warranty as per the terms printed under each product.
  3. Interest at 18% a year on bills unpaid after 30 days.
  4. Subject to <firm's district> jurisdiction.
  Main Branch also gets a second set called "Subsidy sale".
- Permissions: terms.manage (Owner, Accounts), terms.edit_on_document (Owner, Accounts, Branch manager).
- Tests: the right default is picked per firm and document type; changing terms later doesn't change a saved bill; a Salesperson editing lines is refused on the server; the PDF shows the terms; a reprint shows the same terms.

Checks, commit "Terms on invoices", push.

## 8. Phase 3: e-way bill (#3)
Some Viraj branches are outside Maharashtra, so interfirm supplies to them need e-way bills, and big customer sales do too.

**Rules** (in lib/ewaybill-rules.ts; limits editable in Settings > E-way bill, never hard-coded in screens)
- Needed when the bill's goods value (taxable value + GST) is more than ₹50,000 and the seller's state and the buyer's state are different.
- Within one state, it's needed when the goods value is more than that state's own limit. Seed Maharashtra at ₹1,00,000. Other states default to ₹50,000 until set.
- An e-way bill can't be made for a bill dated more than 180 days ago. Show a plain message.
- Validity is 1 day for every 200 km (or part of 200 km). Show this as information; the real "Valid till" comes from the government site.
- When the seller's and buyer's states differ, the bill must use IGST, not CGST + SGST. Check this works for interfirm sales and customer sales, and add a test with two firms in different states.

**Data to add**
- Firms: PIN code, if missing.
- Customers: State (default Maharashtra) and PIN code. PIN code is required only when an e-way bill is needed.
- Products: "GST unit" (the unit codes the e-way bill site uses, such as NOS for machines, LTR for gearbox oil, SET for the bolt kit).
- New e-way bill table, one per bill: status (Needed, File downloaded, Made, Cancelled, Not needed), distance in km, transport mode (Road by default; Rail, Air, Ship), vehicle number, transporter name, transporter ID (GSTIN or transporter ID), transport document number and date, e-way bill number (12 digits), made on, valid till, cancel reason, not-needed reason, and who did each step and when.

**Screens**
- Bill page (tax invoice and interfirm invoice): an "E-way bill" panel with a chip and a plain reason, such as "E-way bill needed (goods value ₹1,30,000 going to Karnataka)" or "Not needed (under ₹1,00,000 within Maharashtra)".
- Fill in distance, vehicle number (check it looks like MH12AB1234) and transporter (optional).
- "Download e-way bill file": the file to upload on the government e-way bill site (format below).
- Accounts > "E-way bills to make": every bill that needs one and has no number yet. Tick several and download one file for all of them.
- "Enter e-way bill number": after uploading the file on the site, type the 12-digit number, date made and valid till. It shows on the bill page and prints on the invoice PDF ("E-way bill no. 1812 3456 7890"). Adding it later is allowed and logged. It doesn't change the bill itself.
- "Cancelled on the site" (with a reason), after which a new number can be entered.
- "Not needed" with a reason: Owner and Accounts only.
- Interfirm Dispatch: if an e-way bill is needed and has no number, Dispatch is blocked with "Add the e-way bill number before dispatch". Owner or Accounts can mark it Not needed with a reason.
- Customer sale (Save and deliver): not blocked. Afterwards the bill shows "E-way bill needed" and appears in "E-way bills to make" and on the Accounts Home.

**File format**
- Use the official "E-waybill JSON Format" from the e-way bill site (ewaybillgst.gov.in > How to use > Tools > Bulk Generation Tools). If you can't download it yourself, stop and give me plain steps to download the sample and save it in docs/ewaybill/. Then build against that sample.
- One entry per bill: supplier and recipient GSTIN ("URP" for customers without a GSTIN), names, addresses, state codes, PIN codes, document number and date, every item with HSN, GST unit, quantity, taxable value and GST rates, totals, distance, transport mode and vehicle.
- Check everything before download and show plain messages: "Customer PIN code missing", "Vehicle number looks wrong (example: MH12AB1234)".
- The file holds sale values only. Never purchase rates.
- Add a test that compares a generated file with the sample's fields and value types.

**Not now** (already in Coming soon): making the e-way bill straight from the app through a GST Suvidha Provider, and e-invoice (IRN).

**Permissions**: ewaybill.manage (Owner, Accounts, Interfirm billing, Branch manager).

**Demo data**: Branch 4 becomes an out-of-state firm with a sample Karnataka GSTIN (placeholder, the real state is still to confirm). Regenerate its history so interfirm bills to Branch 4 use IGST. Include a few e-way bills in each status. Customer sales above ₹1,00,000 within Maharashtra show "Needed".

**Tests**
- Within Maharashtra: ₹1,00,000 is not needed; ₹1,00,001 is needed
- Between states: ₹50,000 is not needed; ₹50,001 is needed
- A bill older than 180 days is refused with the plain message
- Dispatch is blocked without a number; "Not needed" needs the permission and a reason
- IGST is used when the states differ
- The file matches the sample; the number must be 12 digits; double click on "Enter e-way bill number" saves once

Checks, commit "E-way bill", push.

## 9. Phase 4: employees, salary and advances (#5)

**Employees** (Settings > Employees)
- Name, mobile, firm, job (Salesperson, Service man, Branch manager, Accounts, Driver, Crane operator, Helper, Other), monthly salary (paise), joined on, active, linked sign-in user (optional; most service men won't sign in).
- Salary, advance and incentive amounts are visible only with payroll.view. Others see employee names only where they need them (for example, picking a service man), never pay.

**Expenses: two new categories**
- "Advance to employee": employee, amount, date, reason, and how it was paid (the payment rows from Phase 1, with bank account).
- "Salary": employee and month. Only one salary per employee per month; a second try shows "April salary for Ramesh is already saved". The form shows, line by line:
  - Salary (prefilled from the employee, can be changed)
  - minus "Take back from advance" (up to the advance balance)
  - plus "Add incentives" (pick from unpaid incentives, Phase 5)
  - = Net paid, paid using the payment rows from Phase 1 (can be split)
- Salary and advances saved by someone with payroll.manage are approved straight away. No approval step.

**Employee page**
- Advance balance (given minus taken back), salary history, incentives earned and paid, Excel download (payroll.view only).

**Totals**
- An advance is not an expense (the employee owes it back). Expense totals and the dashboard count salary as an expense and show "Advances given" separately.
- For anyone without payroll.view, salary and advance entries are removed on the server from the expense list, Excel and dashboard totals, with a small note "Salaries not included".

**Permissions**
- employees.manage: Owner, Accounts
- payroll.view and payroll.manage: Owner (the Owner can give them to Accounts in Settings > Roles)

**Tests**
- Advance balance math; taking back more than the balance is refused
- One salary per employee per month
- Net paid adds up in paise; double click saves once
- A Branch manager's pages, search, Excel and dashboard never contain salary or advance amounts (check the response text)

**Demo data**: about 14 employees across the firms (salespeople, 4 service men, a crane operator, a driver), 6 months of salaries, a few advances with some taken back.

Checks, commit "Employees, salary and advances", push.

## 10. Phase 5: incentives and service visits (#6, #8, #9)

**Incentive rules** (Settings > Incentives, Owner only)
- Per product: a fixed amount per unit sold, or a % of the taxable value. On or off, from a date.
- Service visit incentive: ₹250 per completed visit (one setting the owner can change).

**Sold by**
- Customer sales get a "Sold by" employee. It defaults to the signed-in user's employee, and another employee of that firm can be picked. It's saved on the bill.
- When the sale is saved, incentives are created for "Sold by" using the rules active that day. The amount is copied, so later rule changes don't alter it. Interfirm sales earn no incentive.

**Hand-added incentive**
- The Owner adds employee, amount and a reason ("Closed the 10-rotavator deal with Patil Farms").

**Status**
- Earned, then Paid. Paid either with salary (Phase 4, in the same transaction) or with "Pay now" using the payment rows. Paid incentives can't be changed.

**My incentives**
- A signed-in user linked to an employee sees only their own earned and paid incentives. Filtered on the server; another person's incentives are never reachable by URL.

**Service visits** (new module "Service", switched ON for Viraj; numbers like B3/SV/2026-27/0001)
- New visit: scan or type the serial (or search the customer). It shows the customer, product, delivery date and the warranty for each part (Active, Expired or Not covered, from lib/warranty.ts).
- Visit type (Warranty repair, Free service, Paid service, Installation or demo), complaint, service man (employees with job Service man), planned date.
- Mark done (by the service man on his phone, or by the Owner or Branch manager for him): work done, notes, optional photo. A visit can be marked done only once.
- On Done, the service man gets one incentive of the service visit amount (₹250), in the same transaction.
- The unit page /u/<serial> history shows service visits.
- Lists: Open visits, and Done this month per service man.
- Not now (Coming soon): parts used, paid service bills, claims to the maker.

**New role: Service man**
- Sees visits assigned to him, the unit's warranty, Mark done, and My incentives. No prices, costs, or other people's pay.

**Permissions**
- incentives.manage: Owner
- incentives.view_own: anyone linked to an employee
- service.manage: Owner, Branch manager, Warranty desk
- service.do: Service man

**Tests**
- Rule amounts (fixed and %); a rule change doesn't alter old incentives; a hand-added incentive needs a reason
- Mark done twice gives one incentive
- A service man can't open another service man's visits or incentives by URL
- Paid incentives are locked; a salary that includes incentives marks them paid in the same transaction

**Demo data**: rules of ₹500 per rotavator and ₹300 per cultivator, "Sold by" on seeded sales, about 40 service visits over 6 months, and a demo user "Vijay Kale, Service man (Branch 3)" in "Try it as…".

Checks, commit "Incentives and service visits", push.

## 11. Phase 6: crane income (#10)
- New module "Crane" (switched ON for Viraj), with a "Crane" menu.
- Settings > Cranes: name ("Crane 1"), vehicle number, firm it belongs to, active.
- Crane job (numbers like MB/CRN/2026-27/0001): date, crane, party (pick a customer, or type name and mobile), place or village, work done, charged by Hours, Days or Fixed, quantity, rate, amount (decimal.js, paise), operator (employee), notes, optional photo.
- Payment uses the same payment rows from Phase 1. Balance due is allowed, with "Receive payment" later.
- Expenses get an optional "For crane" field, so diesel, repairs and operator costs can be tagged to a crane.
- Crane page (date range, follows the firm picker): Income, Received, Balance due, Expenses tagged to the crane, Net. Per crane, a list of jobs, and an Excel download.
- Dashboard: a "Crane income" card, kept apart from sales totals.
- This is income tracking, not a GST tax invoice.
- Permissions: crane.manage (Owner, Accounts), crane.view (Owner, Accounts, Branch manager).
- Tests: hours × rate is exact in paise; split payment works; tagged expenses count in Net; a Branch manager can view but not add; double click saves one job.
- Demo data: one crane with about 60 jobs over 6 months and some diesel and repair expenses tagged to it.

Checks, commit "Crane income", push.

## 12. Across all phases
- Dealer Home tiles per role:
  - Owner: Employees, Incentives, Crane, Payments received
  - Accounts: Payments received, E-way bills to make, Balance due
  - Branch manager: Service visits, Balance due
  - Service man: My visits, My incentives
  - Salesperson: My incentives
- npm run test:pages opens every new page as every demo role, including the new Service man user.
- Update DEMO-SCRIPT-VIRAJ.md with a short walkthrough for each feature:
  - A ₹78,000 sale paid ₹30,000 cash + ₹48,000 NEFT into "SBI Current"
  - An e-way bill for a Main Branch to Branch 4 interfirm sale
  - A salary with an advance taken back and incentives added
  - A service visit that earns the service man ₹250
  - A crane job
- After the last phase, the live demo needs the new demo data. Don't run it yourself. Tell me to run npm run db:reset:live and give me plain steps.

## 13. Checks before every push
npm run lint, npm run typecheck, npm test, npm run build, npm run test:pages. All must pass. Commit and push after each phase. Never print secrets.

## 14. Done checklist

**Tests**
- [ ] All existing tests still pass (406+), plus the new tests listed in each phase
- [ ] tests/permission-matrix.db.test.ts lists every new action and route with its permission
- [ ] test:pages passes for every page, every role, including Service man
- [ ] Restricted data checks: no salary, advance, purchase rate, cost or full bank account number in pages, search, Excel or PDFs for roles that must not see them

**Browser checks** (local, at phone width 360 px and on a laptop)
- [ ] Save and deliver with Cash + UPI + NEFT: the totals line is right, bank account is asked only for non-cash, receipt PDF prints
- [ ] "Receive payment" on a bill with balance due; "Fully paid" chip appears
- [ ] Settings > Terms: change the default, make a new bill, edit one line for that bill only, PDF shows it; an older bill's PDF still shows its old terms
- [ ] Interfirm sale Main Branch to Branch 4: IGST, "E-way bill needed", download the file, enter a number, then Dispatch works
- [ ] Salary for an employee with an advance: take back part of it, add incentives, net paid is right; logged in as Branch manager, no salary amounts anywhere
- [ ] Service visit: scan a serial, see warranty per part, assign, mark done as the Service man on a phone, ₹250 shows in his My incentives
- [ ] Crane job charged by hours, part paid; the Crane page and dashboard card update

## 15. List these in your final summary (for the owner and CA to confirm)
- Payment modes are Cash, UPI, RTGS and NEFT only (do they also need Cheque or Card?)
- ₹250 per service visit is rupees (not points that convert later)
- Which state the out-of-state branches are in (demo uses Karnataka for Branch 4)
- E-way bill limits: ₹50,000 between states, ₹1,00,000 within Maharashtra
- Whether any firm's yearly turnover is above ₹5 crore (then e-invoicing applies too)
- The sample terms text
- Incentive amounts per product
- Which firm the crane belongs to, and whether crane hire needs a GST bill
- How much advance to take back from salary is decided each month by the owner

## 16. When you need me
Stop and give me plain, numbered steps (what to click and where) when you need something only I can do: downloading the sample file from the e-way bill site, resetting the live demo, a Vercel setting, or anything else. Then wait for me.

When you're done, give me a short summary: what changed per phase, test counts, anything you couldn't finish, and the list in section 15.
