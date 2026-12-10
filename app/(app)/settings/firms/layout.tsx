import { AreaGate } from "@/components/auth/area-gate";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AreaGate perm={["settings.edit", "bank_accounts.manage", "gst_lock.manage"]} area="Firms">
      {children}
    </AreaGate>
  );
}
