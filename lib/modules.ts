/**
 * Module switches (Settings > Modules). Pure: used by the app, scripts and tests.
 *
 * A module that is off disappears everywhere at once, because its permissions are taken out of
 * every person's grants on the server (lib/auth/access.ts). Menus, Home cards, buttons and links
 * that check a permission hide; pages and actions that check one are refused.
 */
import type { Permission } from "./auth/permissions";

export const MODULE_KEYS = [
  "home",
  "sales",
  "interfirm",
  "inventory",
  "scan",
  "warranty",
  "customers",
  "expenses",
  "service",
  "crane",
  "subsidy",
  "dashboard",
  "crm",
  "quotations",
  "orders",
  "planning",
  "ratecard",
  "settings",
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export interface ModuleInfo {
  label: string;
  description: string;
  /** Home and Settings can never be switched off. */
  locked?: boolean;
  /** Permissions that belong to this module (removed from everyone while it is off). */
  perms: (p: string) => boolean;
  /** Pages of this module (for the no-access message and the page check). */
  paths: string[];
}

const prefix = (...ps: string[]) => (p: string) => ps.some((x) => p.startsWith(x));
const exact = (...ps: string[]) => (p: string) => ps.includes(p);

export const MODULES: Record<ModuleKey, ModuleInfo> = {
  home: { label: "Home", description: "The start page.", locked: true, perms: () => false, paths: ["/"] },
  sales: { label: "Sales", description: "Customer sales with GST invoices, delivery and payment.", perms: (p) => p.startsWith("sales.") || p === "payments.receive", paths: ["/sales"] },
  interfirm: { label: "Interfirm", description: "Sales between your firms, with the matching purchase made automatically.", perms: prefix("interfirm."), paths: ["/interfirm"] },
  inventory: {
    label: "Stock (Inventory)",
    description: "Items, stock received, used and adjusted, stock counts, labels and suppliers.",
    perms: (p) => p.startsWith("inventory.") && p !== "inventory.use_own_jobs" ? true : exact("insights.inventory", "suppliers.view", "purchases.manage", "stock.receive")(p),
    paths: ["/inventory"],
  },
  scan: { label: "Scan", description: "Scan QR labels with a phone camera or a barcode scanner.", perms: () => false, paths: ["/scan", "/u"] },
  warranty: { label: "Warranty", description: "Warranty lookup by name, mobile, bill number or serial number.", perms: prefix("warranty."), paths: ["/warranty"] },
  customers: { label: "Customers", description: "Your customers, shared by all firms.", perms: prefix("customers."), paths: ["/customers"] },
  expenses: { label: "Expenses", description: "Expenses per firm, with approval.", perms: prefix("expenses."), paths: ["/expenses"] },
  service: { label: "Service", description: "Service visits by your service men, with the unit's warranty, and the points they earn for each visit.", perms: prefix("service."), paths: ["/service"] },
  crane: { label: "Crane", description: "Crane hire jobs, money received, crane expenses and net per crane (income tracking, not GST bills).", perms: prefix("crane."), paths: ["/crane"] },
  subsidy: { label: "Subsidy", description: "Subsidy cases: application, approval, the real bill and serial, documents, and the money tied to each case.", perms: prefix("subsidy."), paths: ["/subsidy"] },
  dashboard: { label: "Firm dashboard", description: "Sales, stock, interfirm balances and expenses by firm.", perms: prefix("dashboard."), paths: ["/dashboard"] },
  crm: { label: "Enquiries (CRM)", description: "Enquiries from first contact until won or lost, including Meta ad leads.", perms: (p) => p.startsWith("crm.") || p === "insights.crm", paths: ["/crm", "/enquiries"] },
  quotations: { label: "Quotations", description: "Quotations with rates, discounts and GST worked out.", perms: prefix("quotes."), paths: ["/quotations"] },
  orders: { label: "Orders & Billing", description: "From purchase order to payment.", perms: (p) => p.startsWith("orders.") || p === "insights.orders", paths: ["/orders"] },
  planning: {
    label: "Planning",
    description: "Machine time, jobs and the shop floor.",
    perms: (p) => p.startsWith("planning.") || p === "insights.planning" || p === "inventory.use_own_jobs",
    paths: ["/planning", "/floor"],
  },
  ratecard: { label: "Rate Card", description: "Rates, time needed and materials lists.", perms: prefix("ratecard."), paths: ["/rate-card"] },
  settings: { label: "Settings", description: "Organisation, users, roles and lists.", locked: true, perms: () => false, paths: ["/settings"] },
};

/** The modules an existing site had before module switches (all of them stay on). */
export const LEGACY_MODULES: ModuleKey[] = ["crm", "customers", "quotations", "orders", "planning", "inventory", "ratecard"];

/** Is this module on? Home and Settings always are. */
export function isModuleOn(on: readonly string[] | null | undefined, key: ModuleKey): boolean {
  if (MODULES[key].locked) return true;
  return (on ?? LEGACY_MODULES).includes(key);
}

/** The module a permission belongs to, if any. */
export function moduleOfPermission(p: string): ModuleKey | null {
  return MODULE_KEYS.find((k) => MODULES[k].perms(p)) ?? null;
}

/** Takes the permissions of switched-off modules out of a person's grants. */
export function withoutOffModules<G extends Partial<Record<Permission, unknown>>>(grants: G, on: readonly string[] | null | undefined): G {
  const out = { ...grants };
  for (const p of Object.keys(out)) {
    const m = moduleOfPermission(p);
    if (m && !isModuleOn(on, m)) delete out[p as keyof G];
  }
  return out;
}

/** The module a page belongs to (most specific path first), if any. */
export function moduleOfPath(pathname: string): ModuleKey | null {
  let best: { key: ModuleKey; len: number } | null = null;
  for (const k of MODULE_KEYS) {
    for (const p of MODULES[k].paths) {
      if (p === "/") continue;
      if ((pathname === p || pathname.startsWith(`${p}/`)) && (!best || p.length > best.len)) best = { key: k, len: p.length };
    }
  }
  return best?.key ?? null;
}
