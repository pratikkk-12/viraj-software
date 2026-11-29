import { AreaGate } from "@/components/auth/area-gate";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

/** Interfirm: billing staff (sell to another firm), receipt staff (receive), and people who see purchases. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AreaGate perm={["interfirm.bill", "stock.receive", "suppliers.view"]} area="Interfirm">
      {children}
    </AreaGate>
  );
}
