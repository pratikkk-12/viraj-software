/**
 * The app's brand: the name comes from lib/brand.ts only. The firms (Settings > Firms) keep their
 * own legal names on invoices and records; the app name never replaces them.
 */
import { APP_DESCRIPTION, APP_NAME, APP_SHORT_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

export const PRODUCT_NAME = APP_NAME;
export const PRODUCT_TAGLINE = APP_DESCRIPTION;

/** The app name in the theme navy. `short` uses "Viraj Agro" (phones, tight spaces). */
export function Wordmark({ className, short = false }: { className?: string; short?: boolean }) {
  return <span className={cn("font-sans font-extrabold tracking-tight whitespace-nowrap text-[#0B1F3A]", className)}>{short ? APP_SHORT_NAME : APP_NAME}</span>;
}

/** The logo mark: the "VA" placeholder until Viraj's real logo arrives. Decorative: the name beside it carries it. */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    // An SVG file: next/image adds nothing here and the file loads before sign-in.
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/brand/viraj-mark.svg" alt="" aria-hidden width={size} height={size} className={cn("shrink-0", className)} />
  );
}

/** Logo, name and description above the sign-in and password cards. */
export function BrandHero() {
  return (
    <div className="mb-8 flex flex-col items-center text-center">
      <LogoMark size={80} className="mb-3" />
      <h1>
        <Wordmark className="text-3xl md:text-4xl" />
      </h1>
      <p className="mt-2 text-muted-foreground">{PRODUCT_TAGLINE}</p>
    </div>
  );
}
