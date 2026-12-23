import Link from "next/link";
import { ScanLine } from "lucide-react";
import { Suspense } from "react";
import { NavLinkList, NavLinks } from "./nav-links";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { navFor } from "./nav";
import { UserMenu } from "./user-menu";
import { FloorBar } from "@/components/floor/floor-context";
import { DemoChip } from "@/components/demo/try-as";
import { tryAsRoles } from "@/db/demo-users";
import { isDemoMode } from "@/lib/auth/demo-mode";
import { LogoMark, Wordmark } from "@/components/brand/brand";
import { getOrgName } from "@/lib/data";
import { APP_NAME } from "@/lib/brand";
import { FirmPicker } from "@/components/firms/firm-picker";
import { getFirmPicker, getModulesOn } from "@/lib/firms-data";
import { visibleComingSoon } from "@/lib/coming-soon";

/**
 * The app name: in full on wide screens, "Viraj Agro" on phones (no logo mark there, so the firm
 * picker, Scan and the account menu fit on one line at 360 px). The organisation name from Settings
 * shows underneath only when it differs from the app name.
 */
function Logo() {
  return (
    <Link href="/" className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-lg" aria-label={`${APP_NAME}, go to Home`}>
      <LogoMark size={40} className="hidden sm:block" />
      <span className="min-w-0 leading-tight">
        <Wordmark short className="block text-base sm:text-lg lg:hidden" />
        <Wordmark className="hidden text-lg lg:block" />
        <Suspense fallback={null}>
          <OrgName />
        </Suspense>
      </span>
    </Link>
  );
}

async function OrgName() {
  const { name, show } = await getOrgName();
  // Settings > "Show company name under the logo" off, or the same as the app name: nothing more.
  if (!show || !name || name.trim().toLowerCase() === APP_NAME.toLowerCase()) return null;
  return (
    <span className="hidden h-4 max-w-[9rem] truncate text-xs text-muted-foreground sm:block sm:max-w-[16rem] md:max-w-xs" title={name || undefined}>
      {name}
    </span>
  );
}

/**
 * The signed-in person's menu. Also the safety net for every page: a session that has ended
 * (signed out elsewhere, deactivated) goes to sign-in, and a temporary password must be changed first.
 */
async function LiveUserMenu() {
  const me = await getCurrentUser();
  if (!me) redirect("/sign-in");
  if (me.mustChangePassword) redirect("/change-password");
  // A PIN session on a shared shop-floor device: no account menu, just "Done".
  if (me.floor) return <FloorBar name={me.name} />;
  if (!isDemoMode()) return <UserMenu name={me.name} roles={me.roles.map((r) => r.name)} />;
  const menu = <UserMenu name={me.name} roles={me.roles.map((r) => r.name)} compact />;
  // Demo site: which role this is, and "Switch role".
  const role = tryAsRoles().find((r) => r.name === me.name)?.role ?? (me.roles.map((r) => r.name).join(" + ") || "No role");
  return (
    <div className="flex min-w-0 items-center gap-2">
      <DemoChip label={`${role} (${me.name})`} roles={tryAsRoles()} />
      {menu}
    </div>
  );
}

/** "Firm: Branch 2 ▾", only for businesses with more than one firm. */
async function LiveFirmPicker() {
  const me = await getCurrentUser();
  if (!me || me.mustChangePassword || me.floor) return null;
  const p = await getFirmPicker();
  if (!p.multi) return null;
  return <FirmPicker firms={p.firms} currentId={p.currentId} canGroup={p.canGroup} />;
}

/** "Scan" is always in the header for people who work with units (and a big button in the phone bar). */
async function ScanButton() {
  const me = await getCurrentUser();
  if (!me || me.mustChangePassword) return null;
  const { on } = await getModulesOn();
  if (!navFor(me.grants, on).includes("/scan")) return null;
  return (
    <Link href="/scan" className="flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90" aria-label="Scan a label">
      <ScanLine className="size-5" aria-hidden />
      <span className="hidden sm:inline">Scan</span>
    </Link>
  );
}

/** Only the areas the signed-in person can view. */
async function LiveNav({ variant }: { variant: "side" | "bottom" }) {
  const me = await getCurrentUser();
  if (!me) return <NavLinks variant={variant} allowed={["/"]} />;
  const { on, comingSoonSet } = await getModulesOn();
  return <NavLinks variant={variant} allowed={navFor(me.grants, on)} soon={visibleComingSoon(comingSoonSet, on).map((m) => m.slug)} />;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b bg-card/95 px-4 backdrop-blur md:px-6 print:hidden">
        <div className="flex min-w-0 items-center gap-2 md:gap-4">
          <Logo />
          <Suspense fallback={null}>
            <LiveFirmPicker />
          </Suspense>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <Suspense fallback={null}>
            <ScanButton />
          </Suspense>
          <Suspense fallback={<UserMenu name={null} roles={[]} />}>
            <LiveUserMenu />
          </Suspense>
        </div>
      </header>

      <div className="flex flex-1">
        <nav
          aria-label="Main"
          className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r bg-card p-3 md:flex print:hidden [&>*]:shrink-0"
        >
          <Suspense fallback={<NavLinkList variant="side" pathname={null} allowed={["/"]} />}>
            <LiveNav variant="side" />
          </Suspense>
        </nav>

        <main id="main" className="min-w-0 flex-1 px-4 pt-6 pb-28 md:px-8 md:pt-8 md:pb-12 print:p-0">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        <Suspense fallback={<NavLinkList variant="bottom" pathname={null} allowed={["/"]} />}>
          <LiveNav variant="bottom" />
        </Suspense>
      </nav>
    </div>
  );
}
