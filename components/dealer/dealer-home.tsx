import { CalendarClock, Inbox, Megaphone, Phone, ArrowLeftRight, Award, Construction, FileCheck2, FileSpreadsheet, Hourglass, Users, Wallet, Wrench, ArrowRight, LayoutDashboard, PackageCheck, ReceiptIndianRupee, ScanLine, ShieldCheck, ShoppingBag, Truck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { can, type Grants } from "@/lib/auth/can";
import { getDealerHome } from "@/lib/dealer-data";
import { einvToMakeCount } from "@/lib/einvoice-data";
import { ewbToMakeCount } from "@/lib/ewaybill-data";
import { craneHomeTile } from "@/lib/crane-data";
import { pointsText } from "@/lib/incentives";
import { incentivesHomeTile } from "@/lib/incentives-data";
import { moneyHomeTiles } from "@/lib/receipts-data";
import { payrollHomeTile } from "@/lib/payroll-data";
import { formatINRShort } from "@/lib/pricing";
import { serviceHomeTile } from "@/lib/service-data";
import { formatDate } from "@/lib/format";
import { enquiriesHomeTile } from "@/lib/enquiries-data";

function Tile({ href, icon: Icon, title, text, primary }: { href: string; icon: LucideIcon; title: string; text: string; primary?: boolean }) {
  return (
    <Link href={href} className={`group flex items-center gap-4 rounded-2xl p-5 shadow-sm transition ${primary ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border-2 border-primary/15 bg-card text-foreground hover:border-primary"}`}>
      <span className={`grid size-12 shrink-0 place-items-center rounded-xl ${primary ? "bg-white/10" : "bg-secondary text-primary"}`}>
        <Icon className="size-6" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold">{title}</span>
        <span className={`block text-sm ${primary ? "text-white/75" : "text-muted-foreground"}`}>{text}</span>
      </span>
      <ArrowRight className="size-5 shrink-0 transition group-hover:translate-x-1" aria-hidden />
    </Link>
  );
}

/** Home for a dealer: what this person does, and a few numbers for the firm on screen. */
export async function DealerHome({ grants }: { grants: Grants }) {
  const [h, ewb, einv, pay, svc, inc, crane, money, enq] = await Promise.all([getDealerHome(), ewbToMakeCount(), einvToMakeCount(), payrollHomeTile(), serviceHomeTile(), incentivesHomeTile(), craneHomeTile(), moneyHomeTiles(), enquiriesHomeTile()]);
  const c = (p: Parameters<typeof can>[1]) => can({ grants }, p);
  const tiles: React.ReactNode[] = [];
  if (c("sales.create")) tiles.push(<Tile key="sale" href="/sales/new" icon={ShoppingBag} title="New sale" text="Scan the unit, pick the customer, save and deliver" primary />);
  if (enq) {
    // Salesperson and Branch manager: their calls and new Meta leads. Owner (and Accounts): the month.
    if (c("crm.edit") && !c("crm.view_all")) {
      tiles.push(<Tile key="fu" href="/enquiries?due=1" icon={CalendarClock} title="Follow-ups today" text={enq.due ? `${enq.due} to do${enq.overdue ? `, ${enq.overdue} overdue` : ""}` : "Nothing due today"} primary={!c("sales.create")} />);
      tiles.push(<Tile key="meta" href="/enquiries?source=meta" icon={Megaphone} title="New from Meta ads" text={enq.newFromMeta ? `${enq.newFromMeta} new enquir${enq.newFromMeta === 1 ? "y" : "ies"} not contacted yet` : "No new Meta leads waiting"} />);
    }
    if (c("crm.view_all")) tiles.push(<Tile key="enqm" href="/enquiries" icon={Inbox} title="Enquiries this month" text={`${enq.month.created} new · ${enq.month.won} won · ${enq.month.lost} lost`} />);
  }
  const units = (["inventory.view", "warranty.view", "sales.create", "stock.receive", "interfirm.bill"] as const).some((p) => c(p));
  if (units) tiles.push(<Tile key="scan" href="/scan" icon={ScanLine} title="Scan a label" text="See where a unit is and what you can do" primary={!c("sales.create")} />);
  if (c("stock.receive")) tiles.push(<Tile key="rec" href="/interfirm/receive" icon={PackageCheck} title="Receive stock" text={h.incoming ? `${h.incoming} unit${h.incoming === 1 ? "" : "s"} on the way to ${h.firm}` : "Nothing on the way right now"} />);
  if (c("interfirm.bill")) tiles.push(<Tile key="if" href="/interfirm/new" icon={ArrowLeftRight} title="New interfirm sale" text="Sell to another firm: its purchase is made for you" />);
  if (c("ca.export")) tiles.push(<Tile key="ca" href="/ca-exports" icon={FileSpreadsheet} title="CA exports" text="Excel registers per firm and month" primary={!c("sales.create") && !c("interfirm.bill") && !c("stock.receive")} />);
  if (einv != null) tiles.push(<Tile key="einv" href="/einvoices" icon={FileCheck2} title="E-invoices to make" text={einv ? `${einv} bill${einv === 1 ? "" : "s"} need${einv === 1 ? "s" : ""} an e-invoice` : "Every B2B bill has its e-invoice"} />);
  if (ewb != null) tiles.push(<Tile key="ewb" href="/ewaybills" icon={Truck} title="E-way bills to make" text={ewb ? `${ewb} bill${ewb === 1 ? "" : "s"} need${ewb === 1 ? "s" : ""} an e-way bill number` : "Every bill has its e-way bill"} />);
  if (svc)
    tiles.push(
      <Tile key="svc" href="/service" icon={Wrench} title={svc.own ? "My visits" : "Service visits"} text={svc.open ? `${svc.open} open${svc.late ? `, ${svc.late} late` : ""}` : "No open visits"} primary={svc.own} />,
    );
  if (inc) tiles.push(<Tile key="inc" href="/incentives" icon={Award} title={inc.own ? "My points" : "Points"} text={inc.own ? `Points balance: ${pointsText(inc.points)}` : inc.points ? `${pointsText(inc.points)} to pay out (${inc.people} ${inc.people === 1 ? "person" : "people"})` : "No points waiting"} primary={inc.own} />);
  if (money?.received != null) tiles.push(<Tile key="rcv" href="/sales/payments" icon={Wallet} title="Payments received" text={`${formatINRShort(money.received)} this month`} />);
  if (money?.due != null) tiles.push(<Tile key="due" href="/sales?due=1" icon={Hourglass} title="Balance due" text={money.dueBills ? `${formatINRShort(money.due)} due on ${money.dueBills} bill${money.dueBills === 1 ? "" : "s"}` : "Every bill is fully paid"} />);
  if (crane) tiles.push(<Tile key="crane" href="/crane" icon={Construction} title="Crane" text={`${formatINRShort(crane.incomePaise)} this month (${crane.jobs} job${crane.jobs === 1 ? "" : "s"})${crane.duePaise ? `, ${formatINRShort(crane.duePaise)} due` : ""}`} />);
  if (pay) tiles.push(<Tile key="emp" href="/settings/employees" icon={Users} title="Employees" text={pay.employees ? `${pay.employees} employees · ${pay.month} salary paid to ${pay.paid}` : "Add your employees"} />);
  if (c("warranty.view")) tiles.push(<Tile key="w" href="/warranty" icon={ShieldCheck} title="Warranty lookup" text="By name, mobile, bill number or serial" />);
  if (c("expenses.create") || c("expenses.approve")) tiles.push(<Tile key="e" href="/expenses" icon={ReceiptIndianRupee} title={c("expenses.approve") ? "Expenses to approve" : "Add expense"} text={c("expenses.approve") ? `${h.expensesPending} waiting for approval` : "Fuel, travel, repairs, office"} />);
  if (c("dashboard.view")) tiles.push(<Tile key="d" href="/dashboard" icon={LayoutDashboard} title="Firm dashboard" text="Sales, stock, interfirm balances, expenses" />);
  return (
    <>
      <div className="mb-6">
        <h1 className="font-title text-3xl text-primary md:text-4xl">Welcome, {h.name.split(" ")[0]}</h1>
        <p className="mt-1.5 text-muted-foreground">{h.firm}: what would you like to do?</p>
      </div>
      <div className="mb-8 grid gap-3 sm:grid-cols-2">{tiles}</div>
      {enq?.list.length && c("crm.edit") && !c("crm.view_all") ? (
        <section className="mb-8 rounded-2xl border bg-card p-4" aria-label="Follow-ups today">
          <h2 className="mb-3 text-lg font-semibold">Follow-ups today</h2>
          <ul className="flex flex-col divide-y">
            {enq.list.map((f) => (
              <li key={f.activityId} className="flex items-center gap-3 py-2">
                <Link href={`/enquiries?enquiry=${f.id}`} className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {f.type}: {f.name}
                  </span>
                  <span className={`block truncate text-sm ${f.overdue ? "font-medium text-red-700" : "text-muted-foreground"}`}>
                    {[f.village, f.firm].filter(Boolean).join(" · ")} ·{" "}
                    {f.when === "done" ? `Done: ${f.outcome ?? ""}` : f.when === "overdue" ? `Overdue since ${formatDate(f.date)}` : f.when === "today" ? `Today${f.time ? ` at ${f.time}` : ""}` : `Tomorrow${f.time ? ` at ${f.time}` : ""}`}
                  </span>
                </Link>
                {f.mobile && f.when !== "done" ? (
                  <a href={`tel:${f.mobile}`} className="grid size-12 shrink-0 place-items-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700" aria-label={`Call ${f.name} on ${f.mobile}`}>
                    <Phone className="size-5" aria-hidden />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
          {enq.due > enq.list.length ? (
            <Link href="/enquiries?due=1" className="mt-2 inline-block text-sm underline">
              See all {enq.due}
            </Link>
          ) : null}
        </section>
      ) : null}
      {c("inventory.view") || c("sales.create") ? (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">Units available</dt>
            <dd className="text-2xl font-semibold tabular-nums">{h.available}</dd>
          </div>
          <div className="rounded-2xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">On the way here</dt>
            <dd className="text-2xl font-semibold tabular-nums">{h.incoming}</dd>
          </div>
          <div className="rounded-2xl border bg-card p-4">
            <dt className="text-sm text-muted-foreground">Sales this month</dt>
            <dd className="text-2xl font-semibold tabular-nums">{h.salesThisMonth}</dd>
          </div>
        </dl>
      ) : null}
    </>
  );
}
