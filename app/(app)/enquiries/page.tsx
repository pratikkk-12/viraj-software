import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/common/page-header";
import { BoardActions, EnquiriesBoard } from "@/components/enquiries/board";
import { Skeleton } from "@/components/ui/skeleton";
import { getEnquiry, getEnquiryBoard } from "@/lib/enquiries-data";
import { todayInIndia } from "@/lib/tickets";

/** Checks who is signed in and what they may see, so it blocks on the server. */
export const instant = false;

export const metadata: Metadata = { title: "Enquiries" };

type Sp = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EnquiriesPage({ searchParams }: { searchParams: Sp }) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

async function Body({ searchParams }: { searchParams: Sp }) {
  const sp = await searchParams;
  const wanted = one(sp.enquiry);
  const [board, panel] = await Promise.all([
    getEnquiryBoard({
      assigned: one(sp.assigned),
      source: one(sp.source),
      due: one(sp.due) === "1",
      q: one(sp.q),
      priority: one(sp.priority),
      follow: one(sp.follow),
      added: one(sp.added),
      from: one(sp.from),
      to: one(sp.to),
      sort: one(sp.sort),
    }),
    // The panel only opens an enquiry this person may open: getEnquiry returns null otherwise.
    wanted && UUID.test(wanted) ? getEnquiry(wanted) : Promise.resolve(null),
  ]);
  return (
    <>
      <PageHeader
        title="Enquiries"
        description={board.group ? "All firms. Pick a firm at the top to add an enquiry." : `${board.firm?.shortName}: farmers who asked about a machine, until they buy or say no.`}
        actions={<BoardActions board={board} />}
      />
      <EnquiriesBoard board={board} panel={panel} today={todayInIndia()} />
    </>
  );
}
