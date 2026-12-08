import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { APP_NAME } from "@/lib/brand";
import { formatDate } from "@/lib/format";
import { amountInWords } from "@/lib/pricing";
import type { ReceiptView } from "@/lib/receipts-data";
import { Money, registerFonts } from "./quotation-pdf";

const NAVY = "#0B1F3A";
const MUTED = "#64748B";
const LINE = "#CBD5E1";

const s = StyleSheet.create({
  page: { fontFamily: "Outfit", fontSize: 9, color: "#0F172A", paddingTop: 30, paddingBottom: 50, paddingHorizontal: 36, lineHeight: 1.35 },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: NAVY, paddingBottom: 8 },
  firm: { fontSize: 13, fontWeight: 600, color: NAVY, maxWidth: 330 },
  small: { fontSize: 7.5, color: MUTED },
  title: { fontFamily: "DM Serif Display", fontSize: 20, color: NAVY, textAlign: "right", letterSpacing: 1 },
  label: { fontSize: 7, fontWeight: 600, color: NAVY, textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 2 },
  box: { flex: 1, borderWidth: 0.6, borderColor: LINE, padding: 6 },
  th: { color: "#fff", fontWeight: 500, fontSize: 7.5, paddingVertical: 3, paddingHorizontal: 4 },
  td: { paddingVertical: 4, paddingHorizontal: 4 },
  r: { textAlign: "right" },
});

/** A payment receipt: always the original number and date. Bank accounts by nickname and last 4 digits only. */
export function ReceiptPdf({ v, copyLabel }: { v: ReceiptView; copyLabel?: string }) {
  registerFonts();
  return (
    <Document title={`Receipt ${v.receiptNo}`} author={APP_NAME} creator={APP_NAME} producer={APP_NAME}>
      <Page size="A5" orientation="landscape" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.firm}>{v.firm.legalName}</Text>
            <Text style={s.small}>{v.firm.address}</Text>
            <Text style={[s.small, { color: "#0F172A", fontWeight: 600 }]}>GSTIN: {v.firm.gstin ?? "Not registered"}</Text>
          </View>
          <View>
            <Text style={s.title}>RECEIPT</Text>
            {copyLabel ? <Text style={[s.small, s.r]}>{copyLabel}</Text> : null}
          </View>
        </View>

        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          <View style={s.box}>
            <Text style={s.label}>Received from</Text>
            <Text style={{ fontWeight: 600 }}>{v.customer?.name ?? "—"}</Text>
            {v.customer?.mobile ? <Text>Mobile: {v.customer.mobile}</Text> : null}
            {v.customer?.village ? <Text>Village: {v.customer.village}</Text> : null}
          </View>
          <View style={[s.box, { flex: 0.9 }]}>
            <Text style={s.label}>Receipt</Text>
            <Text>
              No: <Text style={{ fontWeight: 600 }}>{v.receiptNo}</Text>
            </Text>
            <Text>Date: {formatDate(v.receivedOn)}</Text>
            {v.billNo ? <Text>Against bill: {v.billNo}{v.billDate ? ` (${formatDate(v.billDate)})` : ""}</Text> : null}
          </View>
        </View>

        <View style={{ marginTop: 10, borderWidth: 0.6, borderColor: LINE }}>
          <View style={{ flexDirection: "row", backgroundColor: NAVY }}>
            <Text style={[s.th, { width: "22%" }]}>Payment mode</Text>
            <Text style={[s.th, { width: "30%" }]}>Bank account</Text>
            <Text style={[s.th, { width: "28%" }]}>Reference</Text>
            <Text style={[s.th, s.r, { width: "20%" }]}>Amount</Text>
          </View>
          {v.lines.map((l, i) => (
            <View key={i} style={{ flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: LINE }} wrap={false}>
              <Text style={[s.td, { width: "22%" }]}>{l.modeLabel}</Text>
              <Text style={[s.td, { width: "30%" }]}>{l.bank ?? "-"}</Text>
              <Text style={[s.td, { width: "28%" }]}>{l.reference ?? "-"}</Text>
              <View style={[s.td, { width: "20%", alignItems: "flex-end" }]}>
                <Money paise={l.amountPaise} />
              </View>
            </View>
          ))}
          <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4, paddingVertical: 4 }}>
            <Text style={{ fontWeight: 600 }}>Total received</Text>
            <Money paise={v.totalPaise} bold />
          </View>
        </View>

        <View style={{ flexDirection: "row", marginTop: 8, gap: 12 }} wrap={false}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>Amount in words</Text>
            <Text style={{ fontWeight: 600 }}>{amountInWords(v.totalPaise)}</Text>
          </View>
          {v.balanceAfterPaise != null ? (
            <View style={{ width: 190 }}>
              {v.billTotalPaise != null ? (
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={{ color: "#334155" }}>Bill total</Text>
                  <Money paise={v.billTotalPaise} />
                </View>
              ) : null}
              <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: NAVY, marginTop: 2, paddingTop: 3 }}>
                <Text style={{ fontWeight: 600 }}>{v.balanceAfterPaise <= 0 ? "Fully paid" : "Balance due after this receipt"}</Text>
                {v.balanceAfterPaise > 0 ? <Money paise={v.balanceAfterPaise} bold /> : null}
              </View>
            </View>
          ) : null}
        </View>

        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 26 }} wrap={false}>
          <Text style={s.small}>{v.by ? `Received by ${v.by}` : ""}</Text>
          <View>
            <Text style={[s.small, s.r]}>For {v.firm.legalName}</Text>
            <Text style={{ borderTopWidth: 0.6, borderTopColor: LINE, paddingTop: 3, width: 170, marginTop: 22, textAlign: "right" }}>Authorised signatory</Text>
          </View>
        </View>
        <Text style={{ position: "absolute", bottom: 22, left: 36, right: 36, fontSize: 7, color: MUTED, textAlign: "center" }} fixed>
          {v.receiptNo} · Original number and date, printed from the saved receipt.
        </Text>
      </Page>
    </Document>
  );
}
