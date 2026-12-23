import { AreaGate } from "@/components/auth/area-gate";

/** Enquiries: salespeople see their own and unassigned ones, managers their firm, the owner all. */
export default function EnquiriesLayout({ children }: { children: React.ReactNode }) {
  return (
    <AreaGate perm={["crm.view_own", "crm.view_firm", "crm.view_all"]} area="Enquiries">
      {children}
    </AreaGate>
  );
}
