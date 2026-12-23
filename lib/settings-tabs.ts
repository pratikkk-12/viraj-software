/**
 * Settings' tabs and who may open each one. Pure: used by the menu, the tab strip, the Settings
 * gate and the Settings home (which sends people without "Change settings" to their first tab).
 */
import type { Permission } from "./auth/permissions";

export const SETTINGS_TABS: { href: string; label: string; perms: Permission[] }[] = [
  { href: "/settings", label: "General", perms: ["settings.edit"] },
  { href: "/settings/firms", label: "Firms", perms: ["settings.edit", "bank_accounts.manage", "gst_lock.manage"] },
  { href: "/settings/terms", label: "Terms", perms: ["terms.manage"] },
  { href: "/settings/employees", label: "Employees", perms: ["employees.manage", "payroll.view"] },
  { href: "/settings/incentives", label: "Points", perms: ["incentives.manage"] },
  { href: "/settings/enquiries", label: "Enquiries", perms: ["crm.stages", "crm.meta_settings"] },
  { href: "/settings/service", label: "Service", perms: ["service.settings"] },
  { href: "/settings/accountant", label: "Accountant view", perms: ["settings.accountant_view"] },
  { href: "/settings/cranes", label: "Cranes", perms: ["crane.manage"] },
  { href: "/settings/ewaybill", label: "E-way bill", perms: ["settings.edit"] },
  { href: "/settings/modules", label: "Modules", perms: ["settings.edit"] },
  { href: "/settings/users", label: "Users", perms: ["users.manage"] },
  { href: "/settings/roles", label: "Roles", perms: ["users.manage"] },
  { href: "/settings/activity", label: "Activity log", perms: ["users.manage"] },
];

/** Anyone with one of these can open Settings (and sees only their tabs). */
export const SETTINGS_PERMS: Permission[] = [...new Set(SETTINGS_TABS.flatMap((t) => t.perms))];
