# ERPOne for Viraj Agro Products: 15-minute demo

Follows their own worked example: RT-101 and RT-102 (Rotavator 5 ft).

**Before the demo**
- Reset the demo data (it takes about a minute): `npm run db:reset`, then type `RESET`.
- Have a phone ready with the RT-102 label open, or print it: Stock > Purchases > `MB/PUR/2025-26/0001` > Labels 50 × 25 mm.
- Sign-in page: every person is under **"Demo: try it as…"**. Switch person any time from the amber chip at the top.

| Who | Firms |
|---|---|
| Anil Pawar, Owner | all |
| Sneha Kulkarni, Accounts | all |
| Rahul More, Salesperson | Main Branch |
| Priya Shinde, Salesperson | Branch 2 |
| Ganesh Jadhav, Branch manager | Branch 3 |
| Kiran Deshmukh, Interfirm billing | Main Branch |
| Santosh Gaikwad, Stock receipt | Branch 2 |
| Pooja Bhosale, Warranty desk | all |

---

## 1. Four firms, one group (1 min). Owner: Anil Pawar
- Point at **"Firm: Main Branch ▾"** next to the logo. Each firm has its own GSTIN, stock, invoices and number series.
- Choose **All firms (group view)**, then open **Firm dashboard**:
  - Retail and interfirm sales are shown **separately**.
  - Stock available and in transit.
  - Interfirm balances, e.g. "Branch 2 owes Main Branch …".
- **Settings > Firms** shows the four legal names and GSTINs. These are samples until we have their real details.

## 2. Supplier purchase with serial numbers (2 min). Accounts: Sneha Kulkarni
- Firm: **Main Branch**. Open **Stock > Purchases**, then `MB/PUR/2025-26/0001`: RT-101 and RT-102 at ₹60,000 each, supplier invoice, IGST (supplier in Punjab).
- **New supplier purchase**: pick a Rotavator, then:
  - press **Generate serials** (`RT-501` to `RT-503`), or scan / type them;
  - save. The units are Available at once, with **Print labels** (50 × 25 mm or A4).
- Mention: a serial number can be used only once per product across all four firms.

## 3. Interfirm sale, their #1 priority (3 min). Interfirm billing: Kiran Deshmukh
- Open **Interfirm**, then `MB/2025-26/0001` (Main Branch to Branch 2, 2 × ₹65,000).
  - **"Linked: both firms match"**: the matching purchase in Branch 2 was made automatically, with the same lines, rates, taxes, totals and serial numbers.
  - **"1 of 2 received"**: RT-101 arrived; RT-102 is still **In transit**.
- **New interfirm sale** to Branch 3: scan or type two Available Main Branch units (pick any from **Stock > Serial numbers > Available**), enter rates, tick **Finalise and dispatch**, then save.
  - Try a unit that isn't Available, e.g. `RT-102`: refused with "RT-102 is in transit to Branch 2."
- Switch to **Owner**, firm **Branch 3**, then **Stock > Purchases**: the linked purchase is there with the same details.
- Mention: double clicks and retries can never make a second invoice or purchase.

## 4. Scan to receive (2 min). Stock receipt: Santosh Gaikwad (Branch 2), on a phone
- Press the big **Scan** button, then point the camera at **RT-102's label**.
- The unit page shows **In transit to Branch 2** with **Receive**. Press it.
  - Or open **Interfirm > Receive stock** and scan RT-102 in the box.
- Green flash and beep: "RT-102 received. 2 of 2 received."
- Scan it again: "RT-102 already received on …". Nothing changes.
- Mention: this screen shows no rates, values or supplier details.

## 5. Customer sale and GST invoice (3 min). Salesperson: Priya Shinde (Branch 2)
- **New sale**: search "9876500004" (Vitthal Jagtap, Malegaon), scan **RT-102**, keep ₹78,000, **Save and deliver**.
- Open **Print invoice**:
  - Branch 2's legal name and GSTIN;
  - customer, mobile and village;
  - HSN, rate, GST;
  - **serial number and warranty terms under the product**;
  - amount in words and signature space.
- Print again: same number and date; the Activity log says "Reprinted by …".
- Try to sell **RT-102** again: refused with "RT-102 is already sold (invoice …)".

## 6. Warranty lookup (1 min). Warranty desk: Pooja Bhosale
- Search **9876500001** (Customer A).
- RT-101, delivered 10 Jan 2026:
  - Gearbox **Active (until 10 Jan 2028)**;
  - Frame **Active**;
  - Blades **Expired (on 10 Jul 2026)**;
  - overall: **Partly covered**.
- Mention: changing a product's warranty later never changes warranties already sold.

## 7. Hidden costs (1 min). Salesperson: Rahul More (Main Branch)
- **Stock > Items**: no purchase rates, stock values or suppliers.
- **Stock > Purchases**, or a supplier page by its address: the no-access page.
- Open any Main Branch unit from **Stock > Serial numbers**: its history shows no supplier name, supplier invoice or purchase rate. These are removed on the server, not just hidden.

## 8. Stock count by scanning (1 min). Branch manager: Ganesh Jadhav (Branch 3)
- **Stock > Stock count > Start count**, category Machines.
- Scan a few Branch 3 units, scan one twice ("Already scanned"), and scan a Main Branch unit ("recorded at Main Branch: unexpected here").
- **Review** lists **missing** (expected, not scanned) and **unexpected** units.

## 9. Coming soon (1 min)
- The sidebar's **Coming soon** list has 8 pages:
  - Subsidy & MahaDBT cases
  - Receipts, refunds & bank matching
  - Firm accounts & ledgers
  - Corrections, returns & credit notes
  - CA registers & exports
  - Warranty claims & service
  - Tally sync
  - Purchase orders & approvals
- Each shows what it will do and what it works with.
- Planning, Quotations, Orders & Billing, Rate Card and CRM are switched off (**Settings > Modules**).

---

**Confirm with Viraj's owner or CA**
- Real firm names, GSTINs and addresses.
- GST rates and HSN codes (samples now).
- The warranty start rule (delivery date) and the "Partly covered" wording.
- The interfirm rates.
- The number formats (e.g. `B2/2026-27/0081`, `B2/PUR/…`, `B2/DN/…`, `B2/EXP/…`).
