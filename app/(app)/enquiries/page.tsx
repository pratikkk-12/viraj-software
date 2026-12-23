import type { Metadata } from "next";
import { Download, FileUp, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { EnquiriesBoard } from "@/components/enquiries/board";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getEnquiryBoard } from "@/lib/enquiries-data";

/** Checks who is signed in and what they may see, so it blocks on the server. */
export const instant = false;

export const metadata: Metadata = { title: "Enquiries" };

type Sp = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export default function EnquiriesPage({ searchParams }: { searchParams: Sp }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  const board = await getEnquiryBoard({ assigned: one(sp.assigned), source: one(sp.source), due: one(sp.due) === "1", q: one(sp.q) });
  return (
    <>
      <PageHeader
        title="Enquiries"
        description={board.group ? "All firms. Pick a firm at the top to add an enquiry." : `${board.firm?.shortName}: farmers who asked about a machine, until they buy or say no.`}
        actions={
          <>
            {board.canAdd ? (
              <Button asChild size="lg" className="h-12 text-base">
                <Link href="/enquiries/new">
                  <Plus aria-hidden /> Add enquiry
                </Link>
              </Button>
            ) : null}
            {board.canImport ? (
              <Button asChild variant="outline" size="lg" className="h-12 text-base">
                <Link href="/enquiries/import">
                  <FileUp aria-hidden /> Import from Meta
                </Link>
              </Button>
            ) : null}
            {board.seesAll ? (
              <Button asChild variant="outline" size="lg" className="h-12 text-base">
                <a href="/api/enquiries/export">
                  <Download aria-hidden /> Excel
                </a>
              </Button>
            ) : null}
          </>
        }
      />
      <EnquiriesBoard board={board} reasons={board.lostReasons} canSell={board.canSell} />
    </>
  );
}
