/** Claim to the maker as a PDF (warranty.claims only). */
import { Document, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { routeAllow } from "@/lib/auth/guard";
import { APP_NAME } from "@/lib/brand";
import { getClaim } from "@/lib/claims-data";
import { formatDate } from "@/lib/format";
import { registerFonts } from "@/lib/pdf/quotation-pdf";

const NAVY = "#0B1F3A";
const s = StyleSheet.create({
  page: { fontFamily: "Outfit", fontSize: 9, padding: 32, lineHeight: 1.35, color: "#0F172A" },
  h: { fontSize: 13, fontWeight: 600, color: NAVY },
  title: { fontFamily: "DM Serif Display", fontSize: 18, color: NAVY, textAlign: "right" },
  small: { fontSize: 8, color: "#64748B" },
  row: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: "#CBD5E1", paddingVertical: 3 },
});
const money = (p: number) => new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2 }).format(p / 100);

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await routeAllow("warranty.claims");
  if (gate.denied) return gate.denied;
  const c = await getClaim((await ctx.params).id, gate.me);
  if (!c) return new Response("This claim could not be found.", { status: 404 });
  registerFonts();
  const pdf = await renderToBuffer(
    <Document title={`Claim ${c.claimNo}`} author={APP_NAME} creator={APP_NAME} producer={APP_NAME}>
      <Page size="A4" style={s.page}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: NAVY, paddingBottom: 8 }}>
          <View>
            <Text style={s.h}>{c.firm.legalName}</Text>
            <Text style={s.small}>{c.firm.address}</Text>
            <Text style={s.small}>GSTIN: {c.firm.gstin ?? "Not registered"}</Text>
          </View>
          <View>
            <Text style={s.title}>Warranty claim</Text>
            <Text style={[s.small, { textAlign: "right" }]}>
              {c.claimNo} · {formatDate(c.claimDate)}
            </Text>
          </View>
        </View>
        <View style={{ marginTop: 10, gap: 3 }}>
          <Text>To: {c.maker?.name ?? "The maker"}</Text>
          <Text>
            Unit: {c.item ?? ""} {c.model ? `(${c.model})` : ""} · Serial {c.serialNo ?? "—"} · Delivered {c.deliveryDate ? formatDate(c.deliveryDate) : "—"}
          </Text>
          <Text>Service visit: {c.visitNo}</Text>
          <Text>Problem: {c.problem}</Text>
        </View>
        <View style={{ marginTop: 10 }}>
          <View style={[s.row, { backgroundColor: NAVY }]}>
            <Text style={{ width: "70%", color: "#fff", paddingLeft: 3 }}>Part replaced</Text>
            <Text style={{ width: "10%", color: "#fff", textAlign: "right" }}>Qty</Text>
            <Text style={{ width: "20%", color: "#fff", textAlign: "right", paddingRight: 3 }}>Cost (₹)</Text>
          </View>
          {c.parts.map((p, i) => (
            <View key={i} style={s.row}>
              <Text style={{ width: "70%", paddingLeft: 3 }}>{p.name}</Text>
              <Text style={{ width: "10%", textAlign: "right" }}>{Number(p.qty)}</Text>
              <Text style={{ width: "20%", textAlign: "right", paddingRight: 3 }}>{money(p.costPaise)}</Text>
            </View>
          ))}
          <Text style={{ marginTop: 6, textAlign: "right", fontWeight: 600 }}>Total {money(c.totalCostPaise)}</Text>
        </View>
        <Text style={[s.small, { marginTop: 16 }]}>Photos and the voice note are with the service visit.</Text>
      </Page>
    </Document>,
  );
  return new Response(new Blob([new Uint8Array(pdf) as BlobPart], { type: "application/pdf" }), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="Claim-${c.claimNo.replaceAll("/", "-")}.pdf"`, "Cache-Control": "no-store" } });
}
