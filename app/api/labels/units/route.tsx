/** Unit labels (PDF): ?purchase=<id> or ?ids=<id,id>, &size=thermal (50 x 25 mm) | a4, &outline=1. */
import { renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { routeAllow } from "@/lib/auth/guard";
import { UUID_RE } from "@/lib/inventory/uuid";
import { UnitLabelsPdf } from "@/lib/pdf/unit-labels-pdf";
import { unitPath } from "@/lib/serials";
import { getUnitsForLabels } from "@/lib/units-data";

export async function GET(request: Request) {
  const gate = await routeAllow("inventory.view");
  if (gate.denied) return gate.denied;
  const url = new URL(request.url);
  const purchase = url.searchParams.get("purchase");
  const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean);
  if ((purchase && !UUID_RE.test(purchase)) || ids.some((i) => !UUID_RE.test(i)) || (!purchase && !ids.length) || ids.length > 500) return new Response("This label link doesn't look right.", { status: 400 });
  const size = url.searchParams.get("size") === "a4" ? "a4" : "thermal";
  const units = await getUnitsForLabels({ purchaseId: purchase, unitIds: ids });
  if (!units.length) return new Response("No units to print for this link.", { status: 404 });
  const labels = await Promise.all(
    units.map(async (u) => ({
      serialNo: u.serialNo,
      itemName: u.itemName,
      model: u.model,
      firm: u.firm,
      // The QR holds the unit's own link on this site: any phone camera opens it.
      qrDataUrl: await QRCode.toDataURL(`${url.origin}${unitPath(u.serialNo)}`, { margin: 1, width: 360, errorCorrectionLevel: "M" }),
    })),
  );
  const pdf = await renderToBuffer(<UnitLabelsPdf labels={labels} size={size} outline={url.searchParams.get("outline") === "1"} />);
  const name = `Labels-${units.length === 1 ? units[0].serialNo : `${units.length}-units`}-${size}.pdf`;
  return new Response(new Blob([new Uint8Array(pdf) as BlobPart], { type: "application/pdf" }), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
