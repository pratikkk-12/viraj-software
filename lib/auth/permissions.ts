/**
 * Every permission in the app, grouped by area, with a plain description for the Roles page
 * (brief section 3.2), and the default roles (section 3.1). Pure: used by the app, the scripts
 * and the tests.
 *
 * "scoped" permissions only work on jobs, machines and items of the person's own departments
 * when their role says "Can only act on their own departments". Viewing is never scoped.
 */
export const PERMISSIONS = {
  // General
  "actions.on_behalf": { area: "General", label: "Record work on behalf of others (change \"Done by\", and \"Who's working?\" on Today)" },
  // CRM
  "crm.view": { area: "CRM", label: "See enquiries and activities" },
  "crm.edit": { area: "CRM", label: "Add and change enquiries, activities and follow-ups" },
  "crm.stages": { area: "CRM", label: "Change the pipeline stages" },
  "crm.import": { area: "CRM", label: "Import enquiries from Excel" },
  // Enquiries board (dealers)
  "crm.view_own": { area: "Enquiries", label: "See the enquiries assigned to them, and unassigned ones of their firm (which they can take)" },
  "crm.view_firm": { area: "Enquiries", label: "See every enquiry of their firms" },
  "crm.view_all": { area: "Enquiries", label: "See every enquiry, in all firms" },
  "crm.assign": { area: "Enquiries", label: "Assign enquiries to salespeople" },
  "crm.meta_settings": { area: "Enquiries", label: "Set up Meta ad leads and connector keys" },
  // Customers
  "customers.view": { area: "Customers", label: "See customers" },
  "customers.edit": { area: "Customers", label: "Add and change customers" },
  // Quotations
  "quotes.view": { area: "Quotations", label: "See quotations" },
  "quotes.edit": { area: "Quotations", label: "Create, change and send quotations" },
  "quotes.status": { area: "Quotations", label: "Mark quotations Accepted or Rejected" },
  // Orders & Billing
  "orders.view": { area: "Orders & Billing", label: "See the Orders board and tickets" },
  "orders.po": { area: "Orders & Billing", label: "Add purchase orders" },
  "orders.billing": { area: "Orders & Billing", label: "Upload invoices and billing exports" },
  "orders.payments": { area: "Orders & Billing", label: "Record payments, reminders and follow-ups" },
  "orders.cancel": { area: "Orders & Billing", label: "Cancel tickets and move them back" },
  // Planning
  "planning.view": { area: "Planning", label: "See the timeline, jobs, machines and Today" },
  "planning.book": { area: "Planning", label: "Book, move and cancel machine time; change job details", scoped: true },
  "planning.blocks": { area: "Planning", label: "Block machine time and mark breakdowns", scoped: true },
  "planning.operate": { area: "Planning", label: "Start, pause, finish and hand over jobs (Today)", scoped: true },
  "planning.machines": { area: "Planning", label: "Add and change machines, working hours and holidays", scoped: true },
  // Inventory
  "inventory.view": { area: "Inventory", label: "See stock, items, suppliers and records" },
  "inventory.receive": { area: "Inventory", label: "Receive stock", scoped: true },
  "inventory.use": { area: "Inventory", label: "Use stock for jobs and internal use", scoped: true },
  "inventory.use_own_jobs": { area: "Inventory", label: "Record materials for their own jobs only", scoped: true },
  "inventory.adjust": { area: "Inventory", label: "Adjust stock and reverse records", scoped: true },
  "inventory.count": { area: "Inventory", label: "Run stock counts", scoped: true },
  "inventory.reorder": { area: "Inventory", label: "Send orders to suppliers" },
  "inventory.items": { area: "Inventory", label: "Add and change items, categories and units" },
  "inventory.suppliers": { area: "Inventory", label: "Add and change suppliers" },
  // Firms, purchases and stock (multi-firm businesses)
  "firms.group_view": { area: "Firms", label: "See all firms together (group view)" },
  "suppliers.view": { area: "Stock", label: "See suppliers, supplier invoices and purchase records" },
  "purchases.manage": { area: "Stock", label: "Record supplier purchases (with serial numbers)" },
  "stock.receive": { area: "Stock", label: "Receive stock sent by another firm" },
  // Sales, interfirm, warranty and expenses
  "sales.create": { area: "Sales", label: "Make customer sales and deliver" },
  "sales.view": { area: "Sales", label: "See customer sales, bills and payments received (view only)" },
  "payments.receive": { area: "Sales", label: "Receive payments on bills (cash, UPI, RTGS, NEFT)" },
  "bank_accounts.manage": { area: "Settings", label: "Add, change and switch off the firms' bank accounts" },
  "terms.manage": { area: "Settings", label: "Add and change the terms printed on invoices and quotations" },
  "terms.edit_on_document": { area: "Sales", label: "Change the terms on one bill (Edit for this bill)" },
  "ewaybill.manage": { area: "Sales", label: "E-way bills: transport details, file download and e-way bill numbers" },
  "gst_lock.manage": { area: "Settings", label: "E-invoice switches and GST filed up to, per firm" },
  "einvoice.manage": { area: "Sales", label: "E-invoices: file download, result upload and IRN" },
  "gst_lock.unlock": { area: "Settings", label: "Unlock a month whose GST is filed (Owner only, with a reason)" },
  "corrections.manage": { area: "Sales", label: "Corrections: cancel bill, price cut, extra charge, stock correction, return to supplier, reverse receipt or expense" },
  "returns.create": { area: "Sales", label: "Customer returns of goods (credit note) for their firm" },
  "interfirm.pay": { area: "Interfirm", label: "Pay another firm for interfirm bills" },
  "bookings.manage": { area: "Sales", label: "Booking amounts from customers (refunds need the Owner or Accounts)" },
  "statements.customer": { area: "Sales", label: "Customer statements and the Overdue list (their firms' customers)" },
  "statements.interfirm": { area: "Interfirm", label: "Firm-to-firm statements (sees interfirm rates)" },
  "service.bill": { area: "Service", label: "Paid service bills, and Free or Customer pays on parts used" },
  "warranty.claims": { area: "Warranty", label: "Claims to the maker, makers and part costs" },
  "ewaybill.not_needed": { area: "Sales", label: "Mark a bill's e-way bill as Not needed (with a reason)" },
  "employees.manage": { area: "Employees", label: "Add and change employees (names, jobs, firms; pay needs Payroll)" },
  "payroll.view": { area: "Employees", label: "See salaries, advances and incentives of everyone" },
  "payroll.manage": { area: "Employees", label: "Pay salaries and give advances (saved as approved)" },
  "incentives.manage": { area: "Employees", label: "Points: rules, points per visit, value of 1 point, points added by hand, and Pay out points (Owner only)" },
  "incentives.view_own": { area: "Employees", label: "See their own points (My points, when linked to an employee)" },
  "service.manage": { area: "Service", label: "Add service visits, choose the service man, mark done for him" },
  "service.do": { area: "Service", label: "See their own service visits and mark them done" },
  "service.settings": { area: "Service", label: "Settings > Service: the Mark done work choices (Owner only)" },
  "crane.manage": { area: "Crane", label: "Cranes, crane jobs and money received for them" },
  "crane.view": { area: "Crane", label: "See the Crane page: income, balance due, crane expenses and net" },
  "subsidy.view": { area: "Subsidy", label: "See subsidy cases of their firms: status, documents and the money tied to each case" },
  "subsidy.manage": { area: "Subsidy", label: "Add subsidy cases, change their status and amounts, link payments and add documents" },
  "interfirm.bill": { area: "Interfirm", label: "Create, finalise and dispatch interfirm sales" },
  "warranty.view": { area: "Warranty", label: "Look up warranties" },
  "expenses.create": { area: "Expenses", label: "Add expenses" },
  "expenses.approve": { area: "Expenses", label: "Approve or reject expenses" },
  "expenses.view": { area: "Expenses", label: "See every expense of their firms (view only; salaries only with Payroll)" },
  "dashboard.view": { area: "Firm dashboard", label: "See the Firm dashboard" },
  "ca.export": { area: "Reports", label: "CA exports: Excel registers per firm and period" },
  // Rate Card
  "ratecard.view": { area: "Rate Card", label: "See the Rate Card" },
  "ratecard.rates": { area: "Rate Card", label: "Change rates and switch services on or off" },
  "ratecard.time_materials": { area: "Rate Card", label: "Change time needed and materials lists" },
  // Insights
  "insights.crm": { area: "Insights", label: "CRM Insights" },
  "insights.orders": { area: "Insights", label: "Orders and money Insights" },
  "insights.planning": { area: "Insights", label: "Planning Insights" },
  "insights.inventory": { area: "Insights", label: "Inventory Insights" },
  // Money
  "money.sale_prices": { area: "Money", label: "See sale prices: rates, quotation and ticket values, kept after materials, earnings" },
  "money.stock_costs": { area: "Money", label: "See stock costs: purchase rates, average cost, stock value" },
  /** Not shown in the role editor (see HIDDEN_PERMISSIONS): set only by the built-in Accountant role. */
  "money.accountant_costs": { area: "Money", label: "Built-in" },
  "settings.accountant_view": { area: "Settings", label: "Settings > Accountant view (Owner only)" },
  // Admin
  "settings.edit": { area: "Settings", label: "Change settings (organisation, lists, working hours)" },
  "users.manage": { area: "Settings", label: "Manage users, roles and the activity log" },
} as const satisfies Record<string, { area: string; label: string; scoped?: boolean }>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
export const isScoped = (p: Permission) => "scoped" in PERMISSIONS[p] && PERMISSIONS[p].scoped === true;
export const AREAS = [...new Set(ALL_PERMISSIONS.map((p) => PERMISSIONS[p].area))];

/** The Admin role always keeps these. */
export const ADMIN_LOCKED: Permission[] = ["users.manage", "settings.edit"];

const VIEW_ALL: Permission[] = ["crm.view", "customers.view", "quotes.view", "orders.view", "planning.view", "inventory.view", "ratecard.view"];
const INSIGHTS_ALL: Permission[] = ["insights.crm", "insights.orders", "insights.planning", "insights.inventory"];
const pick = (prefix: string) => ALL_PERMISSIONS.filter((p) => p.startsWith(prefix));
/** The dealer Enquiries permissions: not part of the lab roles' CRM. */
const DEALER_CRM: Permission[] = ["crm.view_own", "crm.view_firm", "crm.view_all", "crm.assign", "crm.meta_settings"];

/**
 * Never shown in the role editor and never given by "everything" roles (Owner, Admin, Viewer):
 * only the built-in Accountant role has it. Saving a role keeps it as it was.
 */
export const HIDDEN_PERMISSIONS: Permission[] = ["money.accountant_costs"];
const notHidden = (p: Permission) => !HIDDEN_PERMISSIONS.includes(p);

export interface DefaultRole {
  name: string;
  description: string;
  scopeOwnDepartments: boolean;
  permissions: Permission[];
}

/** Section 3.1. */
export const DEFAULT_ROLES: DefaultRole[] = [
  { name: "Admin", description: "Everything, including users, roles and settings.", scopeOwnDepartments: false, permissions: ALL_PERMISSIONS.filter((p) => p !== "inventory.use_own_jobs" && notHidden(p) && p !== "settings.accountant_view") },
  {
    name: "Manager",
    description: "Runs the work: everything except users, roles and settings.",
    scopeOwnDepartments: false,
    permissions: ["actions.on_behalf", ...pick("crm.").filter((p) => !DEALER_CRM.includes(p)), "customers.view", "customers.edit", ...pick("quotes."), ...pick("orders."), ...pick("planning."), ...pick("inventory.").filter((p) => p !== "inventory.use_own_jobs"), "suppliers.view", ...pick("ratecard."), ...INSIGHTS_ALL, "money.sale_prices", "money.stock_costs"],
  },
  {
    name: "Sales",
    description: "Enquiries, customers and quotations. Sees the Orders board and Planning.",
    scopeOwnDepartments: false,
    permissions: ["crm.view", "crm.edit", "crm.import", "customers.view", "customers.edit", "quotes.view", "quotes.edit", "quotes.status", "orders.view", "planning.view", "ratecard.view", "insights.crm", "money.sale_prices"],
  },
  {
    name: "Accounts",
    description: "Purchase orders, invoices, payments and reminders. Sees everything else.",
    scopeOwnDepartments: false,
    permissions: ["crm.view", "customers.view", "quotes.view", ...pick("orders."), "planning.view", "inventory.view", "suppliers.view", "ratecard.view", "insights.orders", "money.sale_prices", "money.stock_costs"],
  },
  {
    name: "Planner",
    description: "Plans machine time and jobs in their departments. Uses stock and sets time and materials.",
    scopeOwnDepartments: true,
    permissions: ["customers.view", "quotes.view", "orders.view", ...pick("planning."), "inventory.view", "suppliers.view", "inventory.use", "ratecard.view", "ratecard.time_materials", "insights.planning"],
  },
  {
    name: "Operator",
    description: "Today: starts, pauses and finishes jobs in their departments, and records materials for them.",
    scopeOwnDepartments: true,
    permissions: ["planning.view", "planning.operate", "inventory.use_own_jobs"],
  },
  {
    name: "Store",
    description: "Stock: receiving, use, counts, orders, items and suppliers. Sees stock values.",
    scopeOwnDepartments: false,
    permissions: ["orders.view", "planning.view", ...pick("inventory.").filter((p) => p !== "inventory.use_own_jobs"), "suppliers.view", "ratecard.view", "insights.inventory", "money.stock_costs"],
  },
  { name: "Viewer", description: "Sees everything, changes nothing.", scopeOwnDepartments: false, permissions: [...VIEW_ALL, "suppliers.view", ...INSIGHTS_ALL, "money.sale_prices", "money.stock_costs"] },
];

/**
 * Default roles for a machinery dealer with several firms (DEMO_COMPANY=viraj). Each person is
 * limited to their own firms (Users > Firms) unless they have "All firms".
 */
/** In the dealer roles, only the Owner gets these (not even Admin): the owner decides them. */
export const OWNER_ONLY: Permission[] = ["service.settings", "incentives.manage", "gst_lock.unlock", "settings.accountant_view"];


/** The Accountant (dealers): view only, with costs shown at the Owner's % (Settings > Accountant view). */
export const ACCOUNTANT_PERMISSIONS: Permission[] = [
  "firms.group_view", "inventory.view", "money.stock_costs", "money.sale_prices", "money.accountant_costs",
  "sales.view", "customers.view", "statements.customer", "expenses.view", "dashboard.view", "crane.view",
];

/** The lab's CRM screens (companies, quotations): not part of a dealer's roles (dealers use the Enquiries board). */
const LAB_CRM_ONLY: Permission[] = ["crm.view", "insights.crm"];

export const DEALER_ROLES: DefaultRole[] = [
  {
    name: "Owner",
    description: "Everything, in all firms, with the group view, costs and suppliers.",
    scopeOwnDepartments: false,
    permissions: ALL_PERMISSIONS.filter((p) => p !== "inventory.use_own_jobs" && !LAB_CRM_ONLY.includes(p) && notHidden(p)),
  },
  {
    name: "Accounts",
    description: "Supplier purchases, costs, suppliers, expense approval and the group view.",
    scopeOwnDepartments: false,
    permissions: ["firms.group_view", "suppliers.view", "purchases.manage", "stock.receive", "inventory.view", "inventory.receive", "inventory.adjust", "inventory.suppliers", "inventory.items", "insights.inventory", "customers.view", "warranty.view", "expenses.create", "expenses.approve", "dashboard.view", "money.sale_prices", "money.stock_costs", "ca.export", "payments.receive", "bank_accounts.manage", "terms.manage", "terms.edit_on_document", "ewaybill.manage", "ewaybill.not_needed", "einvoice.manage", "gst_lock.manage", "corrections.manage", "returns.create", "interfirm.pay", "bookings.manage", "statements.customer", "statements.interfirm", "service.bill", "warranty.claims", "employees.manage", "incentives.view_own", "crane.manage", "crane.view", "crm.view_all", "subsidy.view", "subsidy.manage"],
  },
  {
    name: "Salesperson",
    description: "Customer sales and expenses. Sees customers, products, available serial numbers and selling prices only.",
    scopeOwnDepartments: false,
    permissions: ["sales.create", "payments.receive", "bookings.manage", "statements.customer", "customers.view", "customers.edit", "inventory.view", "expenses.create", "warranty.view", "money.sale_prices", "incentives.view_own", "crm.view_own", "crm.edit"],
  },
  {
    name: "Branch manager",
    description: "Sales, warranty lookup and stock, without costs or suppliers.",
    scopeOwnDepartments: false,
    permissions: ["sales.create", "payments.receive", "returns.create", "bookings.manage", "statements.customer", "service.bill", "terms.edit_on_document", "ewaybill.manage", "customers.view", "customers.edit", "inventory.view", "inventory.count", "warranty.view", "expenses.create", "dashboard.view", "money.sale_prices", "service.manage", "incentives.view_own", "crane.view", "crm.view_firm", "crm.edit", "crm.assign", "crm.import", "subsidy.view"],
  },
  {
    name: "Interfirm billing",
    description: "Create, finalise and dispatch interfirm sales.",
    scopeOwnDepartments: false,
    permissions: ["interfirm.bill", "ewaybill.manage", "einvoice.manage", "statements.interfirm", "inventory.view", "money.sale_prices", "incentives.view_own"],
  },
  {
    name: "Stock receipt",
    description: "Receive stock sent by another firm (no costs, no suppliers).",
    scopeOwnDepartments: false,
    permissions: ["stock.receive", "inventory.view", "inventory.count", "incentives.view_own"],
  },
  {
    name: "CA",
    description: "The CA (read only): downloads every register for the firms in their scope, and sees purchases, costs and suppliers. Can't save, change or delete anything.",
    scopeOwnDepartments: false,
    permissions: ["ca.export", "statements.customer", "statements.interfirm", "firms.group_view", "suppliers.view", "inventory.view", "money.sale_prices", "money.stock_costs", "customers.view", "dashboard.view"],
  },
  {
    name: "Accountant",
    description: "View only: stock, products, sales and payments received, customers, statements, expenses, the Firm dashboard and crane income. Can't save, change or delete anything.",
    scopeOwnDepartments: false,
    permissions: ACCOUNTANT_PERMISSIONS,
  },
  { name: "Warranty desk", description: "Warranty lookup and service visits.", scopeOwnDepartments: false, permissions: ["warranty.view", "customers.view", "service.manage", "incentives.view_own"] },
  { name: "Service man", description: "His own service visits (with the unit's warranty), Mark done, and his own points. No prices or costs.", scopeOwnDepartments: false, permissions: ["service.do", "incentives.view_own"] },
  { name: "Admin", description: "Everything, including users, roles and settings, except what only the Owner decides.", scopeOwnDepartments: false, permissions: ALL_PERMISSIONS.filter((p) => p !== "inventory.use_own_jobs" && !OWNER_ONLY.includes(p) && !LAB_CRM_ONLY.includes(p) && notHidden(p)) },
];
