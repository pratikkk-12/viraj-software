import { AreaGate } from "@/components/auth/area-gate";

/** Checks who is signed in and what they may see (forbidden() otherwise), so it blocks on the server: no instant-navigation validation. */
export const instant = false;

/** Suppliers: only people who may see suppliers (sales staff never do). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AreaGate perm="suppliers.view" area="suppliers">
      {children}
    </AreaGate>
  );
}
