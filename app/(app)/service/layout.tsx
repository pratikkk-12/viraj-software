import { AreaGate } from "@/components/auth/area-gate";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AreaGate perm={["service.manage", "service.do", "service.bill", "warranty.claims"]} area="Service">
      {children}
    </AreaGate>
  );
}
