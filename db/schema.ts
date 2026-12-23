import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  DEFAULT_EMAIL_BODY_TEMPLATE,
  DEFAULT_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_WHATSAPP_TEMPLATE,
} from "../lib/reminder-templates";
import {
  DEFAULT_LEAD_EMAIL_BODY_TEMPLATE,
  DEFAULT_LEAD_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_LEAD_WHATSAPP_TEMPLATE,
} from "../lib/crm/templates";
import {
  DEFAULT_ORDER_EMAIL_BODY_TEMPLATE,
  DEFAULT_ORDER_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_ORDER_WHATSAPP_TEMPLATE,
} from "../lib/inventory/templates";
import { DEFAULT_READY_WHATSAPP_TEMPLATE } from "../lib/planning/templates";

export const categoryEnum = pgEnum("company_category", ["OEM", "TIER1", "TIER2", "MSME"]);
export const unitTypeEnum = pgEnum("unit_type", ["PER_CC", "PER_HOUR", "PER_SAMPLE", "PER_HOUR_3_SAMPLES"]);
export const customerStatusEnum = pgEnum("customer_status", ["DRAFT", "ACTIVE"]);
export const quotationStatusEnum = pgEnum("quotation_status", ["DRAFT", "SENT", "ACCEPTED", "REJECTED"]);
export const ticketStageEnum = pgEnum("ticket_stage", ["WAITING_PO", "BILLING", "PAYMENT", "PAID", "CANCELLED"]);
export const fileKindEnum = pgEnum("file_kind", ["PO", "INVOICE", "BILL", "JOB", "PHOTO", "VISIT", "CRANE", "VOICE", "SUBSIDY"]);
export const unitStatusEnum = pgEnum("unit_status", ["AVAILABLE", "RESERVED", "IN_TRANSIT", "SOLD", "LOST", "RETURNED"]);
export const saleKindEnum = pgEnum("sale_kind", ["RETAIL", "INTERFIRM"]);
export const saleStatusEnum = pgEnum("sale_status", ["DRAFT", "FINAL", "CANCELLED"]);
export const expenseStatusEnum = pgEnum("expense_status", ["PENDING", "APPROVED", "REJECTED"]);
export const paymentModeEnum = pgEnum("payment_mode", ["BANK", "UPI", "CHEQUE", "CASH"]);
export const followUpMethodEnum = pgEnum("follow_up_method", ["CALL", "WHATSAPP", "EMAIL", "VISIT", "OTHER"]);
export const exportMethodEnum = pgEnum("export_method", ["EXCEL_MANUAL", "TALLY"]);
export const crmStageTypeEnum = pgEnum("crm_stage_type", ["OPEN", "WON", "LOST"]);
export const invDocTypeEnum = pgEnum("inv_doc_type", ["IN", "OUT", "ADJ"]);
export const machineStatusEnum = pgEnum("machine_status", ["AVAILABLE", "MAINTENANCE", "BREAKDOWN", "INACTIVE"]);
export const machineBlockTypeEnum = pgEnum("machine_block_type", ["MAINTENANCE", "CALIBRATION", "BREAKDOWN", "INTERNAL", "OTHER"]);
export const jobStatusEnum = pgEnum("job_status", ["TO_PLAN", "PLANNED", "RUNNING", "ON_HOLD", "DONE", "HANDED_OVER", "CANCELLED"]);
export const jobPriorityEnum = pgEnum("job_priority", ["NORMAL", "URGENT"]);
export const invCountStatusEnum = pgEnum("inv_count_status", ["IN_PROGRESS", "COMPLETED"]);
export const crmActivityTypeEnum = pgEnum("crm_activity_type", ["CALL", "MEETING", "EMAIL", "WHATSAPP", "SITE_VISIT", "FOLLOW_UP", "VISIT_FARM", "DEMO", "SHOWROOM"]);

const money = (name: string) => numeric(name, { precision: 14, scale: 2 });
const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------
// Firms: each firm is its own legal business with its own GSTIN, stock, sales, purchases and
// number series. A single-firm business has just one (the primary firm) and never sees a picker.
// ---------------------------------------------------------------------------

/** The firm that all single-firm data belongs to (also the default for older records). */
export const DEFAULT_FIRM_ID = "00000000-0000-4000-8000-000000000001";

export const firms = pgTable(
  "firms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Short code used in numbers and labels, e.g. MB, B2. */
    code: text("code").notNull(),
    shortName: text("short_name").notNull(),
    legalName: text("legal_name").notNull(),
    ownerName: text("owner_name"),
    gstin: text("gstin"),
    /** From the GSTIN (first two digits), or chosen when the firm has no GSTIN. */
    stateCode: text("state_code").notNull().default("27"),
    address: text("address").notNull().default(""),
    /** For the e-way bill file. */
    pincode: text("pincode"),
    phone: text("phone"),
    email: text("email"),
    /** Number prefixes, e.g. B2 (sales invoice B2/2026-27/0081), B2/PUR, B2/DN, B2/EXP. */
    salesPrefix: text("sales_prefix").notNull(),
    purchasePrefix: text("purchase_prefix").notNull(),
    deliveryPrefix: text("delivery_prefix").notNull(),
    expensePrefix: text("expense_prefix").notNull(),
    logoFileId: uuid("logo_file_id").references((): AnyPgColumn => files.id),
    /** E-invoice needed for B2B bills (depends on turnover: the CA confirms). */
    einvoiceNeeded: boolean("einvoice_needed").notNull().default(false),
    /** Report e-invoices within 30 days (yearly turnover of ₹10 crore or more). */
    einvoiceReport30: boolean("einvoice_report_30").notNull().default(false),
    /** "GST filed up to" this month (yyyy-mm): nothing dated in it or before can be added, cancelled or corrected. */
    gstFiledUpTo: text("gst_filed_up_to"),
    isActive: boolean("is_active").notNull().default(true),
    /** The firm existing single-firm records were moved into. Uses the Settings stock number prefixes. */
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("firms_code_idx").on(t.code)],
);
/** A record's firm. Older single-firm records default to the primary firm. */
const firmRef = () =>
  uuid("firm_id")
    .notNull()
    .default(DEFAULT_FIRM_ID)
    .references((): AnyPgColumn => firms.id);

export const departments = pgTable("departments", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const services = pgTable(
  "services",
  {
    id: serial("id").primaryKey(),
    deptCode: text("dept_code")
      .notNull()
      .references(() => departments.code),
    name: text("name").notNull(),
    unitType: unitTypeEnum("unit_type").notNull(),
    unitLabel: text("unit_label").notNull(),
    rateMsme: money("rate_msme").notNull(),
    rateOem: money("rate_oem").notNull(),
    effectiveFrom: date("effective_from").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    /** Module 6: used only to suggest a job's time needed (setup + minutes per billing unit). */
    setupMinutes: integer("setup_minutes"),
    minutesPerUnit: numeric("minutes_per_unit", { precision: 10, scale: 2 }),
    /** Rate Card "No materials needed": the service uses no stock (e.g. a chamber test), so kept after materials is 100%. */
    noMaterialsNeeded: boolean("no_materials_needed").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("services_dept_idx").on(t.deptCode)],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyName: text("company_name").notNull(),
    category: categoryEnum("category").notNull(),
    udyamNo: text("udyam_no"),
    addressLine1: text("address_line1").notNull(),
    addressLine2: text("address_line2"),
    city: text("city").notNull(),
    state: text("state").notNull(),
    stateCode: text("state_code").notNull(),
    pincode: text("pincode").notNull(),
    gstRegistered: boolean("gst_registered").notNull().default(true),
    gstin: text("gstin"),
    pan: text("pan").notNull(),
    tan: text("tan"),
    pocName: text("poc_name").notNull(),
    pocDesignation: text("poc_designation"),
    pocPhone: text("poc_phone").notNull(),
    pocEmail: text("poc_email").notNull(),
    isMcciaMember: boolean("is_mccia_member").notNull().default(false),
    mcciaMembershipId: text("mccia_membership_id"),
    status: customerStatusEnum("status").notNull().default("DRAFT"),
    /** Days the customer gets to pay an invoice. */
    creditDays: integer("credit_days").notNull().default(30),
    /** Retail customers (dealers): Farmer or Business, with mobile and village to tell same-name people apart. */
    customerType: text("customer_type"),
    mobile: text("mobile"),
    village: text("village"),
    taluka: text("taluka"),
    district: text("district"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("customers_name_idx").on(t.companyName), index("customers_mobile_idx").on(t.mobile)],
);

export const customerDepartments = pgTable(
  "customer_departments",
  {
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    deptCode: text("dept_code")
      .notNull()
      .references(() => departments.code),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.deptCode] })],
);

export const customerServices = pgTable(
  "customer_services",
  {
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    serviceId: integer("service_id")
      .notNull()
      .references(() => services.id),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.serviceId] })],
);

/** Copy of the customer at the moment the quotation was made. */
export type CustomerSnapshot = {
  id: string;
  companyName: string;
  category: "OEM" | "TIER1" | "TIER2" | "MSME";
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  gstRegistered: boolean;
  gstin: string | null;
  pan: string;
  pocName: string;
  pocDesignation: string | null;
  pocPhone: string;
  pocEmail: string;
  isMcciaMember: boolean;
  mcciaMembershipId: string | null;
};

export const quotations = pgTable(
  "quotations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteNo: text("quote_no").notNull(),
    fy: text("fy").notNull(),
    seq: integer("seq").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    customerSnapshot: jsonb("customer_snapshot").$type<CustomerSnapshot>().notNull(),
    priceType: text("price_type").notNull(),
    memberDiscountPct: numeric("member_discount_pct", { precision: 5, scale: 2 }).notNull().default("0"),
    gstPct: numeric("gst_pct", { precision: 5, scale: 2 }).notNull().default("18"),
    subject: text("subject").notNull(),
    quoteDate: date("quote_date").notNull(),
    validUntil: date("valid_until").notNull(),
    subtotal: money("subtotal").notNull(),
    discountTotal: money("discount_total").notNull(),
    taxableValue: money("taxable_value").notNull(),
    cgst: money("cgst").notNull().default("0"),
    sgst: money("sgst").notNull().default("0"),
    igst: money("igst").notNull().default("0"),
    roundOff: money("round_off").notNull().default("0"),
    grandTotal: money("grand_total").notNull(),
    status: quotationStatusEnum("status").notNull().default("DRAFT"),
    notes: text("notes"),
    terms: text("terms").notNull(),
    /** Firms with Settings > Terms: the numbered lines as saved on this quotation (printed as a list). */
    termsLines: jsonb("terms_lines").$type<string[]>(),
    /** The CRM enquiry this quotation was made from (Module 4). */
    leadId: uuid("lead_id").references((): AnyPgColumn => leads.id),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("quotations_quote_no_idx").on(t.quoteNo),
    index("quotations_lead_idx").on(t.leadId),
    uniqueIndex("quotations_fy_seq_idx").on(t.fy, t.seq),
    index("quotations_customer_idx").on(t.customerId),
    index("quotations_date_idx").on(t.quoteDate),
  ],
);

export const quotationItems = pgTable(
  "quotation_items",
  {
    id: serial("id").primaryKey(),
    quotationId: uuid("quotation_id")
      .notNull()
      .references(() => quotations.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    serviceId: integer("service_id").references(() => services.id),
    deptCode: text("dept_code"),
    description: text("description").notNull(),
    unitType: unitTypeEnum("unit_type"),
    /** Unit text shown on the quotation, e.g. "per cc" or "per piece" for custom items. */
    unitLabel: text("unit_label").notNull(),
    hours: numeric("hours", { precision: 12, scale: 3 }),
    samples: integer("samples"),
    ccPerPart: numeric("cc_per_part", { precision: 12, scale: 3 }),
    parts: integer("parts"),
    billableQty: numeric("billable_qty", { precision: 14, scale: 3 }).notNull(),
    listRate: money("list_rate").notNull(),
    discountPct: numeric("discount_pct", { precision: 5, scale: 2 }).notNull().default("0"),
    finalRate: money("final_rate").notNull(),
    isCustomRate: boolean("is_custom_rate").notNull().default(false),
    isCustomItem: boolean("is_custom_item").notNull().default(false),
    amount: money("amount").notNull(),
    notes: text("notes"),
  },
  (t) => [index("quotation_items_quotation_idx").on(t.quotationId)],
);

/** Running quotation number per financial year. Never goes backwards, so numbers are never reused. */
export const quoteCounters = pgTable("quote_counters", {
  fy: text("fy").primaryKey(),
  lastSeq: integer("last_seq").notNull().default(0),
});

export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  orgName: text("org_name").notNull(),
  orgAddress: text("org_address").notNull(),
  orgGstin: text("org_gstin").notNull(),
  orgPhone: text("org_phone").notNull(),
  orgEmail: text("org_email").notNull(),
  logoUrl: text("logo_url"),
  /** "Show company name under the logo": off for general demos, so only the app name shows in the header. */
  showOrgName: boolean("show_org_name").notNull().default(true),
  memberDiscountPct: numeric("member_discount_pct", { precision: 5, scale: 2 }).notNull().default("10"),
  applyDiscountToNonMsme: boolean("apply_discount_to_non_msme").notNull().default(true),
  gstPct: numeric("gst_pct", { precision: 5, scale: 2 }).notNull().default("18"),
  homeStateCode: text("home_state_code").notNull().default("27"),
  quoteValidityDays: integer("quote_validity_days").notNull().default(30),
  quotePrefix: text("quote_prefix").notNull().default("ACDRI/QT"),
  defaultTerms: text("default_terms").notNull(),
  ticketPrefix: text("ticket_prefix").notNull().default("ACDRI/TK"),
  defaultCreditDays: integer("default_credit_days").notNull().default(30),
  whatsappTemplate: text("whatsapp_template").notNull().default(DEFAULT_WHATSAPP_TEMPLATE),
  emailSubjectTemplate: text("email_subject_template").notNull().default(DEFAULT_EMAIL_SUBJECT_TEMPLATE),
  emailBodyTemplate: text("email_body_template").notNull().default(DEFAULT_EMAIL_BODY_TEMPLATE),
  // Module 4: CRM
  leadPrefix: text("lead_prefix").notNull().default("ACDRI/EN"),
  leadWhatsappTemplate: text("lead_whatsapp_template").notNull().default(DEFAULT_LEAD_WHATSAPP_TEMPLATE),
  leadEmailSubjectTemplate: text("lead_email_subject_template").notNull().default(DEFAULT_LEAD_EMAIL_SUBJECT_TEMPLATE),
  leadEmailBodyTemplate: text("lead_email_body_template").notNull().default(DEFAULT_LEAD_EMAIL_BODY_TEMPLATE),
  /** Stage an enquiry moves to when a quotation is created from it. Empty = don't move. */
  quoteCreatedMoveToStageId: uuid("quote_created_move_to_stage_id"),
  // Module 5: Inventory
  invInPrefix: text("inv_in_prefix").notNull().default("ACDRI/IN"),
  invOutPrefix: text("inv_out_prefix").notNull().default("ACDRI/OUT"),
  invAdjPrefix: text("inv_adj_prefix").notNull().default("ACDRI/ADJ"),
  invItemPrefix: text("inv_item_prefix").notNull().default("ITM"),
  invExpiryWarningDays: integer("inv_expiry_warning_days").notNull().default(30),
  invAvgUseDays: integer("inv_avg_use_days").notNull().default(90),
  invSafetyDays: integer("inv_safety_days").notNull().default(7),
  /** Used when an item has no lead time of its own (and none for its supplier). */
  invDefaultLeadTimeDays: integer("inv_default_lead_time_days").notNull().default(14),
  invPriceRiseAlertPct: integer("inv_price_rise_alert_pct").notNull().default(10),
  invMaterialShareAlertPct: integer("inv_material_share_alert_pct").notNull().default(40),
  invOrderWhatsappTemplate: text("inv_order_whatsapp_template").notNull().default(DEFAULT_ORDER_WHATSAPP_TEMPLATE),
  invOrderEmailSubjectTemplate: text("inv_order_email_subject_template").notNull().default(DEFAULT_ORDER_EMAIL_SUBJECT_TEMPLATE),
  invOrderEmailBodyTemplate: text("inv_order_email_body_template").notNull().default(DEFAULT_ORDER_EMAIL_BODY_TEMPLATE),
  // Module 6: Planning (working hours, India time)
  /** ISO weekdays that are working days: 1 = Monday ... 7 = Sunday. */
  workingDays: integer("working_days").array().notNull().default(sql`'{1,2,3,4,5,6}'::integer[]`),
  shiftStart: text("shift_start").notNull().default("09:00"),
  shiftEnd: text("shift_end").notNull().default("18:00"),
  breakStart: text("break_start").default("13:00"),
  breakEnd: text("break_end").default("13:30"),
  tentativeHoldDays: integer("tentative_hold_days").notNull().default(7),
  overrunWarningPct: integer("overrun_warning_pct").notNull().default(50),
  /** Records kept (Module 7): Activity log entries and sign-in attempts older than these are cleaned up each night. */
  activityKeepMonths: integer("activity_keep_months").notNull().default(24),
  signInKeepDays: integer("sign_in_keep_days").notNull().default(90),
  actualVsQuotedAlertPct: integer("actual_vs_quoted_alert_pct").notNull().default(10),
  /** "Machines one person can run at once" (day-and-night machines don't count). Each person can have their own. */
  maxMachinesPerPerson: integer("max_machines_per_person").notNull().default(4),
  readyWhatsappTemplate: text("ready_whatsapp_template").notNull().default(DEFAULT_READY_WHATSAPP_TEMPLATE),
  /** Settings > Modules: the modules that are switched on (Home and Settings always are). */
  modulesOn: text("modules_on")
    .array()
    .notNull()
    .default(sql`'{crm,customers,quotations,orders,planning,inventory,ratecard}'::text[]`),
  /** Which "Coming soon" list shows: "lab" (testing institute) or "dealer" (machinery dealer). */
  comingSoonSet: text("coming_soon_set").notNull().default("lab"),
  /** Settings > E-way bill: needed above this goods value between states (paise), and each state's own limit within it. */
  ewbInterStatePaise: bigint("ewb_inter_state_paise", { mode: "number" }).notNull().default(50_000_00),
  ewbStateLimits: jsonb("ewb_state_limits").$type<Record<string, number>>().notNull().default({ "27": 1_00_000_00 }),
  /** Settings > Incentives: what a service man earns for each completed service visit (paise). */
  /** Legacy (before points): not used any more. */
  serviceVisitIncentivePaise: bigint("service_visit_incentive_paise", { mode: "number" }).notNull().default(250_00),
  /** Points for each completed service visit, by visit type (missing = 250). Owner only. */
  visitPoints: jsonb("visit_points").$type<Record<string, number>>().notNull().default({}),
  /** "Value of 1 point" in paise: only suggests the rupees when paying out points. */
  pointValuePaise: integer("point_value_paise").notNull().default(100),
  /** Settings > Accountant view (Owner only): % added to costs in the Accountant's login. Real costs are never changed. */
  accountantCostPct: numeric("accountant_cost_pct", { precision: 5, scale: 2 }).notNull().default("10"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .default(sql`now()`)
    .$onUpdate(() => new Date()),
});

/** Every change to the Accountant view %: who, when, old and new (shown only to the Owner). */
export const accountantViewChanges = pgTable("accountant_view_changes", {
  id: serial("id").primaryKey(),
  oldPct: numeric("old_pct", { precision: 5, scale: 2 }).notNull(),
  newPct: numeric("new_pct", { precision: 5, scale: 2 }).notNull(),
  byUserId: text("by_user_id"),
  byName: text("by_name").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Module 3: Orders & Billing
// ---------------------------------------------------------------------------

/** What a ticket was opened for, copied from the quotation line at that moment. */
export type TicketSnapshot = {
  quoteNo: string;
  companyName: string;
  deptCode: string | null;
  description: string;
  notes: string | null;
  quantityText: string;
  billableQty: string;
  unitLabel: string;
  listRate: string;
  finalRate: string;
  discountPct: string;
  isCustomRate: boolean;
  isCustomItem: boolean;
  intraState: boolean;
  gstPct: string;
  /** Share of the quotation's round off (only ever on the last ticket). */
  roundOff: string;
};

/** Running ticket number per financial year. Never goes backwards, so numbers are never reused. */
export const ticketCounters = pgTable("ticket_counters", {
  fy: text("fy").primaryKey(),
  lastSeq: integer("last_seq").notNull().default(0),
});

export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: fileKindEnum("kind").notNull(),
  blobPath: text("blob_path").notNull(),
  fileName: text("file_name").notNull(),
  size: integer("size").notNull(),
  mime: text("mime").notNull(),
  /** Who uploaded it (app user), when known. */
  uploadedBy: uuid("uploaded_by"),
  /** The record it was uploaded for, when the upload is tied to one (service visit photos and voice notes). */
  refId: uuid("ref_id"),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    poNumber: text("po_number").notNull(),
    poDate: date("po_date").notNull(),
    poAmount: money("po_amount").notNull(),
    fileId: uuid("file_id").references(() => files.id),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("purchase_orders_customer_po_idx").on(t.customerId, t.poNumber)],
);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    invoiceNumber: text("invoice_number").notNull(),
    invoiceDate: date("invoice_date").notNull(),
    /** Invoice amount including GST. */
    amount: money("amount").notNull(),
    creditDays: integer("credit_days").notNull(),
    dueDate: date("due_date").notNull(),
    fileId: uuid("file_id").references(() => files.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("invoices_number_idx").on(t.invoiceNumber), index("invoices_customer_idx").on(t.customerId)],
);

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketNo: text("ticket_no").notNull(),
    fy: text("fy").notNull(),
    seq: integer("seq").notNull(),
    quotationId: uuid("quotation_id")
      .notNull()
      .references(() => quotations.id),
    quotationItemId: integer("quotation_item_id")
      .notNull()
      .references(() => quotationItems.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    snapshot: jsonb("snapshot").$type<TicketSnapshot>().notNull(),
    listAmount: money("list_amount").notNull(),
    discountAmount: money("discount_amount").notNull(),
    taxableValue: money("taxable_value").notNull(),
    cgst: money("cgst").notNull().default("0"),
    sgst: money("sgst").notNull().default("0"),
    igst: money("igst").notNull().default("0"),
    totalAmount: money("total_amount").notNull(),
    stage: ticketStageEnum("stage").notNull().default("WAITING_PO"),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    poId: uuid("po_id").references(() => purchaseOrders.id),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    cancelReason: text("cancel_reason"),
    /** True when cancelled because the quotation stopped being Accepted (re-accepting reopens it). */
    autoCancelled: boolean("auto_cancelled").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("tickets_ticket_no_idx").on(t.ticketNo),
    uniqueIndex("tickets_fy_seq_idx").on(t.fy, t.seq),
    uniqueIndex("tickets_quotation_item_idx").on(t.quotationItemId),
    index("tickets_stage_idx").on(t.stage),
    index("tickets_customer_idx").on(t.customerId),
    index("tickets_quotation_idx").on(t.quotationId),
    index("tickets_invoice_idx").on(t.invoiceId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    amount: money("amount").notNull(),
    tdsAmount: money("tds_amount").notNull().default("0"),
    paidOn: date("paid_on").notNull(),
    mode: paymentModeEnum("mode").notNull(),
    reference: text("reference"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("payments_invoice_idx").on(t.invoiceId)],
);

export const followUps = pgTable(
  "follow_ups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    method: followUpMethodEnum("method").notNull(),
    note: text("note").notNull(),
    promisedDate: date("promised_date"),
    nextFollowUpDate: date("next_follow_up_date"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("follow_ups_invoice_idx").on(t.invoiceId)],
);

export const ticketEvents = pgTable(
  "ticket_events",
  {
    id: serial("id").primaryKey(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    message: text("message").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>(),
    createdBy: text("created_by").notNull().default("Demo User"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ticket_events_ticket_idx").on(t.ticketId, t.createdAt)],
);

export const billingExports = pgTable("billing_exports", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketIds: jsonb("ticket_ids").$type<string[]>().notNull(),
  method: exportMethodEnum("method").notNull(),
  status: text("status").notNull().default("DONE"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Module 4: CRM (enquiries pipeline)
// ---------------------------------------------------------------------------

export const crmStages = pgTable(
  "crm_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** One of the preset colour keys in lib/crm/stages.ts, e.g. "blue". */
    color: text("color").notNull().default("grey"),
    sortOrder: integer("sort_order").notNull().default(0),
    type: crmStageTypeEnum("type").notNull().default("OPEN"),
    probability: integer("probability").notNull().default(10),
    isFolded: boolean("is_folded").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("crm_stages_sort_idx").on(t.sortOrder)],
);

/** Who changed the pipeline stages, what and when. */
export const crmStageChanges = pgTable("crm_stage_changes", {
  id: serial("id").primaryKey(),
  action: text("action").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>(),
  createdBy: text("created_by").notNull().default("Demo User"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const crmSources = pgTable("crm_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const crmLostReasons = pgTable("crm_lost_reasons", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const crmTags = pgTable("crm_tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

/** People enquiries can be assigned to. Names only, not sign-in accounts. */
export const teamMembers = pgTable("team_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

/** Running enquiry number per financial year. Never goes backwards, so numbers are never reused. */
export const leadCounters = pgTable("lead_counters", {
  fy: text("fy").primaryKey(),
  lastSeq: integer("last_seq").notNull().default(0),
});

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    leadNo: text("lead_no").notNull(),
    fy: text("fy").notNull(),
    seq: integer("seq").notNull(),
    title: text("title").notNull(),
    customerId: uuid("customer_id").references(() => customers.id),
    companyName: text("company_name").notNull(),
    contactName: text("contact_name").notNull(),
    designation: text("designation"),
    phone: text("phone"),
    email: text("email"),
    city: text("city"),
    category: categoryEnum("category"),
    isMcciaMember: boolean("is_mccia_member"),
    mcciaMembershipId: text("mccia_membership_id"),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => crmSources.id),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => crmStages.id),
    priority: integer("priority").notNull().default(0),
    /** Expected value in paise. */
    expectedValue: bigint("expected_value", { mode: "number" }),
    expectedCloseDate: date("expected_close_date"),
    assignedTo: uuid("assigned_to").references(() => teamMembers.id),
    notes: text("notes"),
    lostReasonId: uuid("lost_reason_id").references(() => crmLostReasons.id),
    lostNote: text("lost_note"),
    wonAt: timestamp("won_at", { withTimezone: true }),
    lostAt: timestamp("lost_at", { withTimezone: true }),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    // Dealers (Enquiries board): the farmer, where they live, what they want, which firm, follow-up.
    /** The firm the enquiry belongs to (follows the firm picker). Empty on lab enquiries. */
    firmId: uuid("firm_id").references((): AnyPgColumn => firms.id),
    /** 10 digits (the main key, checked against customers and open enquiries). */
    mobile: text("mobile"),
    village: text("village"),
    taluka: text("taluka"),
    district: text("district"),
    /** What they want in their own words, e.g. "7 ft rotavator, second hand OK". */
    interestedText: text("interested_text"),
    nextFollowUp: date("next_follow_up"),
    /** The customer sale it was won with ("Make the sale"). */
    saleId: uuid("sale_id").references((): AnyPgColumn => sales.id),
    /** The mobile isn't a valid Indian mobile ("Check number"). */
    checkNumber: boolean("check_number").notNull().default(false),
    /** A Meta lead from a form with no firm set yet ("Needs a firm"). */
    needsFirm: boolean("needs_firm").notNull().default(false),
    // Meta ad leads (only these fields are kept; the raw message is not stored).
    metaLeadId: text("meta_lead_id"),
    metaFormId: text("meta_form_id"),
    metaFormName: text("meta_form_name"),
    metaCampaign: text("meta_campaign"),
    metaAd: text("meta_ad"),
    metaCreatedAt: timestamp("meta_created_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("leads_meta_lead_idx").on(t.metaLeadId),
    index("leads_mobile_idx").on(t.mobile),
    index("leads_firm_idx").on(t.firmId, t.stageId),
    uniqueIndex("leads_lead_no_idx").on(t.leadNo),
    // Dealers number enquiries per firm (MB/EN/26-27/0001); the lab has no firm on its enquiries.
    uniqueIndex("leads_firm_fy_seq_idx").on(t.firmId, t.fy, t.seq),
    index("leads_stage_idx").on(t.stageId),
    index("leads_customer_idx").on(t.customerId),
    index("leads_assigned_idx").on(t.assignedTo),
  ],
);

/** Products an enquiry is interested in (dealers). */
export const leadProducts = pgTable(
  "lead_products",
  {
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references((): AnyPgColumn => invItems.id),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.itemId] })],
);

/**
 * Meta (Facebook and Instagram) lead forms seen so far, with the Owner's settings: which firm,
 * turn-by-turn assignment, and where each question's answer goes.
 */
export const metaForms = pgTable("meta_forms", {
  formId: text("form_id").primaryKey(),
  name: text("name").notNull(),
  firmId: uuid("firm_id").references((): AnyPgColumn => firms.id),
  turnByTurn: boolean("turn_by_turn").notNull().default(false),
  /** Whose turn is next (index into the firm's salespeople, in name order). */
  nextTurn: integer("next_turn").notNull().default(0),
  /** Question -> "village" | "taluka" | "district" | "interested" | "notes". */
  mapping: jsonb("mapping").$type<Record<string, string>>().notNull().default({}),
  /** Questions seen on this form (so the Owner can map them). */
  questions: text("questions").array().notNull().default(sql`'{}'::text[]`),
  lastLeadAt: timestamp("last_lead_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Every Meta lead ID we have heard of, from any way in. "Waiting": known but not fetched yet (the
 * reason is kept); "Done": its enquiry exists. The ID is unique, so retries from Meta are harmless.
 */
export const metaLeads = pgTable(
  "meta_leads",
  {
    leadgenId: text("leadgen_id").primaryKey(),
    status: text("status").notNull().default("WAITING"),
    /** webhook | inbound | import | catchup */
    via: text("via").notNull(),
    formId: text("form_id"),
    leadId: uuid("lead_id").references(() => leads.id),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [index("meta_leads_status_idx").on(t.status, t.receivedAt)],
);

/** Keys for connector tools (Pabbly, Make, Zapier) that send leads in. Only a hash is stored. */
export const leadSourceKeys = pgTable("lead_source_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  /** The first characters, to tell keys apart on screen. */
  hint: text("hint").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  /** Calls in the current minute (the limit on calls per minute). */
  windowStart: timestamp("window_start", { withTimezone: true }),
  windowCount: integer("window_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const leadDepartments = pgTable(
  "lead_departments",
  {
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    deptCode: text("dept_code")
      .notNull()
      .references(() => departments.code),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.deptCode] })],
);

export const leadServices = pgTable(
  "lead_services",
  {
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    serviceId: integer("service_id")
      .notNull()
      .references(() => services.id),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.serviceId] })],
);

export const leadTags = pgTable(
  "lead_tags",
  {
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => crmTags.id),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.tagId] })],
);

export const crmActivities = pgTable(
  "crm_activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    type: crmActivityTypeEnum("type").notNull(),
    dueDate: date("due_date").notNull(),
    dueTime: time("due_time"),
    note: text("note"),
    assignedTo: uuid("assigned_to").references(() => teamMembers.id),
    doneAt: timestamp("done_at", { withTimezone: true }),
    outcome: text("outcome"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("crm_activities_lead_idx").on(t.leadId), index("crm_activities_due_idx").on(t.dueDate)],
);

export const leadEvents = pgTable(
  "lead_events",
  {
    id: serial("id").primaryKey(),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    message: text("message").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>(),
    createdBy: text("created_by").notNull().default("Demo User"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("lead_events_lead_idx").on(t.leadId, t.createdAt)],
);

// ---------------------------------------------------------------------------
// Module 5: Inventory
// Quantities numeric(14,3); unit costs numeric(14,4) in rupees; values integer paise.
// ---------------------------------------------------------------------------

const qty = (name: string) => numeric(name, { precision: 14, scale: 3 });
const rate = (name: string) => numeric(name, { precision: 14, scale: 4 });
const listTable = (name: string) =>
  pgTable(name, {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
  });

export const invCategories = listTable("inv_categories");
export const invUnits = listTable("inv_units");
export const invPurposes = listTable("inv_purposes");
export const invAdjustReasons = listTable("inv_adjust_reasons");

/** Running numbers: "IN:2026-27", "OUT:2026-27", "ADJ:2026-27", "ITEM", "COUNT". Never go backwards. */
export const invCounters = pgTable("inv_counters", {
  key: text("key").primaryKey(),
  lastSeq: integer("last_seq").notNull().default(0),
});

export const invSuppliers = pgTable(
  "inv_suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    phone: text("phone"),
    email: text("email"),
    gstin: text("gstin"),
    address: text("address"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("inv_suppliers_name_idx").on(t.name)],
);

export const invItems = pgTable(
  "inv_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => invCategories.id),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => invUnits.id),
    packName: text("pack_name"),
    packSize: qty("pack_size"),
    reorderLevel: qty("reorder_level").notNull().default("0"),
    reorderQty: qty("reorder_qty").notNull().default("0"),
    leadTimeDays: integer("lead_time_days"),
    preferredSupplierId: uuid("preferred_supplier_id").references(() => invSuppliers.id),
    storagePlace: text("storage_place"),
    trackBatches: boolean("track_batches").notNull().default(false),
    hsnCode: text("hsn_code"),
    /** The GST unit code the e-way bill site uses (NOS, LTR, SET...). */
    gstUnit: text("gst_unit"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    // Products (dealers): model, GST rate, serial numbers, selling price, image and warranty.
    model: text("model"),
    /** GST rate for this product, e.g. 12. Empty = the Settings rate. */
    gstPct: numeric("gst_pct", { precision: 5, scale: 2 }),
    /** One serial number per unit (each unit is tracked on its own); otherwise quantity-based. */
    hasSerials: boolean("has_serials").notNull().default(false),
    /** Default selling price before GST, in paise. Sales staff may see it. */
    sellingPricePaise: bigint("selling_price_paise", { mode: "number" }),
    imageFileId: uuid("image_file_id").references((): AnyPgColumn => files.id),
    /** Warranty by part: copied onto every unit when it is sold (later changes never touch saved warranties). */
    warrantyTemplate: jsonb("warranty_template").$type<WarrantyPart[]>(),
    /** When the warranty starts: "DELIVERY" (from the delivery date). */
    warrantyStart: text("warranty_start").notNull().default("DELIVERY"),
    /** Kept up to date in the same transaction as every movement (fast reads). */
    qtyOnHand: qty("qty_on_hand").notNull().default("0"),
    avgCost: rate("avg_cost").notNull().default("0"),
    lastPurchaseRate: rate("last_purchase_rate"),
    orderedOn: date("ordered_on"),
    orderedSupplierId: uuid("ordered_supplier_id").references(() => invSuppliers.id),
    ...timestamps,
  },
  (t) => [uniqueIndex("inv_items_code_idx").on(t.code), index("inv_items_name_idx").on(t.name)],
);

/**
 * Stock of an item in one firm: Available (on the shelf), In transit (sent by another firm, not yet
 * received) and the firm's own average cost. Kept up to date in the same transaction as every
 * movement. inv_items.qty_on_hand / avg_cost hold the group total and its average.
 */
export const invStock = pgTable(
  "inv_stock",
  {
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    qtyOnHand: qty("qty_on_hand").notNull().default("0"),
    qtyInTransit: qty("qty_in_transit").notNull().default("0"),
    avgCost: rate("avg_cost").notNull().default("0"),
  },
  (t) => [primaryKey({ columns: [t.firmId, t.itemId] })],
);

export const invItemDepartments = pgTable(
  "inv_item_departments",
  {
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id, { onDelete: "cascade" }),
    deptCode: text("dept_code")
      .notNull()
      .references(() => departments.code),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.deptCode] })],
);

export const invSupplierItems = pgTable(
  "inv_supplier_items",
  {
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => invSuppliers.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    lastRate: rate("last_rate"),
    lastRateDate: date("last_rate_date"),
    leadTimeDays: integer("lead_time_days"),
  },
  (t) => [primaryKey({ columns: [t.supplierId, t.itemId] })],
);

export const invBatches = pgTable(
  "inv_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    firmId: firmRef(),
    batchNo: text("batch_no").notNull(),
    expiryDate: date("expiry_date"),
    qtyOnHand: qty("qty_on_hand").notNull().default("0"),
    receivedOn: date("received_on").notNull(),
  },
  (t) => [uniqueIndex("inv_batches_firm_item_batch_idx").on(t.firmId, t.itemId, t.batchNo), index("inv_batches_expiry_idx").on(t.expiryDate)],
);

export const invDocuments = pgTable(
  "inv_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: firmRef(),
    docNo: text("doc_no").notNull(),
    fy: text("fy").notNull(),
    seq: integer("seq").notNull(),
    type: invDocTypeEnum("type").notNull(),
    docDate: date("doc_date").notNull(),
    supplierId: uuid("supplier_id").references(() => invSuppliers.id),
    supplierBillNo: text("supplier_bill_no"),
    supplierBillDate: date("supplier_bill_date"),
    fileId: uuid("file_id").references(() => files.id),
    ticketId: uuid("ticket_id").references(() => tickets.id),
    purposeId: uuid("purpose_id").references(() => invPurposes.id),
    reversesDocId: uuid("reverses_doc_id").references((): AnyPgColumn => invDocuments.id),
    reversedByDocId: uuid("reversed_by_doc_id").references((): AnyPgColumn => invDocuments.id),
    doneBy: uuid("done_by").references(() => teamMembers.id),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("inv_documents_no_idx").on(t.docNo),
    index("inv_documents_firm_type_fy_seq_idx").on(t.firmId, t.type, t.fy, t.seq),
    index("inv_documents_firm_idx").on(t.firmId, t.docDate),
    index("inv_documents_date_idx").on(t.docDate),
    index("inv_documents_ticket_idx").on(t.ticketId),
    index("inv_documents_supplier_idx").on(t.supplierId),
  ],
);

export const invMovements = pgTable(
  "inv_movements",
  {
    id: serial("id").primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => invDocuments.id),
    firmId: firmRef(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    batchId: uuid("batch_id").references(() => invBatches.id),
    qtyIn: qty("qty_in").notNull().default("0"),
    qtyOut: qty("qty_out").notNull().default("0"),
    unitCost: rate("unit_cost").notNull(),
    /** Value in paise (positive), saved at the moment of the movement so job costs never change later. */
    value: bigint("value", { mode: "number" }).notNull(),
    reasonId: uuid("reason_id").references(() => invAdjustReasons.id),
    /** Opening stock (Adjust stock > Opening stock): shown as "Opening stock" in history. */
    isOpening: boolean("is_opening").notNull().default(false),
    note: text("note"),
    /** The item's stock right after this movement (the running balance). */
    balanceAfter: qty("balance_after").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("inv_movements_item_idx").on(t.itemId, t.id), index("inv_movements_document_idx").on(t.documentId), index("inv_movements_firm_item_idx").on(t.firmId, t.itemId, t.id)],
);

/** Materials list of a rate-card service: how much of an item per billing unit (suggestions only). */
export const invServiceMaterials = pgTable(
  "inv_service_materials",
  {
    serviceId: integer("service_id")
      .notNull()
      .references(() => services.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    qtyPerUnit: rate("qty_per_unit").notNull(),
  },
  (t) => [primaryKey({ columns: [t.serviceId, t.itemId] })],
);

export const invCounts = pgTable("inv_counts", {
  id: uuid("id").primaryKey().defaultRandom(),
  firmId: firmRef(),
  countNo: text("count_no").notNull(),
  status: invCountStatusEnum("status").notNull().default("IN_PROGRESS"),
  filter: jsonb("filter").$type<Record<string, unknown>>(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  adjustmentDocId: uuid("adjustment_doc_id").references(() => invDocuments.id),
  doneBy: uuid("done_by").references(() => teamMembers.id),
});

export const invCountLines = pgTable(
  "inv_count_lines",
  {
    id: serial("id").primaryKey(),
    countId: uuid("count_id")
      .notNull()
      .references(() => invCounts.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    batchId: uuid("batch_id").references(() => invBatches.id),
    systemQty: qty("system_qty").notNull(),
    countedQty: qty("counted_qty"),
    countedAt: timestamp("counted_at", { withTimezone: true }),
  },
  (t) => [index("inv_count_lines_count_idx").on(t.countId)],
);

/** Stock count by scanning: every unit scanned on the shelf (once per count). */
export const invCountScans = pgTable(
  "inv_count_scans",
  {
    id: serial("id").primaryKey(),
    countId: uuid("count_id")
      .notNull()
      .references(() => invCounts.id, { onDelete: "cascade" }),
    serialNo: text("serial_no").notNull(),
    /** Empty when no unit has this serial number. */
    unitId: uuid("unit_id").references((): AnyPgColumn => serialUnits.id),
    byName: text("by_name"),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("inv_count_scans_count_serial_idx").on(t.countId, t.serialNo)],
);

export const invReorderSends = pgTable("inv_reorder_sends", {
  id: uuid("id").primaryKey().defaultRandom(),
  supplierId: uuid("supplier_id").references(() => invSuppliers.id),
  items: jsonb("items").$type<{ itemId: string; name: string; qty: string; unit: string }[]>().notNull(),
  method: text("method").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  doneBy: uuid("done_by").references(() => teamMembers.id),
});

// ---------------------------------------------------------------------------
// Module 6: Planning (machines, jobs, bookings)
// ---------------------------------------------------------------------------

export const machines = pgTable(
  "machines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    deptCode: text("dept_code")
      .notNull()
      .references(() => departments.code),
    location: text("location"),
    makeModel: text("make_model"),
    keySpecs: text("key_specs"),
    testStandards: text("test_standards"),
    nablAccredited: boolean("nabl_accredited").notNull().default(false),
    status: machineStatusEnum("status").notNull().default("AVAILABLE"),
    /** "Jobs at the same time". */
    parallelJobs: integer("parallel_jobs").notNull().default(1),
    /** "Runs day and night": ignores working hours and holidays. */
    runsNonstop: boolean("runs_nonstop").notNull().default(false),
    /** "Needs the operator to stay at the machine": while a job runs on it, that person can't run anything else. */
    operatorMustStay: boolean("operator_must_stay").notNull().default(false),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("machines_code_idx").on(t.code), index("machines_dept_idx").on(t.deptCode)],
);

export const machineServices = pgTable(
  "machine_services",
  {
    machineId: uuid("machine_id")
      .notNull()
      .references(() => machines.id, { onDelete: "cascade" }),
    serviceId: integer("service_id")
      .notNull()
      .references(() => services.id),
  },
  (t) => [primaryKey({ columns: [t.machineId, t.serviceId] })],
);

export const machineBlocks = pgTable(
  "machine_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    machineId: uuid("machine_id")
      .notNull()
      .references(() => machines.id, { onDelete: "cascade" }),
    type: machineBlockTypeEnum("type").notNull(),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    note: text("note"),
    invDocumentId: uuid("inv_document_id").references(() => invDocuments.id),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("machine_blocks_machine_idx").on(t.machineId, t.startAt)],
);

export const holidays = pgTable("holidays", {
  id: serial("id").primaryKey(),
  date: date("date").notNull().unique(),
  name: text("name").notNull(),
});

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .unique()
      .references(() => tickets.id),
    status: jobStatusEnum("status").notNull().default("TO_PLAN"),
    hoursNeeded: numeric("hours_needed", { precision: 10, scale: 2 }),
    promisedDate: date("promised_date"),
    priority: jobPriorityEnum("priority").notNull().default("NORMAL"),
    operatorId: uuid("operator_id").references(() => teamMembers.id),
    instructions: text("instructions"),
    holdReason: text("hold_reason"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneNote: text("done_note"),
    qtyDone: text("qty_done"),
    handedOverAt: date("handed_over_at"),
    handedOverTo: text("handed_over_to"),
    /** Backfill: the ticket was already in Billing or Payment follow-up. "Check if work is done" until it is marked done. */
    checkWorkDone: boolean("check_work_done").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("jobs_status_idx").on(t.status)],
);

export const jobFiles = pgTable(
  "job_files",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.fileId] })],
);

export const jobBookings = pgTable(
  "job_bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id),
    machineId: uuid("machine_id")
      .notNull()
      .references(() => machines.id),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    /** Working hours booked (the end is worked out over working hours, or non-stop). */
    hours: numeric("hours", { precision: 10, scale: 2 }).notNull(),
    operatorId: uuid("operator_id").references(() => teamMembers.id),
    isTentative: boolean("is_tentative").notNull().default(false),
    holdUntil: date("hold_until"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [index("job_bookings_machine_idx").on(t.machineId, t.startAt), index("job_bookings_job_idx").on(t.jobId)],
);

export const jobTimeLogs = pgTable(
  "job_time_logs",
  {
    id: serial("id").primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id),
    bookingId: uuid("booking_id").references(() => jobBookings.id),
    machineId: uuid("machine_id").references(() => machines.id),
    operatorId: uuid("operator_id").references(() => teamMembers.id),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** Why the running period ended with a pause (empty when it ended with Done). */
    pauseReason: text("pause_reason"),
  },
  (t) => [index("job_time_logs_job_idx").on(t.jobId)],
);

export const jobEvents = pgTable(
  "job_events",
  {
    id: serial("id").primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id),
    type: text("type").notNull(),
    message: text("message").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_events_job_idx").on(t.jobId, t.createdAt)],
);

export type Machine = typeof machines.$inferSelect;
export type MachineStatus = (typeof machineStatusEnum.enumValues)[number];
export type MachineBlockType = (typeof machineBlockTypeEnum.enumValues)[number];
export type Job = typeof jobs.$inferSelect;
export type JobStatus = (typeof jobStatusEnum.enumValues)[number];
export type JobBooking = typeof jobBookings.$inferSelect;

export type InvItem = typeof invItems.$inferSelect;
export type Firm = typeof firms.$inferSelect;
export type InvSupplier = typeof invSuppliers.$inferSelect;
export type InvBatch = typeof invBatches.$inferSelect;
export type InvDocument = typeof invDocuments.$inferSelect;
export type InvMovement = typeof invMovements.$inferSelect;
export type InvDocType = (typeof invDocTypeEnum.enumValues)[number];

export type Department = typeof departments.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Quotation = typeof quotations.$inferSelect;
export type QuotationItem = typeof quotationItems.$inferSelect;
export type Settings = typeof settings.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
export type TicketStage = (typeof ticketStageEnum.enumValues)[number];
export type PurchaseOrder = typeof purchaseOrders.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type FollowUp = typeof followUps.$inferSelect;
export type FileRow = typeof files.$inferSelect;
export type TicketEvent = typeof ticketEvents.$inferSelect;
export type CrmStage = typeof crmStages.$inferSelect;
export type CrmStageType = (typeof crmStageTypeEnum.enumValues)[number];
export type CrmActivityType = (typeof crmActivityTypeEnum.enumValues)[number];
export type Lead = typeof leads.$inferSelect;
export type CrmActivity = typeof crmActivities.$inferSelect;
export type LeadEvent = typeof leadEvents.$inferSelect;
export type TeamMember = typeof teamMembers.$inferSelect;

// ---------------------------------------------------------------------------
// Dealers: serial units, purchases, sales (retail and interfirm), shipments, warranties,
// payments and expenses. Money is whole paise (bigint); quantities numeric(14,3).
// ---------------------------------------------------------------------------

export interface WarrantyPart {
  part: string;
  months: number;
  covers: string;
  excludes: string;
}

/** A warranty part on a sold unit, with its own dates (saved at the sale, never recalculated). */
export interface SavedWarrantyPart extends WarrantyPart {
  startDate: string;
  /** The last day covered. */
  endDate: string;
}

const paise = (name: string) => bigint(name, { mode: "number" });
const tradeTotals = {
  intraState: boolean("intra_state").notNull().default(true),
  taxablePaise: paise("taxable_paise").notNull().default(0),
  discountPaise: paise("discount_paise").notNull().default(0),
  cgstPaise: paise("cgst_paise").notNull().default(0),
  sgstPaise: paise("sgst_paise").notNull().default(0),
  igstPaise: paise("igst_paise").notNull().default(0),
  roundOffPaise: paise("round_off_paise").notNull().default(0),
  totalPaise: paise("total_paise").notNull().default(0),
};
const tradeLine = {
  lineNo: integer("line_no").notNull(),
  itemId: uuid("item_id")
    .notNull()
    .references(() => invItems.id),
  description: text("description").notNull(),
  model: text("model"),
  hsn: text("hsn"),
  qty: qty("qty").notNull(),
  unit: text("unit").notNull(),
  ratePaise: paise("rate_paise").notNull(),
  discountPaise: paise("discount_paise").notNull().default(0),
  taxablePaise: paise("taxable_paise").notNull(),
  gstPct: numeric("gst_pct", { precision: 5, scale: 2 }).notNull(),
  cgstPaise: paise("cgst_paise").notNull().default(0),
  sgstPaise: paise("sgst_paise").notNull().default(0),
  igstPaise: paise("igst_paise").notNull().default(0),
  totalPaise: paise("total_paise").notNull(),
  /** Serial numbers on this line (items with serial numbers), in order. */
  serials: text("serials").array().notNull().default(sql`'{}'::text[]`),
};

/**
 * "Same request, same result": every Finalise, Dispatch, Receive, Save and deliver, Payment and
 * Expense save carries a key made by the form. The first save stores its result here in the same
 * transaction; a repeat (double click, retry, timeout) gets that result back and posts nothing.
 */
export const requestKeys = pgTable("request_keys", {
  key: text("key").primaryKey(),
  kind: text("kind").notNull(),
  userId: uuid("user_id"),
  result: jsonb("result").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Supplier purchases (with the stock received record) and the buyer's side of an interfirm sale. */
export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    purchaseNo: text("purchase_no").notNull(),
    purchaseDate: date("purchase_date").notNull(),
    supplierId: uuid("supplier_id").references(() => invSuppliers.id),
    /** Interfirm: the selling firm is the supplier. */
    sellerFirmId: uuid("seller_firm_id").references(() => firms.id),
    supplierInvoiceNo: text("supplier_invoice_no"),
    supplierInvoiceDate: date("supplier_invoice_date"),
    fileId: uuid("file_id").references(() => files.id),
    /** Supplier purchase: its Stock received record. */
    stockDocId: uuid("stock_doc_id").references(() => invDocuments.id),
    /** Interfirm: the sale it was created from (one purchase per interfirm invoice). */
    sourceSaleId: uuid("source_sale_id").references((): AnyPgColumn => sales.id),
    ...tradeTotals,
    note: text("note"),
    createdBy: uuid("created_by").references(() => appUsers.id),
    createdByName: text("created_by_name"),
    /** Cancelled together with the interfirm sale it was created from. */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("purchases_firm_no_idx").on(t.firmId, t.purchaseNo),
    uniqueIndex("purchases_source_sale_idx").on(t.sourceSaleId),
    index("purchases_firm_date_idx").on(t.firmId, t.purchaseDate),
  ],
);

export const purchaseLines = pgTable(
  "purchase_lines",
  {
    id: serial("id").primaryKey(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    ...tradeLine,
  },
  (t) => [index("purchase_lines_purchase_idx").on(t.purchaseId)],
);

/** One unit of an item with serial numbers (a rotavator, a cultivator). */
export const serialUnits = pgTable(
  "serial_units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    /** Upper case, trimmed. Unique per product across the whole group. */
    serialNo: text("serial_no").notNull(),
    /** The firm that has it now (the seller while in transit). */
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    status: unitStatusEnum("status").notNull().default("AVAILABLE"),
    /** Reserved or in transit for this firm (interfirm sale). */
    toFirmId: uuid("to_firm_id").references(() => firms.id),
    /** The sale it is reserved for, in transit on, or sold on. */
    saleId: uuid("sale_id").references((): AnyPgColumn => sales.id),
    /** The supplier purchase that brought it in (restricted). */
    purchaseId: uuid("purchase_id").references(() => purchases.id),
    /** The firm's purchase rate before GST (restricted: purchase rate). */
    costPaise: paise("cost_paise"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("serial_units_item_serial_idx").on(t.itemId, t.serialNo), index("serial_units_serial_idx").on(t.serialNo), index("serial_units_firm_status_idx").on(t.firmId, t.status)],
);

/**
 * A unit's timeline: supplier purchase, interfirm sale, dispatch, received, customer sale and
 * delivery, warranty. `restricted` holds purchase rates, supplier names and supplier invoices: it
 * is removed on the server for people who may not see them.
 */
export const unitEvents = pgTable(
  "unit_events",
  {
    id: serial("id").primaryKey(),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => serialUnits.id),
    kind: text("kind").notNull(),
    firmId: uuid("firm_id").references(() => firms.id),
    summary: text("summary").notNull(),
    refType: text("ref_type"),
    refId: text("ref_id"),
    refNo: text("ref_no"),
    restricted: jsonb("restricted").$type<Record<string, string | number | null>>(),
    byName: text("by_name"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("unit_events_unit_idx").on(t.unitId, t.at)],
);

/** Customer sales (GST tax invoices) and interfirm sales, each in the selling firm's series. */
export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    kind: saleKindEnum("kind").notNull(),
    status: saleStatusEnum("status").notNull().default("DRAFT"),
    /** Given when the invoice is saved (retail) or finalised (interfirm); never changes. */
    invoiceNo: text("invoice_no"),
    invoiceDate: date("invoice_date").notNull(),
    customerId: uuid("customer_id").references(() => customers.id),
    buyerFirmId: uuid("buyer_firm_id").references(() => firms.id),
    /** The buyer as printed on the invoice (name, mobile, village, address, GSTIN, state). */
    buyer: jsonb("buyer").$type<{ name: string; mobile?: string | null; village?: string | null; address?: string | null; gstin?: string | null; stateCode?: string | null }>(),
    ...tradeTotals,
    note: text("note"),
    // Interfirm
    linkedPurchaseId: uuid("linked_purchase_id").references((): AnyPgColumn => purchases.id),
    /** "OK" (both firms match) or "FAILED" (retry posts only what's missing). */
    linkStatus: text("link_status"),
    linkError: text("link_error"),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    dispatchDocId: uuid("dispatch_doc_id").references(() => invDocuments.id),
    vehicleNo: text("vehicle_no"),
    driverName: text("driver_name"),
    /** Delivery note number: dispatch (interfirm) or delivery (customer sale), e.g. DEL-042. */
    deliveryNo: text("delivery_no"),
    // Customer sale delivery
    deliveryDate: date("delivery_date"),
    deliveredBy: text("delivered_by"),
    /** The one stock record that took the goods out of stock (one per invoice). */
    stockDocId: uuid("stock_doc_id").references(() => invDocuments.id),
    /** Terms printed on this bill: copied when saved or finalised, never changed afterwards. */
    termsName: text("terms_name"),
    termsLines: jsonb("terms_lines").$type<string[]>(),
    /** Customer sales: the employee who sold it (earns the incentives). */
    soldByEmployeeId: uuid("sold_by_employee_id").references((): AnyPgColumn => employees.id),
    createdBy: uuid("created_by").references(() => appUsers.id),
    createdByName: text("created_by_name"),
    finalisedAt: timestamp("finalised_at", { withTimezone: true }),
    /** Cancel bill: the bill stays, marked Cancelled (its number is never reused). */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    cancelledByName: text("cancelled_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("sales_firm_invoice_idx").on(t.firmId, t.invoiceNo),
    uniqueIndex("sales_stock_doc_idx").on(t.stockDocId),
    uniqueIndex("sales_dispatch_doc_idx").on(t.dispatchDocId),
    index("sales_firm_date_idx").on(t.firmId, t.invoiceDate),
    index("sales_customer_idx").on(t.customerId),
  ],
);

export const saleLines = pgTable(
  "sale_lines",
  {
    id: serial("id").primaryKey(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    ...tradeLine,
  },
  (t) => [index("sale_lines_sale_idx").on(t.saleId)],
);

/** Units on a sale line. A unit is on at most one customer sale, ever. */
export const saleUnits = pgTable(
  "sale_units",
  {
    saleLineId: integer("sale_line_id")
      .notNull()
      .references(() => saleLines.id, { onDelete: "cascade" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => serialUnits.id),
    kind: saleKindEnum("kind").notNull(),
    /** Came back (Cancel bill or a return): the unit may be sold again. */
    returned: boolean("returned").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.saleLineId, t.unitId] }),
    uniqueIndex("sale_units_retail_open_unit_idx").on(t.unitId).where(sql`kind = 'RETAIL' and not returned`),
    index("sale_units_unit_idx").on(t.unitId),
  ],
);

/** What arrived at the buyer firm: one row per unit (or quantity line) per receipt. */
export const shipmentReceipts = pgTable(
  "shipment_receipts",
  {
    id: serial("id").primaryKey(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id),
    saleLineId: integer("sale_line_id")
      .notNull()
      .references(() => saleLines.id),
    unitId: uuid("unit_id").references(() => serialUnits.id),
    qty: qty("qty").notNull(),
    stockDocId: uuid("stock_doc_id")
      .notNull()
      .references(() => invDocuments.id),
    receivedByName: text("received_by_name"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("shipment_receipts_unit_idx").on(t.saleId, t.unitId), index("shipment_receipts_sale_idx").on(t.saleId)],
);

/** A sold unit's warranty: the product's parts copied at the sale, with their own dates. */
export const warranties = pgTable(
  "warranties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id),
    saleLineId: integer("sale_line_id")
      .notNull()
      .references(() => saleLines.id),
    unitId: uuid("unit_id").references(() => serialUnits.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    customerId: uuid("customer_id").references(() => customers.id),
    startRule: text("start_rule").notNull().default("DELIVERY"),
    startDate: date("start_date").notNull(),
    parts: jsonb("parts").$type<SavedWarrantyPart[]>().notNull(),
    /** Ended early: "Bill cancelled" or "Returned on <date>". */
    endedOn: date("ended_on"),
    endReason: text("end_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("warranties_line_unit_idx").on(t.saleLineId, t.unitId), index("warranties_customer_idx").on(t.customerId)],
);

/** Money received for a customer sale (cash, UPI, bank). */
export const salePayments = pgTable(
  "sale_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    mode: paymentModeEnum("mode").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    reference: text("reference"),
    receivedOn: date("received_on").notNull(),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sale_payments_sale_idx").on(t.saleId)],
);

/**
 * A firm's bank accounts (for UPI, RTGS and NEFT money). Everyone else sees "SBI Current ••4417";
 * the full number shows only in Settings (bank_accounts.manage) and on the invoice PDF. An account
 * with payments can be switched off, never deleted.
 */
export const bankAccounts = pgTable(
  "bank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    nickname: text("nickname").notNull(),
    bankName: text("bank_name").notNull(),
    accountNo: text("account_no").notNull(),
    ifsc: text("ifsc").notNull(),
    branch: text("branch").notNull().default(""),
    upiId: text("upi_id"),
    /** Printed in the bank details block of the firm's invoices (at most one per firm). */
    printOnInvoice: boolean("print_on_invoice").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bank_accounts_firm_idx").on(t.firmId),
    uniqueIndex("bank_accounts_print_idx").on(t.firmId).where(sql`print_on_invoice`),
  ],
);

/**
 * Money received on a bill: its own number in the firm's series (B2/RCT/2026-27/0001), and one or
 * more lines (payment mode, amount, bank account, reference). Never edited.
 */
export const receipts = pgTable(
  "receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    receiptNo: text("receipt_no").notNull(),
    receivedOn: date("received_on").notNull(),
    saleId: uuid("sale_id").references(() => sales.id),
    /** Money received for a crane job (module Crane): not a sale, never in sales totals. */
    craneJobId: uuid("crane_job_id").references((): AnyPgColumn => craneJobs.id),
    totalPaise: paise("total_paise").notNull(),
    receivedByName: text("received_by_name"),
    createdBy: uuid("created_by").references(() => appUsers.id),
    /** Moved from the old one-line payments (sale_payments.id), so the move runs once. */
    legacyPaymentId: uuid("legacy_payment_id"),
    /** "Reverse receipt" with a reason: it stops counting; the record stays. */
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reverseReason: text("reverse_reason"),
    reversedByName: text("reversed_by_name"),
    /** A booking amount taken from this customer (no bill yet). */
    customerId: uuid("customer_id").references(() => customers.id),
    isBooking: boolean("is_booking").notNull().default(false),
    /** Money from another firm: one receipt per interfirm bill it paid (same reference). */
    interfirmPaymentId: uuid("interfirm_payment_id").references((): AnyPgColumn => interfirmPayments.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("receipts_interfirm_payment_idx").on(t.interfirmPaymentId),
    uniqueIndex("receipts_firm_no_idx").on(t.firmId, t.receiptNo),
    uniqueIndex("receipts_legacy_idx").on(t.legacyPaymentId),
    index("receipts_sale_idx").on(t.saleId),
    index("receipts_crane_job_idx").on(t.craneJobId),
    index("receipts_firm_date_idx").on(t.firmId, t.receivedOn),
  ],
);

/** Who did an e-way bill step and when. */
export interface EwbStep {
  at: string;
  by: string | null;
}
/** An earlier e-way bill number of the bill, cancelled on the site. */
export interface EwbCancelled {
  ewbNo: string;
  madeOn: string | null;
  cancelledAt: string;
  reason: string;
  by: string | null;
}

/**
 * The e-way bill of a tax or interfirm invoice (one per bill). Made when a bill that needs one is
 * saved; the number is made on the government site and typed in later. It never changes the bill.
 */
export const ewayBills = pgTable(
  "eway_bills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    /** NEEDED, FILE_DOWNLOADED, MADE, CANCELLED, NOT_NEEDED (lib/ewaybill-rules). */
    status: text("status").notNull().default("NEEDED"),
    /** Why it was needed, in plain words, when the bill was saved. */
    reason: text("reason"),
    goodsValuePaise: paise("goods_value_paise").notNull(),
    distanceKm: integer("distance_km"),
    transMode: text("trans_mode").notNull().default("ROAD"),
    vehicleNo: text("vehicle_no"),
    transporterName: text("transporter_name"),
    transporterId: text("transporter_id"),
    transDocNo: text("trans_doc_no"),
    transDocDate: date("trans_doc_date"),
    ewbNo: text("ewb_no"),
    madeOn: date("made_on"),
    validTill: date("valid_till"),
    cancelReason: text("cancel_reason"),
    notNeededReason: text("not_needed_reason"),
    /** Earlier numbers cancelled on the site. */
    cancelledNos: jsonb("cancelled_nos").$type<EwbCancelled[]>().notNull().default([]),
    fileDownloaded: jsonb("file_downloaded").$type<EwbStep>(),
    numberEntered: jsonb("number_entered").$type<EwbStep>(),
    cancelled: jsonb("cancelled").$type<EwbStep>(),
    markedNotNeeded: jsonb("marked_not_needed").$type<EwbStep>(),
    detailsChanged: jsonb("details_changed").$type<EwbStep>(),
    ...timestamps,
  },
  (t) => [uniqueIndex("eway_bills_sale_idx").on(t.saleId), index("eway_bills_firm_status_idx").on(t.firmId, t.status)],
);
export type EwayBill = typeof ewayBills.$inferSelect;

/**
 * E-invoices (IRN) of B2B bills, made on the government e-invoice site from a downloaded file.
 * The decision is made when the bill is saved. Adding the IRN never changes the bill itself.
 */
export const einvoices = pgTable(
  "einvoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The bill (invoice). Credit and debit notes point to their own record (noteId). */
    saleId: uuid("sale_id").references(() => sales.id),
    noteId: uuid("note_id"),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    /** INV, CRN, DBN (lib/einvoice). */
    docType: text("doc_type").notNull().default("INV"),
    docNo: text("doc_no").notNull(),
    docDate: date("doc_date").notNull(),
    /** NEEDED, FILE_DOWNLOADED, DONE, CANCELLED (lib/einvoice). */
    status: text("status").notNull().default("NEEDED"),
    irn: text("irn"),
    ackNo: text("ack_no"),
    /** As the site gives it: "yyyy-mm-dd hh:mm:ss", India time. */
    ackDate: text("ack_date"),
    signedQr: text("signed_qr"),
    /** Typed by hand (no result file): the PDF has no e-invoice QR code until the file is uploaded. */
    byHand: boolean("by_hand").notNull().default(false),
    /** Demo data: printed with "SAMPLE, not a real e-invoice". */
    isSample: boolean("is_sample").notNull().default(false),
    cancelReason: text("cancel_reason"),
    /** IRNs cancelled on the site. */
    cancelledIrns: jsonb("cancelled_irns").$type<{ irn: string; ackNo: string | null; cancelledAt: string; reason: string; by: string | null }[]>().notNull().default([]),
    fileDownloaded: jsonb("file_downloaded").$type<EwbStep>(),
    irnAdded: jsonb("irn_added").$type<EwbStep>(),
    cancelled: jsonb("cancelled").$type<EwbStep>(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("einvoices_sale_idx").on(t.saleId),
    uniqueIndex("einvoices_note_idx").on(t.noteId),
    uniqueIndex("einvoices_irn_idx").on(t.irn),
    index("einvoices_firm_status_idx").on(t.firmId, t.status),
    index("einvoices_doc_idx").on(t.docNo, t.docDate),
  ],
);
export type Einvoice = typeof einvoices.$inferSelect;

export const receiptLines = pgTable(
  "receipt_lines",
  {
    id: serial("id").primaryKey(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    lineNo: integer("line_no").notNull(),
    /** lib/payment-modes.ts: CASH, UPI, RTGS, NEFT (and OLD_BANK, OLD_CHEQUE for moved entries). */
    mode: text("mode").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    bankAccountId: uuid("bank_account_id").references(() => bankAccounts.id),
    reference: text("reference"),
  },
  (t) => [index("receipt_lines_receipt_idx").on(t.receiptId), index("receipt_lines_bank_idx").on(t.bankAccountId)],
);

/**
 * Terms (Settings > Terms) per firm and document type: numbered plain-text lines. One default per
 * firm and document type. Bills copy the lines when saved, so later changes never touch them.
 */
export const termsSets = pgTable(
  "terms_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    /** lib/terms.ts: TAX_INVOICE, INTERFIRM_INVOICE, QUOTATION. */
    docType: text("doc_type").notNull(),
    name: text("name").notNull(),
    lines: jsonb("lines").$type<string[]>().notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("terms_sets_firm_doc_idx").on(t.firmId, t.docType),
    uniqueIndex("terms_sets_default_idx").on(t.firmId, t.docType).where(sql`is_default`),
  ],
);
export type TermsSet = typeof termsSets.$inferSelect;

export type BankAccount = typeof bankAccounts.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;

/** Expenses per firm, with approval. Approved expenses can't be changed. */
/** Settings > Employees: the people of each firm (most service men never sign in). Pay needs payroll.view. */
export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    name: text("name").notNull(),
    mobile: text("mobile"),
    /** lib/payroll: SALESPERSON, SERVICE_MAN, BRANCH_MANAGER, ACCOUNTS, DRIVER, CRANE_OPERATOR, HELPER, OTHER. */
    job: text("job").notNull(),
    salaryPaise: paise("salary_paise").notNull().default(0),
    joinedOn: date("joined_on"),
    isActive: boolean("is_active").notNull().default(true),
    /** The sign-in user who is this employee (optional). */
    userId: uuid("user_id").references((): AnyPgColumn => appUsers.id),
    ...timestamps,
  },
  (t) => [uniqueIndex("employees_user_idx").on(t.userId), index("employees_firm_idx").on(t.firmId)],
);
export type Employee = typeof employees.$inferSelect;

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    expenseNo: text("expense_no").notNull(),
    expenseDate: date("expense_date").notNull(),
    category: text("category").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    note: text("note"),
    /** "For crane": diesel, repairs and operator costs tagged to a crane (counted in the crane's Net). */
    craneId: uuid("crane_id").references((): AnyPgColumn => cranes.id),
    fileId: uuid("file_id").references(() => files.id),
    status: expenseStatusEnum("status").notNull().default("PENDING"),
    rejectReason: text("reject_reason"),
    decidedByName: text("decided_by_name"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => appUsers.id),
    createdByName: text("created_by_name"),
    /** "Reverse" with a reason (a wrong expense, salary or advance): it stops counting; the record stays. */
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reverseReason: text("reverse_reason"),
    reversedByName: text("reversed_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Salary and "Advance to employee" (payroll.view only). For a salary, amountPaise is salary + incentives
    // (the expense); the advance taken back is paid from what the employee owes, so net paid = amount - taken back.
    employeeId: uuid("employee_id").references(() => employees.id),
    /** "2026-04" for a salary. */
    salaryMonth: text("salary_month"),
    salaryPaise: paise("salary_paise"),
    advanceBackPaise: paise("advance_back_paise").notNull().default(0),
    incentivesPaise: paise("incentives_paise").notNull().default(0),
    netPaidPaise: paise("net_paid_paise"),
  },
  (t) => [
    uniqueIndex("expenses_firm_no_idx").on(t.firmId, t.expenseNo),
    index("expenses_firm_date_idx").on(t.firmId, t.expenseDate),
    index("expenses_employee_idx").on(t.employeeId),
    // One salary per employee per month.
    uniqueIndex("expenses_salary_month_idx").on(t.employeeId, t.salaryMonth).where(sql`category = 'Salary'`),
  ],
);

/** How a salary or advance was paid: the same payment rows as receipts (Cash, UPI, RTGS, NEFT). */
export const expensePaymentLines = pgTable(
  "expense_payment_lines",
  {
    id: serial("id").primaryKey(),
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id),
    lineNo: integer("line_no").notNull(),
    mode: text("mode").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    bankAccountId: uuid("bank_account_id").references(() => bankAccounts.id),
    reference: text("reference"),
  },
  (t) => [index("expense_payment_lines_expense_idx").on(t.expenseId)],
);

/** Settings > Points: one rule per product, points per unit sold. (kind, amountPaise and pct are legacy, from before points.) */
export const incentiveRules = pgTable(
  "incentive_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    kind: text("kind").notNull(),
    amountPaise: paise("amount_paise").notNull().default(0),
    /** Legacy (before points). */
    pct: numeric("pct", { precision: 6, scale: 2 }),
    /** Points per unit sold. */
    points: integer("points").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    /** The rule applies to sales on or after this day. */
    fromDate: date("from_date").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("incentive_rules_item_idx").on(t.itemId)],
);
export type IncentiveRule = typeof incentiveRules.$inferSelect;

/**
 * An incentive an employee earned: for a sale line (SALE), a completed service visit (SERVICE) or
 * added by the owner (MANUAL). The amount is copied when earned, so rule changes never alter it.
 * EARNED → PAID (with a salary, or "Pay now"); a paid incentive is never changed.
 */
export const incentives = pgTable(
  "incentives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    kind: text("kind").notNull(),
    /** Legacy (before points): the rupees; converted at ₹1 = 1 point. */
    amountPaise: paise("amount_paise").notNull().default(0),
    /** Points earned, copied when earned (a later rule change never alters them). */
    points: integer("points").notNull().default(0),
    earnedOn: date("earned_on").notNull(),
    /** "Rotavator 5 ft RT-101: ₹500 per unit" or the owner's reason. */
    reason: text("reason").notNull(),
    saleId: uuid("sale_id").references(() => sales.id),
    saleLineId: integer("sale_line_id").references(() => saleLines.id),
    serviceVisitId: uuid("service_visit_id").references((): AnyPgColumn => serviceVisits.id),
    status: text("status").notNull().default("EARNED"),
    paidOn: date("paid_on"),
    /** The salary it was paid with, or the "Incentive" payment (Pay now). */
    paidExpenseId: uuid("paid_expense_id").references(() => expenses.id),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("incentives_employee_idx").on(t.employeeId, t.status),
    // One incentive per completed visit, and one per sale line.
    uniqueIndex("incentives_visit_idx").on(t.serviceVisitId),
    uniqueIndex("incentives_sale_line_earned_idx").on(t.saleLineId).where(sql`kind = 'SALE'`),
  ],
);
export type Incentive = typeof incentives.$inferSelect;

/**
 * Points paid out (Owner only): with the payment rows ("Points payout" expense) or added to a salary.
 * Balance = points earned − points paid out. Never changed or undone.
 */
export const pointPayouts = pgTable(
  "point_payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    points: integer("points").notNull(),
    /** The rupees paid for them. */
    amountPaise: paise("amount_paise").notNull(),
    paidOn: date("paid_on").notNull(),
    /** The salary, or the "Points payout" expense. */
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => expenses.id),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("point_payouts_employee_idx").on(t.employeeId), uniqueIndex("point_payouts_expense_idx").on(t.expenseId)],
);
export type PointPayout = typeof pointPayouts.$inferSelect;

/** Service visits (module "Service"): numbered B3/SV/2026-27/0001 in the firm's series. */
export const serviceVisits = pgTable(
  "service_visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    visitNo: text("visit_no").notNull(),
    unitId: uuid("unit_id").references(() => serialUnits.id),
    serialNo: text("serial_no"),
    itemId: uuid("item_id").references(() => invItems.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    saleId: uuid("sale_id").references(() => sales.id),
    /** lib/service: WARRANTY_REPAIR, FREE_SERVICE, PAID_SERVICE, INSTALLATION. */
    visitType: text("visit_type").notNull(),
    complaint: text("complaint").notNull(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    plannedDate: date("planned_date").notNull(),
    /** OPEN or DONE. */
    status: text("status").notNull().default("OPEN"),
    workDone: text("work_done"),
    notes: text("notes"),
    photoFileId: uuid("photo_file_id").references(() => files.id),
    voiceFileId: uuid("voice_file_id").references(() => files.id),
    /** The work tiles picked when done, with the labels as they were then (renaming a choice never changes them). */
    workTiles: jsonb("work_tiles").$type<WorkTile[]>().notNull().default([]),
    /** Parts used: taken out of the firm's stock when the visit was marked done. */
    partsDocId: uuid("parts_doc_id").references(() => invDocuments.id),
    /** The paid service bill (a customer sale) for the "Customer pays" parts and the service charge. */
    serviceBillId: uuid("service_bill_id").references((): AnyPgColumn => sales.id),
    /** While open: the last attempt that didn't finish it (PART_NEEDED, NOT_THERE, NOT_FIXED), for planning the next visit. */
    lastOutcome: text("last_outcome"),
    lastOutcomeAt: timestamp("last_outcome_at", { withTimezone: true }),
    doneOn: date("done_on"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneByName: text("done_by_name"),
    createdBy: uuid("created_by").references(() => appUsers.id),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("service_visits_no_idx").on(t.firmId, t.visitNo), index("service_visits_employee_idx").on(t.employeeId, t.status), index("service_visits_unit_idx").on(t.unitId)],
);
export type ServiceVisit = typeof serviceVisits.$inferSelect;

/** A work tile as saved on a visit: the choice and its labels at the time. */
export interface WorkTile {
  id: string;
  en: string;
  mr: string;
}

/** Every Mark done attempt on a visit: who, when, what happened (lib/service OUTCOMES), with its photo and voice note. Never changed. */
export const serviceVisitAttempts = pgTable(
  "service_visit_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => serviceVisits.id),
    outcome: text("outcome").notNull(),
    workTiles: jsonb("work_tiles").$type<WorkTile[]>().notNull().default([]),
    notes: text("notes"),
    photoFileId: uuid("photo_file_id").references(() => files.id),
    voiceFileId: uuid("voice_file_id").references(() => files.id),
    byUserId: uuid("by_user_id").references(() => appUsers.id),
    byName: text("by_name"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("service_visit_attempts_visit_idx").on(t.visitId, t.at)],
);
export type ServiceVisitAttempt = typeof serviceVisitAttempts.$inferSelect;

/** Settings > Service (Owner only): the "What work did you do?" tiles. Switched off, never deleted. */
export const serviceWorkChoices = pgTable("service_work_choices", {
  id: uuid("id").primaryKey().defaultRandom(),
  labelEn: text("label_en").notNull(),
  labelMr: text("label_mr").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  ...timestamps,
});
export type ServiceWorkChoice = typeof serviceWorkChoices.$inferSelect;

/** Settings > Cranes (module "Crane"). */
export const cranes = pgTable("cranes", {
  id: uuid("id").primaryKey().defaultRandom(),
  firmId: uuid("firm_id")
    .notNull()
    .references(() => firms.id),
  name: text("name").notNull(),
  vehicleNo: text("vehicle_no"),
  isActive: boolean("is_active").notNull().default(true),
  ...timestamps,
});
export type Crane = typeof cranes.$inferSelect;

/** A crane hire job (MB/CRN/2026-27/0001): income tracking, not a GST tax invoice. Never changed after saving. */
export const craneJobs = pgTable(
  "crane_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    jobNo: text("job_no").notNull(),
    jobDate: date("job_date").notNull(),
    craneId: uuid("crane_id")
      .notNull()
      .references(() => cranes.id),
    customerId: uuid("customer_id").references(() => customers.id),
    partyName: text("party_name").notNull(),
    partyMobile: text("party_mobile"),
    place: text("place"),
    workDone: text("work_done").notNull(),
    /** lib/crane: HOURS, DAYS or FIXED. */
    chargeBy: text("charge_by").notNull(),
    qty: numeric("qty", { precision: 10, scale: 2 }).notNull(),
    ratePaise: paise("rate_paise").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    operatorId: uuid("operator_id").references(() => employees.id),
    notes: text("notes"),
    photoFileId: uuid("photo_file_id").references(() => files.id),
    createdBy: uuid("created_by").references(() => appUsers.id),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("crane_jobs_no_idx").on(t.firmId, t.jobNo), index("crane_jobs_crane_date_idx").on(t.craneId, t.jobDate)],
);
export type CraneJob = typeof craneJobs.$inferSelect;

export type SerialUnit = typeof serialUnits.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type SaleLine = typeof saleLines.$inferSelect;
export type Purchase = typeof purchases.$inferSelect;
export type PurchaseLine = typeof purchaseLines.$inferSelect;

// ---- Module 7: users, roles and sign-in ----------------------------------------------------------
// Better Auth's own tables (its models user / session / account / verification), named auth_* so
// they never clash with ours. Ids are text because Better Auth makes them.

export const authUsers = pgTable("auth_users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  // Added by Better Auth's admin plugin.
  role: text("role"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
});

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)],
);

export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("auth_accounts_user_idx").on(t.userId)],
);

export const authVerifications = pgTable("auth_verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * People who use the app (or are assigned work). Linked 1:1 to team_members, so every existing
 * assigned_to / done_by / operator_id keeps working. Name-only people have no auth_user_id.
 */
export const appUsers = pgTable("app_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  authUserId: text("auth_user_id")
    .unique()
    .references(() => authUsers.id),
  teamMemberId: uuid("team_member_id")
    .notNull()
    .unique()
    .references(() => teamMembers.id),
  fullName: text("full_name").notNull(),
  email: text("email").unique(),
  mobile: text("mobile"),
  canSignIn: boolean("can_sign_in").notNull().default(false),
  allDepartments: boolean("all_departments").notNull().default(true),
  /** "All firms", or only the firms in user_firms. */
  allFirms: boolean("all_firms").notNull().default(true),
  /** This person's own "Machines one person can run at once" (empty = the Settings > Planning number). */
  maxMachines: integer("max_machines"),
  pinHash: text("pin_hash"),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  /** Demo accounts ("Try it as..."): only exist when DEMO_MODE is true. */
  isDemo: boolean("is_demo").notNull().default(false),
  deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
  lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userDepartments = pgTable(
  "user_departments",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    deptCode: text("dept_code")
      .notNull()
      .references(() => departments.code),
  },
  (t) => [primaryKey({ columns: [t.userId, t.deptCode] })],
);

export const userFirms = pgTable(
  "user_firms",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
  },
  (t) => [primaryKey({ columns: [t.userId, t.firmId] })],
);

export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  /** The built-in roles (Admin, Manager, ...). Admin can't lose Users or Settings. */
  isSystem: boolean("is_system").notNull().default(false),
  /** "Can only act on their own departments". */
  scopeOwnDepartments: boolean("scope_own_departments").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permission] })],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

export const sharedDevices = pgTable("shared_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  deptCodes: text("dept_codes").array().notNull().default(sql`'{}'::text[]`),
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: uuid("created_by").references(() => appUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const activityLog = pgTable(
  "activity_log",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").references(() => appUsers.id),
    onBehalfOfUserId: uuid("on_behalf_of_user_id").references(() => appUsers.id),
    area: text("area").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    summary: text("summary").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("activity_log_created_idx").on(t.createdAt), index("activity_log_user_idx").on(t.userId, t.createdAt)],
);

export const signInAttempts = pgTable(
  "sign_in_attempts",
  {
    id: serial("id").primaryKey(),
    email: text("email"),
    ip: text("ip"),
    success: boolean("success").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sign_in_attempts_email_idx").on(t.email, t.createdAt), index("sign_in_attempts_ip_idx").on(t.ip, t.createdAt)],
);

export type AppUser = typeof appUsers.$inferSelect;
export type Role = typeof roles.$inferSelect;

// ---- Corrections, returns and credit notes ----------------------------------------------------------

/**
 * Return or price cut (credit note) and Extra charge (debit note), against one saved bill. A note
 * never edits the bill: it points to it, with a reason, who and when. Interfirm notes also carry the
 * buying firm's side (both firms always match: one record, one transaction).
 */
export const tradeNotes = pgTable(
  "trade_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    /** CREDIT (return or price cut) or DEBIT (extra charge). */
    noteType: text("note_type").notNull(),
    /** RETURN (goods back), PRICE_CUT (value only) or EXTRA (debit note). */
    kind: text("kind").notNull(),
    noteNo: text("note_no").notNull(),
    noteDate: date("note_date").notNull(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id),
    customerId: uuid("customer_id").references(() => customers.id),
    buyerFirmId: uuid("buyer_firm_id").references(() => firms.id),
    reason: text("reason").notNull(),
    intraState: boolean("intra_state").notNull(),
    taxablePaise: paise("taxable_paise").notNull(),
    cgstPaise: paise("cgst_paise").notNull().default(0),
    sgstPaise: paise("sgst_paise").notNull().default(0),
    igstPaise: paise("igst_paise").notNull().default(0),
    roundOffPaise: paise("round_off_paise").notNull().default(0),
    totalPaise: paise("total_paise").notNull(),
    /** REFUND, BOOKING (kept as booking amount), NONE (nothing was paid / interfirm). */
    money: text("money").notNull().default("NONE"),
    refundId: uuid("refund_id"),
    /** Goods back into the seller's stock. */
    stockDocId: uuid("stock_doc_id").references(() => invDocuments.id),
    /** Interfirm: units still in transit went back to the seller. */
    fromTransit: boolean("from_transit").notNull().default(false),
    termsLines: jsonb("terms_lines").$type<string[]>(),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("trade_notes_no_idx").on(t.firmId, t.noteNo), index("trade_notes_sale_idx").on(t.saleId)],
);
export type TradeNote = typeof tradeNotes.$inferSelect;

export const tradeNoteLines = pgTable(
  "trade_note_lines",
  {
    id: serial("id").primaryKey(),
    noteId: uuid("note_id")
      .notNull()
      .references(() => tradeNotes.id, { onDelete: "cascade" }),
    /** The bill line it corrects (null for an extra-charge line of its own). */
    saleLineId: integer("sale_line_id").references(() => saleLines.id),
    ...tradeLine,
  },
  (t) => [index("trade_note_lines_note_idx").on(t.noteId), index("trade_note_lines_sale_line_idx").on(t.saleLineId)],
);

/** Money paid back to a customer (payment rows, like receipts), for a cancelled bill, a return or a booking amount. */
export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    refundNo: text("refund_no").notNull(),
    refundedOn: date("refunded_on").notNull(),
    customerId: uuid("customer_id").references(() => customers.id),
    saleId: uuid("sale_id").references(() => sales.id),
    noteId: uuid("note_id").references(() => tradeNotes.id),
    totalPaise: paise("total_paise").notNull(),
    reason: text("reason").notNull(),
    lines: jsonb("lines").$type<{ mode: string; amountPaise: number; bankAccountId?: string | null; reference?: string | null }[]>().notNull(),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("refunds_no_idx").on(t.firmId, t.refundNo)],
);

/**
 * Booking amounts per customer per firm, as a ledger: money in (a booking amount taken, or kept from
 * a cancelled bill or a return) is positive; used on a bill or refunded is negative.
 */
export const bookingEntries = pgTable(
  "booking_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    /** TAKEN, KEPT_FROM_CANCEL, KEPT_FROM_RETURN, USED, REFUND. */
    kind: text("kind").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    entryDate: date("entry_date").notNull(),
    /** What it's for ("Rotavator 7 ft, delivery after harvest"). */
    forWhat: text("for_what"),
    saleId: uuid("sale_id").references(() => sales.id),
    noteId: uuid("note_id").references(() => tradeNotes.id),
    receiptId: uuid("receipt_id").references(() => receipts.id),
    refundId: uuid("refund_id").references(() => refunds.id),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("booking_entries_customer_idx").on(t.customerId, t.firmId)],
);

/** Return to supplier: goods (and serial units) going back on a supplier purchase. */
export const supplierReturns = pgTable(
  "supplier_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id),
    returnNo: text("return_no").notNull(),
    returnDate: date("return_date").notNull(),
    reason: text("reason").notNull(),
    /** The supplier's credit note number, when it comes. */
    supplierCreditNoteNo: text("supplier_credit_note_no"),
    lines: jsonb("lines").$type<{ itemId: string; name: string; qty: string; ratePaise: number; serials: string[] }[]>().notNull(),
    valuePaise: paise("value_paise").notNull(),
    stockDocId: uuid("stock_doc_id").references(() => invDocuments.id),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("supplier_returns_no_idx").on(t.firmId, t.returnNo)],
);

/**
 * "Pay Main Branch": one firm paying another for interfirm bills, oldest first. Saved in the paying
 * firm; the receiving firm gets one receipt per bill (receipts.interfirm_payment_id), same reference.
 */
export const interfirmPayments = pgTable(
  "interfirm_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    payerFirmId: uuid("payer_firm_id")
      .notNull()
      .references(() => firms.id),
    payeeFirmId: uuid("payee_firm_id")
      .notNull()
      .references(() => firms.id),
    paymentNo: text("payment_no").notNull(),
    paidOn: date("paid_on").notNull(),
    amountPaise: paise("amount_paise").notNull(),
    mode: text("mode").notNull(),
    fromBankAccountId: uuid("from_bank_account_id").references(() => bankAccounts.id),
    toBankAccountId: uuid("to_bank_account_id").references(() => bankAccounts.id),
    reference: text("reference"),
    /** The bills it paid: [{ saleId, invoiceNo, amountPaise }]. */
    bills: jsonb("bills").$type<{ saleId: string; invoiceNo: string; amountPaise: number }[]>().notNull(),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("interfirm_payments_no_idx").on(t.payerFirmId, t.paymentNo), index("interfirm_payments_pair_idx").on(t.payerFirmId, t.payeeFirmId)],
);
export type InterfirmPayment = typeof interfirmPayments.$inferSelect;

/** Parts used on a service visit. Free (warranty) or Customer pays is decided from the unit's warranty. */
export const serviceVisitParts = pgTable(
  "service_visit_parts",
  {
    id: serial("id").primaryKey(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => serviceVisits.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    name: text("name").notNull(),
    qty: numeric("qty", { precision: 12, scale: 3 }).notNull(),
    /** FREE (warranty) or CUSTOMER (customer pays). */
    pays: text("pays").notNull(),
    /** The warranty part it falls under (Blades, Gearbox, ...), when any. */
    warrantyPart: text("warranty_part"),
    /** Selling price per unit before GST when used (for the service bill). */
    ratePaise: paise("rate_paise").notNull(),
    gstPct: numeric("gst_pct", { precision: 5, scale: 2 }).notNull(),
    /** What it cost (the value it left stock at), for claims to the maker. */
    costPaise: paise("cost_paise").notNull().default(0),
    /** Changed by the Branch manager or Owner before a bill, with a reason. */
    changeReason: text("change_reason"),
    changedByName: text("changed_by_name"),
  },
  (t) => [index("service_visit_parts_visit_idx").on(t.visitId)],
);

/** Claims to the maker for parts replaced free under warranty. Draft, Sent, Settled (credit from the maker). */
export const warrantyClaims = pgTable(
  "warranty_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    claimNo: text("claim_no").notNull(),
    claimDate: date("claim_date").notNull(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => serviceVisits.id),
    supplierId: uuid("supplier_id").references(() => invSuppliers.id),
    serialNo: text("serial_no"),
    itemId: uuid("item_id").references(() => invItems.id),
    deliveryDate: date("delivery_date"),
    problem: text("problem").notNull(),
    parts: jsonb("parts").$type<{ itemId: string; name: string; qty: string; costPaise: number }[]>().notNull(),
    totalCostPaise: paise("total_cost_paise").notNull(),
    /** DRAFT, SENT, SETTLED. */
    status: text("status").notNull().default("DRAFT"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    creditPaise: paise("credit_paise"),
    makerCreditNoteNo: text("maker_credit_note_no"),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("warranty_claims_no_idx").on(t.firmId, t.claimNo), uniqueIndex("warranty_claims_visit_idx").on(t.visitId)],
);
export type WarrantyClaim = typeof warrantyClaims.$inferSelect;

/**
 * Subsidy cases (module "Subsidy"): a farmer buying a machine with a government subsidy, numbered
 * MB/SUB/26-27/0001 in the firm's series. A case points to the real bill and serial; it never makes a
 * bill, and money is only linked (subsidy_case_money), never recorded here.
 * Status: APPLIED, APPROVED, BILLED, DOCS_SUBMITTED, RECEIVED (subsidy received by the farmer), CLOSED, REJECTED.
 */
export const subsidyCases = pgTable(
  "subsidy_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firmId: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    caseNo: text("case_no").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => invItems.id),
    /** The real bill and unit, once billed (never a second bill for a sold serial). */
    saleId: uuid("sale_id").references(() => sales.id),
    unitId: uuid("unit_id").references(() => serialUnits.id),
    serialNo: text("serial_no"),
    scheme: text("scheme").notNull(),
    applicationNo: text("application_no"),
    appliedOn: date("applied_on").notNull(),
    status: text("status").notNull().default("APPLIED"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    approvedOn: date("approved_on"),
    billedOn: date("billed_on"),
    docsSubmittedOn: date("docs_submitted_on"),
    receivedOn: date("received_on"),
    closedOn: date("closed_on"),
    rejectedOn: date("rejected_on"),
    rejectReason: text("reject_reason"),
    /** The machine's line on the bill, with GST (copied when the bill is linked). */
    machinePricePaise: paise("machine_price_paise"),
    approvedPaise: paise("approved_paise"),
    /** What the farmer says he received from the department. */
    farmerReceivedPaise: paise("farmer_received_paise"),
    /** Started from a bill made before the case. */
    fromOldBill: boolean("from_old_bill").notNull().default(false),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("subsidy_cases_no_idx").on(t.firmId, t.caseNo),
    uniqueIndex("subsidy_cases_unit_idx").on(t.unitId),
    index("subsidy_cases_customer_idx").on(t.customerId),
    index("subsidy_cases_sale_idx").on(t.saleId),
    index("subsidy_cases_firm_status_idx").on(t.firmId, t.status),
  ],
);
export type SubsidyCase = typeof subsidyCases.$inferSelect;

/** Receipts (booking amounts included) and refunds the owner tied to a case. Each belongs to at most one case. */
export const subsidyCaseMoney = pgTable(
  "subsidy_case_money",
  {
    id: serial("id").primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => subsidyCases.id),
    receiptId: uuid("receipt_id").references(() => receipts.id),
    refundId: uuid("refund_id").references(() => refunds.id),
    linkedByName: text("linked_by_name"),
    linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("subsidy_case_money_receipt_idx").on(t.receiptId), uniqueIndex("subsidy_case_money_refund_idx").on(t.refundId), index("subsidy_case_money_case_idx").on(t.caseId)],
);

/** Documents of a case: APPROVAL (approval letter), BILL (bill copy), BANK (farmer's bank proof), PHOTO, OTHER. */
export const subsidyCaseFiles = pgTable(
  "subsidy_case_files",
  {
    id: serial("id").primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => subsidyCases.id),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id),
    docType: text("doc_type").notNull(),
    addedByName: text("added_by_name"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("subsidy_case_files_file_idx").on(t.fileId), index("subsidy_case_files_case_idx").on(t.caseId)],
);

/** Notes and history of a case: kind NOTE, CREATED, STATUS, AMOUNTS, DETAILS, BILL, MONEY, FILE. */
export const subsidyCaseEvents = pgTable(
  "subsidy_case_events",
  {
    id: serial("id").primaryKey(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => subsidyCases.id),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    byName: text("by_name"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("subsidy_case_events_case_idx").on(t.caseId, t.at)],
);
