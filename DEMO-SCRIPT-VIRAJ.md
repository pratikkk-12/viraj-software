# Viraj Agro Products: 30-minute demo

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
| Vijay Kale, Service man | Branch 3 |
| Mehta & Co (CA), CA (read only) | all |
| Mahesh Patil, Accountant (view only) | all |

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

## 9. Split payment into a bank (2 min). Salesperson: Rahul More (Main Branch)
- **New sale**: pick any customer, scan an Available Main Branch rotavator, rate ₹78,000 (₹87,360 with GST). Sold by: Rahul More.
- Under payment: **Cash ₹30,000**, then **Add another mode**: **NEFT ₹48,000**, bank account **SBI Current**, with the UTR as reference.
- The line under the rows shows the balance left: ₹9,360. **Save and deliver**.
- On the bill, **Receive payment** takes the rest later. **Payments received** lists both parts with their bank.

## 10. E-way bill, Main Branch to Branch 4 (2 min). Accounts: Sneha Kulkarni
- Firm: **Main Branch**. **New interfirm sale** to **Branch 4** (Karnataka, so IGST) above ₹50,000.
- The bill shows the **E-way bill** box: "Dispatch waits for the e-way bill number."
- Enter distance and vehicle number, **Save details**, then **Download e-way bill file** and upload it on the government e-way bill site.
- Type the 12-digit **E-way bill number** with its dates. It prints on the invoice and dispatch can go ahead.
- **E-way bills** in the menu lists the bills still waiting for one.

## 11. Salary with advance and points (2 min). Owner: Anil Pawar
- **Expenses > Give advance** to an employee: not counted as an expense.
- **Pay salary**, same employee: fill **Take back from advance**. Under **Pay out points**, type the points (up to the balance). The rupees are suggested (1 point = ₹1) and can be changed.
- Net paid = salary − advance taken back + rupees for the points. **Save salary**: the points balance drops at once.
- **Settings > Employees > (name)** shows the points balance in large numbers, salary history, advances and an Excel download (with a Points sheet).
- **Points > Pay out points** pays points on their own, e.g. 1,000 points (₹1,000 suggested). Paid-out points can't be undone.
- **Settings > Points**: set Free service to 150. The next Free service visit earns 150; visits already done keep 250.

## 12. Service visit, 250 points to the service man (3 min). Branch manager, then Service man, on a phone
- Ganesh Jadhav (Branch 3): **Service > New visit**, scan a sold unit's serial. Each part's warranty shows. Choose **Vijay Kale**, **Save visit**.
- Switch to **Vijay Kale**: Home shows **My visits** and **My points**. Open the visit (one shows "Customer not there" from an earlier try).
- Tap **काम पूर्ण झाले / Done**, tap two work tiles, **फोटो काढा / Take photo**, **आवाज रेकॉर्ड करा / Record voice note**, then **पुढे / Next**.
- The confirm screen shows the chosen pictures. **हो, सेव्ह करा / Yes, save**: a green tick and "+250 points". Nothing was typed.
- Another visit: **ग्राहक भेटले नाहीत / Customer not there** keeps it open with that label and gives no points.
- The visit page and the unit's history show the result, the tiles, the photo and a play button for the voice note.
- Owner only: **Settings > Service** renames, reorders or switches off the work tiles. Saved visits keep their names.

## 13. Crane job (1 min). Accounts: Sneha Kulkarni
- **Crane > New job**: Crane 1, party and place, **Charged by** Hours 3.5 × ₹1,800 = ₹6,300.
- Part paid by UPI, **Save crane job**. Later, **Receive payment** on the job takes the rest.
- Tag diesel as **For crane** in Expenses. **Crane** shows income, received, balance due, expenses and net, with Excel.
- The dashboard keeps **Crane income** apart from sales.

## 14. E-invoice, Main Branch to Branch 4 (2 min). Accounts: Sneha Kulkarni
- Every demo firm has **E-invoice needed** on (**Settings > Firms**; the CA confirms the real setting).
- **Interfirm > New**: Main Branch to Branch 4, finalise. The bill's **E-invoice** panel says **Needed**, and Dispatch says "Make the e-invoice before dispatch".
- Fill the e-way bill's distance and vehicle, then **Download e-invoice file**. The file also carries the transport details, so one upload on the e-invoice site makes both.
- **Upload result file** (the file the site gives back). The IRN, acknowledgement and QR code show, and the e-way bill number fills in. Dispatch now works.
- The invoice PDF prints the IRN and QR code near the top. Demo e-invoices say "SAMPLE, not a real e-invoice".
- **E-invoices to make** lists every B2B bill still waiting. Farmers without a GSTIN never need one.

## 15. Corrections, returns and credit notes (3 min). Accounts: Sneha Kulkarni, then Branch manager
- **RT-102 never left Main Branch.** Open the Main Branch → Branch 2 interfirm sale with RT-102 (In transit). Under **Corrections**, tap **Return goods**, pick **RT-102**, write "Never sent", **Save credit note**. A credit note `MB/CN/26-27/…` appears. RT-102 is Available at Main Branch again, and Branch 2 no longer expects it.
- **Price cut.** Open any customer bill, tap **Price cut**, enter ₹1,000 before GST on a line. The credit note works out the GST like the bill, and the balance due drops. If the customer had already paid in full, choose **Refund** (payment rows) or **Keep as booking amount**. **PDF** prints the credit note in the invoice layout, with the original bill number and date.
- **Already done in the demo:** bill `MB/2026-27/0035` was cancelled ("Wrong customer chosen"; its number is never reused), and `MB/CN/26-27/0001` took back a returned rotavator. Its warranty ended, the points were taken back, and the credit note waits in **E-invoices**.
- **Cancel bill** shows only for bills in an open month without a credit note, and (with an e-invoice) only within 24 hours of the IRN.
- **Reverse receipt** sits under each receipt on a bill. The receipt stays, crossed out with the reason, and the balance comes back.
- **Stock correction:** **Inventory > Stock correction**. Pick a product, a reason (Damaged, Lost, Found, Count difference), then the units or the quantity. A finished scan count has **Correct stock** buttons that fill this in.
- **GST filed up to:** **Settings > Firms > Main Branch**. Lock up to last month. Nothing dated in it can be added, cancelled or corrected. Fixes go in an open month, with a credit note. Unlocking needs the Owner and a reason.
- As **Ganesh Jadhav (Branch manager)**: **Return goods** is there, but **Cancel bill** and **Price cut** aren't.
- Credit and debit note numbers are `MB/CN/26-27/0001` and `MB/DB/26-27/0001`: the e-invoice site allows only 16 characters, so the year is short.

## 16. CA exports (2 min). CA: Mehta & Co (CA), then Accounts
- Sign in as **Mehta & Co (CA)**. Home shows **CA exports**; the CA can't save anything anywhere.
- Pick **Main Branch** (or **All firms**: one workbook with a Firm column), last month, **Download Excel**.
- The workbook: **Read me** (firm, GSTIN, period, GST filed up to, who downloaded it and when), **Sales** (B2B or B2C, IRN, e-way bill number; cancelled bills listed as Cancelled at 0), **Credit and debit notes**, **Purchases** (GST that can be claimed), **Expenses**, **Receipts** (by mode and bank account, refunds as minus), **Stock summary** (opening, received, sold or used, closing, in quantity and value) and **HSN summary**.
- Salaries and advances are in the expense register only for someone who also sees pay.
- As **Sneha (Accounts)**, after the CA files GST, set **GST filed up to** on the same page.

## 17. Interfirm payments and booking amounts (3 min). Accounts: Sneha Kulkarni, then Salesperson
- **Interfirm** list: each bill shows **Paid**, **Part paid** or **Unpaid**. The RT-101/RT-102 bill is **Part paid**: Branch 2 already paid ₹50,000 (`B2/PAY/2026-27/0001`).
- Pick **Branch 2** at the top, then **Interfirm > Pay another firm**. It shows "Branch 2 owes Main Branch ₹…". Enter an amount, RTGS, paid from (Branch 2's bank), paid into (Main Branch's bank), UTR, **Save payment**. The screen shows which bills it pays, oldest first. More than owed is refused ("More than owed by ₹X").
- Main Branch gets one receipt per bill with the same UTR, and the **Firm dashboard**'s "Branch 2 owes Main Branch" drops straight away.
- **Booking amount:** open **Ashok Bhosale** (Customers). Branch 2 holds ₹10,000 of booking amount ("Rotavator 7 ft, delivery after harvest"). **Take booking amount** adds more (a receipt marked Booking amount); **Refund booking amount** (Owner, Accounts) pays it back with a reason.
- As **Priya Shinde (Salesperson, Branch 2)**: **New sale** for Ashok Bhosale shows **Use booking amount ₹…**. Tick it: it counts as received on the bill, and the booking balance drops by the same amount.
- Salespeople never see interfirm payments or rates.

## 18. Statements and Overdue (2 min). Branch manager, then Accounts
- **Sales > Overdue** (as **Ganesh Jadhav**): every customer with a balance due, oldest unpaid bill first, with **days overdue** and the mobile number (tap to call). Filter by village or taluka; **Excel**.
- Tap a customer: their **statement** for the firm(s) on screen. Opening balance, then every bill, receipt, booking amount, credit note and refund with a running balance; closing "Owes ₹X" or "Booking balance ₹X". **PDF** (in the invoice style) and **Excel**. Also from the customer page: **Statement**.
- As **Sneha (Accounts)**: **Statements > Between two firms**: Main Branch and Branch 2. Bills, payments (the ₹50,000) and credit notes with a running balance; both firms see the same numbers. Salespeople can't open this one.

## 19. Parts used, service bill and claim to the maker (3 min). Service man, then Branch manager, then Accounts
- As **Vijay Kale** on a phone: open a visit, tap **Done**, pick the work, then **Parts used?** Big tiles with **+** and **−** (blades, gearbox oil, oil seal, bearing, bolt kit), or **No parts**. No typing. Saving takes the parts out of Branch 3's stock. If a part has no stock, the green screen says so and the office sorts it out.
- Each part is **Free (warranty)** or **Customer pays** on its own: Free on a warranty repair when that part is still covered (blades 6 months, gearbox 24 months).
- Already in the demo: visit `B3/SV/2026-27/0012` (blades free, claim `B3/WC/2026-27/0001` as Draft) and visit `B3/SV/2026-27/0013` (oil, service bill `B3/2026-27/0014` with a ₹300 service charge).
- As **Ganesh Jadhav (Branch manager)**: on a done visit, **Change to Customer pays** (with a reason) before a bill, then **Make service bill**: a normal GST invoice for the Customer pays parts plus an optional service charge (SAC 998719, 18%: a sample). Stock isn't taken twice, and it shows in the CA registers. He never sees claims or part costs.
- As **Sneha (Accounts)**: **Warranty** shows **Claims open** and **Claimed this year**. Open the claim: maker, unit, problem, parts with cost, **Claim PDF**. **Mark sent to the maker**, then **Settled** with the credit from the maker and its credit note number.

## 20. A walk-in enquiry, taken to Won and sold (4 min). Salesperson: Rahul More (Main Branch), then Owner
- As **Rahul**, open **Enquiries**. The cards are calm: name and village, product, where they heard about us, priority stars, the next follow-up (red **Overdue** when late) and the salesperson's initials. An amber **Details missing** chip means the village, product or salesperson isn't noted yet.
- On a phone you get one stage at a time, with big tabs and counts, and the filters behind **Filters**. On a laptop you get the 5 columns; drag a card to move it, or use the **...** on a card (Call, WhatsApp, Move to..., Mark as won, Mark as lost).
- Rahul sees only his own enquiries and the unassigned ones of Main Branch.
- Tap **+ New enquiry** (or the **+** on a column to start in that stage): name **Sunil Kadam**, mobile **9822123456**, village **Morgaon**, tap **Rotavator 7 ft**, where they heard about us **Walk-in**, next follow-up **today**. Save. The side panel opens on Sunil's enquiry, with a number like **MB/EN/26-27/0012** (each firm has its own series).
- Add the same mobile again: it's refused, with a link to Sunil's enquiry. Try **9876500002** (Sanjay Patil, already a customer): the panel shows **Existing customer**.
- In the panel: the **Contact** box has the big **Call**, **WhatsApp** and **Copy number** buttons. Tap 3 stars at the top.
- **Planned follow-ups**: today's Call is there. Tap **+ Plan**, choose **Visit to farm**, **Tomorrow**, 10:30. Then **Mark done** on today's Call, choose **No answer** and a note, and it offers to plan the next one. Both show on Home under **Follow-ups today**.
- Copy the address: it ends in **?enquiry=...** and opens the same panel in a new tab. The browser's Back button closes the panel. **Open full page** shows the same thing on its own page.
- Tap the **Negotiation** chip, then **Mark as won** and **Make the sale**. Save and deliver opens with Sunil as the customer: scan or type a Rotavator 7 ft serial and save. The panel now shows the bill.
- **Mark as lost** (on another enquiry) asks why, with big buttons: Price too high, Bought elsewhere, Not interested now, No answer, Loan or finance not approved, or Other (with a note). Every change is under **History**, with who and when.
- **Sort: Priority** puts the 3-star ones first. **List** shows a table on a laptop (tap a heading to sort) and simple rows on a phone.
- A sale to someone with an open enquiry asks **Mark the enquiry for <name> as Won?** (yes or no).
- On **Home**, Rahul has **Follow-ups today**: each with its type (Call, Visit to farm, Demo, Showroom visit), a green call button, and what's done today with its result. And **New from Meta ads**.
- As **Anil (Owner)**: Home shows **Enquiries this month**. The **Firm dashboard** card shows new, won and lost, and won % by source. On Enquiries, **Edit stages** renames, recolours, reorders or adds stages (Won and Lost always stay last); the **...** at the top has **Import from Meta** and the **Excel download**.

## 21. A Meta lead arriving (2 min). Owner: Anil Pawar
- The demo site isn't connected to Meta, so use the file Meta lets you download.
- **Enquiries > Import from Meta**, then **download a sample Meta file** (the link on that page) and choose it.
- The preview shows 2 **New**, 1 **Check number** (the mobile has a digit missing) and 1 **Already on the board** (Pandurang Shelke, same mobile). Import.
- The new cards are in **New enquiry**, with the **Meta ad** chip, the form name and the village. The rotavator form is set up for Main Branch, with "Your village?" going to Village and "Which machine?" going to Interested in.
- Import the same file again: nothing new is added.
- **Settings > Enquiries > Meta ad leads**: status (**Not connected** on the demo), leads this week, **Waiting**, **Catch up now**, and the **Forms**. Set **Cultivator enquiry** to **Branch 2**, map **Tractor HP?** to Notes, and switch on **turn by turn**.
- **Lead sources (connector tools)**: **Make a key** for Pabbly, Make or Zapier. The key is shown once; switch it off any time.
- When Meta is connected (docs/META-LEADS-SETUP.md), each lead arrives by itself within seconds, and a daily catch-up adds any that were missed.

## 22. The Accountant's login (2 min). Owner: Anil Pawar, then Accountant: Mahesh Patil
- Tell this one to the owner only: the Accountant must not hear about it.
- As **Anil**, open **Inventory > Items** and note a product's average cost and the stock value on **Inventory**. Then **Settings > Accountant view**: it says 10%. Only the Owner sees this page.
- Sign in as **Mahesh Patil (Accountant)**. Every cost he sees is 10% higher, rounded to the rupee: average cost, purchase rate, stock value, a serial number's purchase rate. Each value is quantity × that rounded cost, so his totals add up. Quantities, sales, receipts, expenses and crane income are the real ones.
- **Items > Excel** gives him the same numbers as his screen.
- He can't save, change or delete anything. He has no Settings, no CA exports, no purchases or supplier names, no interfirm bills or amounts, no reorder list, no salaries, advances or points.
- As **Anil**, set **12** and save. Mahesh's numbers change on his next refresh; the change is listed with who and when. **0** shows him the real costs.
- Bills, credit notes, receipts, e-invoice and e-way bill files, GST and CA exports, statements and interfirm bills are never changed, for anyone. The CA login always shows the real figures.

## 23. Subsidy cases (4 min). Accounts: Sneha Kulkarni, then Branch manager, then Salesperson
- Sign in as **Sneha Kulkarni (Accounts)** and open **Subsidy**. 12 cases, with a count for every status, and "Approved but not billed" at the top. Try the filters: status, scheme, firm, and **Waiting more than 30 days**. **Excel** downloads the list on screen.
- Open the **Approved** case at Branch 2 (choose Branch 2 at the top first). It has the farmer, machine, scheme, application number, the approval letter (sample) and the booking amount linked in **Money for this case**.
- **Make the sale** opens Save and deliver with the farmer and machine filled in, **Use booking amount** ticked and the firm's Subsidy terms. Scan the unit and save: the case moves to **Machine billed**, with the bill and serial. Then **Receive payment** on the bill, and on the case **Link payment** ties that receipt to it. The money box shows billed, received, refunded and a balance of 0.
- **The two rules:** the case only points to the real bill and the serial on it (a sold serial can't be sold again), and money is only linked. Linking never changes a receipt's amount, date or mode.
- Open the **Rejected** case: the reason, the booking amount, and its refund linked as money out.
- **New case > Start case from an old bill**: search a bill or serial. The case takes the farmer, machine, serial and bill date from the bill, and the bill doesn't change. Six demo cases started this way.
- On the case, add a document (approval letter, bill copy, bank proof, photo), a note, and move the status with the chips. Every change is in the **History**.
- The **Subsidy case** chip shows on the customer, the bill and the serial's page. **Firm dashboard** has a Subsidy cases card.
- As **Ganesh Jadhav (Branch manager, Branch 3)**: only Branch 3's cases, view only. As **Rahul More (Salesperson)**: no Subsidy menu; the chip on a customer shows the case number and status only.

## 24. Coming soon (1 min)
- The sidebar's **Coming soon** list has 1 page:
  - Firm accounts & ledgers
- Each shows what it will do and what it works with.
- Planning, Quotations, Orders & Billing and Rate Card are switched off (**Settings > Modules**). Enquiries is on.

---

**Confirm with Viraj's owner or CA**
- Real firm names, GSTINs and addresses.
- GST rates and HSN codes (samples now).
- The warranty start rule (delivery date) and the "Partly covered" wording.
- The interfirm rates.
- The number formats (e.g. `B2/2026-27/0081`, `B2/PUR/…`, `B2/DN/…`, `B2/EXP/…`).
- Payment modes are Cash, UPI, RTGS and NEFT only. Do they need Cheque or Card?
- Points: 250 per visit. What is 1 point worth in rupees, or are points paid out case by case?
- Points per product (the demo uses 500 per rotavator, 300 per cultivator).
- The Mark done work tiles and their Marathi names.
- Branch 4's state (the demo uses Karnataka).
- E-way bill limits: ₹50,000 between states, ₹1,00,000 within Maharashtra.
- Which firms need e-invoices (turnover above ₹5 crore in any year since 2017-18), and are any at ₹10 crore or more (30-day reporting)?
- One real result file from the e-invoice site, to check the result reader.
- SAC code and GST rate for the service charge (the demo uses 998719 at 18%).
- After a return or cancelled bill: refund straight away, or keep it as a booking amount by default?
- Which months are already filed (for "GST filed up to")?
- How each maker wants warranty claims sent (their form, email, portal).
- Does the CA want any other columns in the workbook?
- Debit and credit note numbers are `MB/DB/26-27/0001` and `MB/CN/26-27/0001` (the e-invoice site allows 16 characters). Is that format fine?
- The terms text on invoices (sample now).
- Which firm owns the crane, and whether crane hire needs a GST bill.
- The owner decides each month how much advance to take back.

**Enquiries and Meta ads: questions for the owner**
- Who is the admin of Viraj's Facebook Page and Meta business account (needed for the setup)?
- Do they run the ads themselves, or through an agency?
- Which lead forms go to which firm?
- Should Meta leads be handed out turn by turn to salespeople, or does the Branch manager assign them?
- Are the Lost reasons right (Price too high, Bought elsewhere, Not interested now, No answer, Loan or finance not approved, Other)?

---

**Later (trimmed from this round, nothing lost)**
- Phase 2: screens for Extra charge (debit note), Return to supplier, and Reverse expense, salary or advance (the server code is written).
- Phase 3: the GSTR-1 template copied sheet by sheet (the CA gets plain Excel registers instead).
- Phase 4: picking interfirm bills by hand for a payment (payments go against the oldest bills first), and bank statement matching.
- Phase 5: separate statement screens, age-bucket columns on the overdue list, and an overdue dashboard card.
- Phase 6: replacement parts from the maker going into stock; Approved and Rejected claim statuses; claim Excel; payment rows and booking amount on the service bill screen (take payment on the bill afterwards); choosing which products show as part tiles (now: every spare part and oil in stock).
- Enquiries: a WhatsApp message to the salesperson when a Meta lead arrives; sending Won and Lost back to Meta to improve ad targeting; Google Ads leads.
