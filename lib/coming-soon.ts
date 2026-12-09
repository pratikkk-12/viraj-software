/**
 * "Coming soon" modules: shown in the sidebar and on /soon/<slug> so people can see the full plan.
 * Nothing here is a working feature and nothing touches the database.
 */
import { BookOpen, Building2, FileCheck2, FileSpreadsheet, FileText, FlaskConical, Globe, GraduationCap, HandCoins, Landmark, LayoutDashboard, Lightbulb, Receipt, RefreshCw, ShoppingCart, Truck, Undo2, Wrench, type LucideIcon } from "lucide-react";
import { isModuleOn, moduleOfPath } from "./modules";

/** The shape of the faded sketch on the module's page (grey placeholders only, no data). */
export type SketchKind = "register" | "calendar" | "approvals" | "dashboard" | "portal" | "sync" | "documents" | "batches" | "venues" | "milestones";

export interface ComingSoonModule {
  slug: string;
  name: string;
  icon: LucideIcon;
  summary: string;
  bullets: string[];
  /** Modules it will work with: live ones link to their pages; coming-soon ones to their /soon page (and show "Soon"). Links to modules that are off are hidden. */
  worksWith: { label: string; href: string }[];
  sketch: SketchKind;
}

const ORDERS = { label: "Orders & Billing", href: "/orders" };
const PLANNING = { label: "Planning", href: "/planning" };
const INVENTORY = { label: "Inventory", href: "/inventory" };
const QUOTATIONS = { label: "Quotations", href: "/quotations" };
const CRM = { label: "CRM", href: "/crm" };
const CUSTOMERS = { label: "Customers", href: "/customers" };
/** Another coming-soon module, by its slug. */
const soon = (slug: string, label: string) => ({ label, href: `/soon/${slug}` });

export const COMING_SOON: ComingSoonModule[] = [
  {
    slug: "test-reports",
    name: "Test Reports",
    icon: FlaskConical,
    summary: "Log every sample and issue NABL-ready test reports.",
    bullets: [
      "Register samples on arrival with a label and QR code",
      "Record results against the test standard (ASTM, ISO)",
      "Review and approve before release",
      "PDF report with a QR code customers can verify",
      "Track samples returned or disposed of",
    ],
    worksWith: [ORDERS, PLANNING],
    sketch: "register",
  },
  {
    slug: "maintenance",
    name: "Maintenance & Calibration",
    icon: Wrench,
    summary: "Keep every machine running and every test valid.",
    bullets: [
      "Preventive maintenance schedules",
      "Breakdown log with downtime and cause",
      "Calibration due dates with certificates",
      "Reminders before anything is overdue",
      "Spares used from Inventory",
    ],
    worksWith: [PLANNING, INVENTORY],
    sketch: "calendar",
  },
  {
    slug: "purchase",
    name: "Purchase & Approvals",
    icon: ShoppingCart,
    summary: "From reorder list to approved supplier order.",
    bullets: [
      "Turn the Reorder list into purchase orders",
      "Approval limits (e.g. above ₹50,000 to the Director)",
      "Receive stock against the PO",
      "Supplier bills and payment due dates",
    ],
    worksWith: [INVENTORY],
    sketch: "approvals",
  },
  {
    slug: "dashboard",
    name: "Management Dashboard",
    icon: LayoutDashboard,
    summary: "The whole institute on one screen.",
    bullets: [
      "Revenue by department and month",
      "Money owed and overdue",
      "Machine use and work waiting",
      "Enquiry-to-order rate",
      "One-click monthly report for the board",
    ],
    worksWith: [{ label: "All modules", href: "/" }],
    sketch: "dashboard",
  },
  {
    slug: "customer-portal",
    name: "Customer Portal",
    icon: Globe,
    summary: "Customers serve themselves, 24x7.",
    bullets: ["Accept quotations online", "Upload POs and drawings", "Track job status live", "Download test reports and invoices"],
    worksWith: [QUOTATIONS, ORDERS, PLANNING],
    sketch: "portal",
  },
  {
    slug: "tally-sync",
    name: "Tally Sync",
    icon: RefreshCw,
    summary: "No double entry between the ERP and Tally.",
    bullets: ["Invoices created in TallyPrime automatically", "Payments synced back", "Ledger mapping in Settings"],
    worksWith: [ORDERS],
    sketch: "sync",
  },
  {
    slug: "documents",
    name: "Documents & NABL",
    icon: FileCheck2,
    summary: "Audit-ready, always.",
    bullets: ["SOPs and forms with version control", "Who read and approved each document", "Audit checklists and findings", "Ready for NABL / ISO 17025 audits"],
    worksWith: [soon("test-reports", "Test Reports"), soon("maintenance", "Maintenance & Calibration")],
    sketch: "documents",
  },
  {
    slug: "training",
    name: "Training Programmes",
    icon: GraduationCap,
    summary: "Run courses from registration to certificate.",
    bullets: ["Course calendar and batches", "Online registration and fees", "QR attendance", "Certificates generated automatically"],
    worksWith: [CRM, CUSTOMERS],
    sketch: "batches",
  },
  {
    slug: "venue-booking",
    name: "Venue Booking",
    icon: Building2,
    summary: "Book the Exhibition Centre, Auditorium and Seminar Hall.",
    bullets: ["Availability calendar for each venue", "Booking requests with rates and quotation", "Advance payment and confirmation", "Uses the same booking engine as machines"],
    worksWith: [QUOTATIONS, PLANNING],
    sketch: "venues",
  },
  {
    slug: "rnd-projects",
    name: "R&D Projects",
    icon: Lightbulb,
    summary: "Track research from idea to outcome.",
    bullets: ["Projects with milestones and owners", "Budget vs spend", "Grant reporting", "Papers, patents and outcomes"],
    worksWith: [INVENTORY, PLANNING],
    sketch: "milestones",
  },
];

// ---- A machinery dealer with several firms (DEMO_COMPANY=viraj) -----------------------------------

const SALES = { label: "Sales", href: "/sales" };
const INTERFIRM = { label: "Interfirm", href: "/interfirm" };
const STOCK = { label: "Stock", href: "/inventory" };
const WARRANTY = { label: "Warranty", href: "/warranty" };
const EXPENSES = { label: "Expenses", href: "/expenses" };

export const DEALER_COMING_SOON: ComingSoonModule[] = [
  {
    slug: "subsidy",
    name: "Subsidy & MahaDBT cases",
    icon: HandCoins,
    summary: "Track Pre-Consent and subsidy invoices for every delivered unit.",
    bullets: [
      "Pre-Consent number and date",
      "Three separate statuses: subsidy request, GST invoice and handover",
      "One-year follow-up deadline",
      "One active invoice per sale item and serial number, even with requests at the same moment",
      "Reprints keep the original number",
    ],
    worksWith: [SALES, WARRANTY, soon("ca-registers", "CA registers")],
    sketch: "register",
  },
  {
    slug: "receipts-refunds",
    name: "Refunds, customer advances, interfirm settlement & bank matching",
    icon: Landmark,
    summary: "Money that isn't a plain payment on a bill, kept apart from the original sale.",
    bullets: [
      "Linked cash refund with approval and customer acknowledgement",
      "Customer advance before the bill, used against the bill later",
      "Interfirm settlement between your firms",
      "Bank statement matching against receipts",
      "“Eligibility review” status",
    ],
    worksWith: [SALES, soon("firm-accounts", "Firm accounts")],
    sketch: "approvals",
  },
  {
    slug: "firm-accounts",
    name: "Firm accounts & ledgers",
    icon: BookOpen,
    summary: "Separate books for every firm.",
    bullets: ["Receivables and payables per firm", "Interfirm settlement", "Bank and cash books", "Expense ledger", "Trial balance per firm"],
    worksWith: [INTERFIRM, EXPENSES, soon("tally-sync", "Tally sync")],
    sketch: "dashboard",
  },
  {
    slug: "corrections",
    name: "Corrections, returns & credit notes",
    icon: Undo2,
    summary: "Fix any posted document the approved way.",
    bullets: ["Linked corrections and cancellations", "Returns in transit or after receipt", "Both firms updated", "Flags for units already sold", "Full history"],
    worksWith: [INTERFIRM, SALES, STOCK],
    sketch: "documents",
  },
  {
    slug: "ca-registers",
    name: "CA registers & exports",
    icon: FileSpreadsheet,
    summary: "Everything your CA needs, by firm and GSTIN.",
    bullets: ["Subsidy GST invoice register", "CA review export", "Choice of reporting date (delivery, invoice or handover)", "Invoice-wise totals with no double counting"],
    worksWith: [soon("subsidy", "Subsidy cases"), SALES],
    sketch: "register",
  },
  {
    slug: "warranty-claims",
    name: "Warranty claims to the maker, parts used & paid service bills",
    icon: Wrench,
    summary: "After the service visit: what was used, what the maker pays back, and what the customer pays.",
    bullets: ["Claims to the maker for parts replaced under warranty", "Parts used on a visit, taken out of stock", "Paid service bills for work outside warranty", "Claim status until the maker settles"],
    worksWith: [WARRANTY, STOCK],
    sketch: "documents",
  },
  {
    slug: "ewaybill-direct",
    name: "E-way bill made straight from the app (needs a GST Suvidha Provider account)",
    icon: Truck,
    summary: "Make the e-way bill without downloading a file and uploading it on the government site.",
    bullets: ["Needs an account with a GST Suvidha Provider (GSP)", "E-way bill number and validity saved back on the bill at once", "Extend or cancel from the bill"],
    worksWith: [SALES, INTERFIRM],
    sketch: "sync",
  },
  {
    slug: "e-invoice",
    name: "E-invoice (IRN), if any firm's yearly turnover is above ₹5 crore",
    icon: FileCheck2,
    summary: "The government's invoice number (IRN) and QR code on every tax invoice, when the law needs it.",
    bullets: ["Only for a firm whose yearly turnover is above ₹5 crore (the CA confirms)", "IRN and signed QR code printed on the invoice", "Cancel within 24 hours, as the rules allow"],
    worksWith: [SALES, INTERFIRM],
    sketch: "documents",
  },
  {
    slug: "salary-slips",
    name: "Salary slips",
    icon: FileText,
    summary: "A printable slip for every salary paid.",
    bullets: ["Salary, advance taken back and points paid out on one slip", "PDF to print or send on WhatsApp", "Yearly summary per employee"],
    worksWith: [EXPENSES],
    sketch: "documents",
  },
  {
    slug: "crane-gst",
    name: "GST bill for crane hire (if the CA says it's needed)",
    icon: Receipt,
    summary: "A GST tax invoice for crane jobs, if crane hire must be billed with GST.",
    bullets: ["Only if the CA confirms crane hire needs a GST bill", "From a crane job in one tap", "Own number series"],
    worksWith: [EXPENSES],
    sketch: "register",
  },
  {
    slug: "tally-sync",
    name: "Tally sync",
    icon: RefreshCw,
    summary: "No double entry with TallyPrime.",
    bullets: ["Sales, purchases and expenses posted to each firm's Tally company", "Ledger mapping per firm"],
    worksWith: [soon("firm-accounts", "Firm accounts")],
    sketch: "sync",
  },
  {
    slug: "purchase-orders",
    name: "Purchase orders & approvals",
    icon: ShoppingCart,
    summary: "Order from suppliers with approval limits.",
    bullets: ["Reorder list to supplier purchase order", "Approval limits", "Receive against the purchase order"],
    worksWith: [STOCK],
    sketch: "approvals",
  },
];

/** Which list shows (Settings coming_soon_set): "lab" (the testing institute) or "dealer". */
export const COMING_SOON_SETS: Record<string, ComingSoonModule[]> = { lab: COMING_SOON, dealer: DEALER_COMING_SOON };
export const comingSoonFor = (set: string | null | undefined) => COMING_SOON_SETS[set ?? "lab"] ?? COMING_SOON;

/** Is this "Works with" link another coming-soon module? (It then shows the "Soon" badge.) */
export const isSoonHref = (href: string) => href.startsWith("/soon/");

export const comingSoonBySlug = (slug: string, set?: string | null) => comingSoonFor(set).find((m) => m.slug === slug);

/** "Works with" links, without the ones that go to a module that is switched off. */
export function visibleWorksWith(m: ComingSoonModule, modulesOn: readonly string[] | null | undefined) {
  return m.worksWith.filter((w) => {
    if (isSoonHref(w.href) || w.href === "/") return true;
    const mod = moduleOfPath(w.href);
    return !mod || isModuleOn(modulesOn, mod);
  });
}

/**
 * The coming-soon modules to show: this business's list, without any whose working modules are
 * all switched off (e.g. CRM-only plans when CRM is off).
 */
export function visibleComingSoon(set: string | null | undefined, modulesOn: readonly string[] | null | undefined): ComingSoonModule[] {
  return comingSoonFor(set).filter((m) => {
    const live = m.worksWith.filter((w) => !isSoonHref(w.href) && w.href !== "/");
    return !live.length || visibleWorksWith({ ...m, worksWith: live }, modulesOn).length > 0;
  });
}
