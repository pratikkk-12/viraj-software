import { can, type Grants } from "@/lib/auth/can";
import type { Permission } from "@/lib/auth/permissions";
import { isModuleOn, type ModuleKey } from "@/lib/modules";
import { SETTINGS_PERMS } from "@/lib/settings-tabs";
import { ArrowLeftRight, Award, BookOpenText, CalendarClock, Construction, FileCheck2, FileSpreadsheet, FileText, Handshake, Home, Inbox, LayoutDashboard, Package, ReceiptIndianRupee, ScanLine, Settings, ShieldCheck, ShoppingBag, SquareKanban, Tags, Truck, Users, Wrench, Landmark, type LucideIcon } from "lucide-react";

/**
 * `short` is used in the phone bottom bar. `bar: true` items sit in the phone bottom bar;
 * the rest are under "More" there. The sidebar shows all of them in this order.
 */
/** Units can be looked at by anyone working with them. */
const UNIT_PERMS: Permission[] = ["inventory.view", "warranty.view", "sales.create", "stock.receive", "interfirm.bill"];

export const NAV: { href: string; label: string; short?: string; icon: LucideIcon; bar?: boolean; big?: boolean; perms: Permission[]; module: ModuleKey }[] = [
  { href: "/", label: "Home", icon: Home, bar: true, perms: [], module: "home" },
  { href: "/enquiries", label: "Enquiries", icon: Inbox, bar: true, perms: ["crm.view_own", "crm.view_firm", "crm.view_all"], module: "crm" },
  { href: "/crm", label: "CRM", icon: Handshake, bar: true, perms: ["crm.view"], module: "crm" },
  { href: "/sales", label: "Sales", icon: ShoppingBag, bar: true, perms: ["sales.create", "sales.view"], module: "sales" },
  { href: "/interfirm", label: "Interfirm", icon: ArrowLeftRight, bar: true, perms: ["interfirm.bill", "stock.receive"], module: "interfirm" },
  { href: "/einvoices", label: "E-invoices", icon: FileCheck2, perms: ["einvoice.manage"], module: "sales" },
  { href: "/ewaybills", label: "E-way bills", icon: Truck, perms: ["ewaybill.manage"], module: "sales" },
  { href: "/customers", label: "Customers", icon: Users, perms: ["customers.view"], module: "customers" },
  { href: "/quotations", label: "Quotations", icon: FileText, perms: ["quotes.view"], module: "quotations" },
  { href: "/orders", label: "Orders & Billing", short: "Orders", icon: SquareKanban, bar: true, perms: ["orders.view"], module: "orders" },
  { href: "/planning", label: "Planning", icon: CalendarClock, perms: ["planning.view"], module: "planning" },
  { href: "/inventory", label: "Inventory", short: "Stock", icon: Package, bar: true, perms: ["inventory.view"], module: "inventory" },
  { href: "/scan", label: "Scan", icon: ScanLine, bar: true, big: true, perms: UNIT_PERMS, module: "scan" },
  { href: "/warranty", label: "Warranty", icon: ShieldCheck, perms: ["warranty.view"], module: "warranty" },
  { href: "/service", label: "Service", icon: Wrench, bar: true, perms: ["service.manage", "service.do", "service.bill", "warranty.claims"], module: "service" },
  { href: "/expenses", label: "Expenses", icon: ReceiptIndianRupee, perms: ["expenses.create", "expenses.approve", "expenses.view"], module: "expenses" },
  { href: "/crane", label: "Crane", icon: Construction, perms: ["crane.view", "crane.manage"], module: "crane" },
  { href: "/subsidy", label: "Subsidy", icon: Landmark, perms: ["subsidy.view", "subsidy.manage"], module: "subsidy" },
  { href: "/incentives", label: "Points", icon: Award, perms: ["incentives.manage", "incentives.view_own"], module: "home" },
  { href: "/statements", label: "Statements", icon: BookOpenText, perms: ["statements.customer", "statements.interfirm"], module: "home" },
  { href: "/ca-exports", label: "CA exports", icon: FileSpreadsheet, perms: ["ca.export"], module: "home" },
  { href: "/dashboard", label: "Firm dashboard", short: "Dashboard", icon: LayoutDashboard, perms: ["dashboard.view"], module: "dashboard" },
  { href: "/rate-card", label: "Rate Card", icon: Tags, perms: ["ratecard.view"], module: "ratecard" },
  { href: "/settings", label: "Settings", icon: Settings, perms: SETTINGS_PERMS, module: "settings" },
];

/** The menu for someone with these grants: only the areas they can view, in modules that are on. */
export function navFor(grants: Grants, modulesOn?: readonly string[] | null): string[] {
  return NAV.filter((n) => isModuleOn(modulesOn, n.module) && (!n.perms.length || n.perms.some((p) => can({ grants }, p)))).map((n) => n.href);
}

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
