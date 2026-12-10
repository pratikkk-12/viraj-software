import { APP_NAME } from "@/lib/brand";
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { SAMPLE_LABEL } from "@/lib/einvoice";
import { formatDate } from "@/lib/format";
import { amountInWords } from "@/lib/pricing";
import type { InvoiceView } from "@/lib/sales-data";
import { warrantyLine } from "@/lib/warranty";
import { Money, registerFonts } from "./quotation-pdf";

const NAVY = "#0B1F3A";
const MUTED = "#64748B";
const LINE = "#CBD5E1";

const s = StyleSheet.create({
  page: { fontFamily: "Outfit", fontSize: 8.5, color: "#0F172A", paddingTop: 30, paddingBottom: 50, paddingHorizontal: 32, lineHeight: 1.3 },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: NAVY, paddingBottom: 8 },
  firm: { fontSize: 13, fontWeight: 600, color: NAVY, maxWidth: 330 },
  small: { fontSize: 7.5, color: MUTED },
  title: { fontFamily: "DM Serif Display", fontSize: 20, color: NAVY, textAlign: "right", letterSpacing: 1 },
  label: { fontSize: 7, fontWeight: 600, color: NAVY, textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 2 },
  box: { flex: 1, borderWidth: 0.6, borderColor: LINE, padding: 6 },
  th: { color: "#fff", fontWeight: 500, fontSize: 7.2, paddingVertical: 3, paddingHorizontal: 3 },
  td: { paddingVertical: 3, paddingHorizontal: 3, fontSize: 8 },
  row: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: LINE },
  under: { paddingLeft: 3, paddingRight: 3, paddingBottom: 4 },
  r: { textAlign: "right" },
});

const C = { sr: "4%", desc: "30%", hsn: "8%", qty: "7%", rate: "11%", disc: "9%", taxable: "11%", gst: "9%", total: "11%" };

function plain(paise: number) {
  return new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
}

/**
 * GST tax invoice (customer sale or interfirm sale). Always the original number and date: reprinting
 * draws the same saved invoice and changes nothing.
 */
export function InvoicePdf({ v, copyLabel }: { v: InvoiceView; copyLabel?: string }) {
  registerFonts();
  const rows: [string, number][] = [["Taxable value", v.totals.taxable]];
  if (v.intraState) rows.push(["CGST", v.totals.cgst], ["SGST", v.totals.sgst]);
  else rows.push(["IGST", v.totals.igst]);
  if (v.totals.roundOff) rows.push(["Round off", v.totals.roundOff]);
  return (
    <Document title={`${v.against ? (v.title === "DEBIT NOTE" ? "Debit note" : "Credit note") : "Invoice"} ${v.invoiceNo}`} author={APP_NAME} creator={APP_NAME} producer={APP_NAME}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.firm}>{v.seller.legalName}</Text>
            <Text style={s.small}>{v.seller.address}</Text>
            <Text style={[s.small, { color: "#0F172A", fontWeight: 600 }]}>GSTIN: {v.seller.gstin ?? "Not registered"}</Text>
            {v.seller.phone || v.seller.email ? <Text style={s.small}>{[v.seller.phone, v.seller.email].filter(Boolean).join(" · ")}</Text> : null}
          </View>
          <View>
            <Text style={s.title}>{v.title}</Text>
            {v.kind === "INTERFIRM" ? <Text style={[s.small, s.r]}>Interfirm</Text> : null}
            {copyLabel ? <Text style={[s.small, s.r]}>{copyLabel}</Text> : null}
          </View>
        </View>

        {v.einvoice ? <EinvoiceBlock e={v.einvoice} /> : null}

        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          <View style={s.box}>
            <Text style={s.label}>Bill to</Text>
            <Text style={{ fontWeight: 600 }}>{v.buyer.name}</Text>
            {v.buyer.mobile ? <Text>Mobile: {v.buyer.mobile}</Text> : null}
            {v.buyer.village ? <Text>Village: {v.buyer.village}</Text> : null}
            {v.buyer.address ? <Text style={s.small}>{v.buyer.address}</Text> : null}
            {v.buyer.gstin ? <Text style={{ fontWeight: 600 }}>GSTIN: {v.buyer.gstin}</Text> : null}
          </View>
          <View style={[s.box, { flex: 0.8 }]}>
            <Text style={s.label}>{v.against ? (v.title === "DEBIT NOTE" ? "Debit note" : "Credit note") : "Invoice"}</Text>
            <Text>
              No: <Text style={{ fontWeight: 600 }}>{v.invoiceNo}</Text>
            </Text>
            <Text>Date: {formatDate(v.invoiceDate)}</Text>
            {v.against ? (
              <Text>
                Against invoice <Text style={{ fontWeight: 600 }}>{v.against.invoiceNo}</Text> of {formatDate(v.against.invoiceDate)}
              </Text>
            ) : null}
            {v.against ? <Text>Reason: {v.against.reason}</Text> : null}
            {v.delivery.no ? <Text>Delivery note: {v.delivery.no}</Text> : null}
            {v.delivery.date ? <Text>Delivered: {formatDate(v.delivery.date)}</Text> : null}
            {v.delivery.vehicleNo ? <Text>Vehicle: {v.delivery.vehicleNo}</Text> : null}
            {v.ewayBillNo ? <Text style={{ fontWeight: 600 }}>E-way bill no. {v.ewayBillNo}</Text> : null}
            <Text style={s.small}>{v.intraState ? "Same state: CGST + SGST" : "Inter-state: IGST"}</Text>
          </View>
        </View>

        <View style={{ marginTop: 10, borderWidth: 0.6, borderColor: LINE }}>
          <View style={{ flexDirection: "row", backgroundColor: NAVY }} fixed>
            <Text style={[s.th, { width: C.sr }]}>#</Text>
            <Text style={[s.th, { width: C.desc }]}>Product</Text>
            <Text style={[s.th, { width: C.hsn }]}>HSN</Text>
            <Text style={[s.th, s.r, { width: C.qty }]}>Qty</Text>
            <Text style={[s.th, s.r, { width: C.rate }]}>Rate</Text>
            <Text style={[s.th, s.r, { width: C.disc }]}>Discount</Text>
            <Text style={[s.th, s.r, { width: C.taxable }]}>Taxable</Text>
            <Text style={[s.th, s.r, { width: C.gst }]}>GST</Text>
            <Text style={[s.th, s.r, { width: C.total }]}>Amount</Text>
          </View>
          {v.lines.map((l) => (
            <View key={l.lineNo} style={{ borderBottomWidth: 0.6, borderBottomColor: LINE }} wrap={false}>
              <View style={{ flexDirection: "row" }}>
                <Text style={[s.td, { width: C.sr }]}>{l.lineNo}</Text>
                <View style={[s.td, { width: C.desc }]}>
                  <Text style={{ fontWeight: 600 }}>{l.description}</Text>
                  {l.model ? <Text style={s.small}>Model {l.model}</Text> : null}
                </View>
                <Text style={[s.td, { width: C.hsn }]}>{l.hsn ?? ""}</Text>
                <Text style={[s.td, s.r, { width: C.qty }]}>
                  {Number(l.qty)} {l.unit}
                </Text>
                <Text style={[s.td, s.r, { width: C.rate }]}>{plain(l.ratePaise)}</Text>
                <Text style={[s.td, s.r, { width: C.disc }]}>{l.discountPaise ? plain(l.discountPaise) : "-"}</Text>
                <Text style={[s.td, s.r, { width: C.taxable }]}>{plain(l.taxablePaise)}</Text>
                <View style={[s.td, { width: C.gst }]}>
                  <Text style={s.r}>{Number(l.gstPct)}%</Text>
                  <Text style={[s.small, s.r]}>{plain(l.cgstPaise + l.sgstPaise + l.igstPaise)}</Text>
                </View>
                <Text style={[s.td, s.r, { width: C.total, fontWeight: 600 }]}>{plain(l.totalPaise)}</Text>
              </View>
              {l.serials.length || l.warranty.length ? (
                <View style={[s.under, { marginLeft: "4%" }]}>
                  {l.serials.length ? (
                    <Text>
                      <Text style={{ fontWeight: 600 }}>Serial no.: </Text>
                      {l.serials.join(", ")}
                    </Text>
                  ) : null}
                  {l.warranty.length ? (
                    <View style={{ marginTop: 1.5 }}>
                      <Text style={{ fontWeight: 600 }}>Warranty (from the delivery date):</Text>
                      {l.warranty.map((w) => (
                        <Text key={w.part} style={s.small}>
                          • {warrantyLine({ ...w, startDate: v.delivery.date ?? v.invoiceDate })}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          ))}
        </View>

        <View style={{ flexDirection: "row", marginTop: 8, gap: 12 }} wrap={false}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>Amount in words</Text>
            <Text style={{ fontWeight: 600 }}>{amountInWords(v.totals.total)}</Text>
            {v.terms ? null : <Text style={[s.small, { marginTop: 8 }]}>Goods once sold are covered by the warranty terms above. Subject to local jurisdiction.</Text>}
          </View>
          <View style={{ width: 200 }}>
            {rows.map(([k, p]) => (
              <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 1.2 }}>
                <Text style={{ color: "#334155" }}>{k}</Text>
                <Money paise={p} />
              </View>
            ))}
            <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: NAVY, marginTop: 2, paddingTop: 3 }}>
              <Text style={{ fontWeight: 600, fontSize: 10 }}>Invoice total</Text>
              <Money paise={v.totals.total} bold />
            </View>
          </View>
        </View>

        {v.bank ? (
          <View style={{ marginTop: 8, borderWidth: 0.6, borderColor: LINE, padding: 6 }} wrap={false}>
            <Text style={s.label}>Bank details for payment</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
              <Text>
                Bank: <Text style={{ fontWeight: 600 }}>{v.bank.bankName}</Text>
                {v.bank.branch ? `, ${v.bank.branch}` : ""}
              </Text>
              <Text>
                Account no.: <Text style={{ fontWeight: 600 }}>{v.bank.accountNo}</Text>
              </Text>
              <Text>
                IFSC: <Text style={{ fontWeight: 600 }}>{v.bank.ifsc}</Text>
              </Text>
              {v.bank.upiId ? (
                <Text>
                  UPI ID: <Text style={{ fontWeight: 600 }}>{v.bank.upiId}</Text>
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        {v.terms ? <TermsList lines={v.terms.lines} /> : null}

        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 34 }} wrap={false}>
          <View>
            <Text style={{ borderTopWidth: 0.6, borderTopColor: LINE, paddingTop: 3, width: 160 }}>Customer&apos;s signature</Text>
          </View>
          <View>
            <Text style={[s.small, s.r]}>For {v.seller.legalName}</Text>
            <Text style={{ borderTopWidth: 0.6, borderTopColor: LINE, paddingTop: 3, width: 180, marginTop: 26, textAlign: "right" }}>Authorised signatory</Text>
          </View>
        </View>
        <Text style={{ position: "absolute", bottom: 24, left: 32, right: 32, fontSize: 7, color: MUTED, textAlign: "center" }} fixed>
          {v.invoiceNo} · Original number and date, printed from the saved invoice.
        </Text>
      </Page>
    </Document>
  );
}

/**
 * "Terms & conditions": numbered, under the totals and above the signatures. Each line keeps itself
 * together; a long list flows onto the next page, and the signatures (which never split) follow it.
 */
/** The e-invoice near the top: IRN, acknowledgement and the QR code made from the site's signed QR code. */
export function EinvoiceBlock({ e }: { e: NonNullable<InvoiceView["einvoice"]> }) {
  return (
    <View style={{ flexDirection: "row", gap: 8, marginTop: 8, borderWidth: 0.6, borderColor: LINE, padding: 6, alignItems: "center" }} wrap={false}>
      <View style={{ flex: 1 }}>
        <Text style={s.label}>E-invoice</Text>
        {e.sample ? <Text style={{ fontWeight: 600, color: "#B91C1C" }}>{SAMPLE_LABEL}</Text> : null}
        <Text>
          IRN: <Text style={{ fontFamily: "Courier", fontSize: 7 }}>{e.irn}</Text>
        </Text>
        {e.ackNo ? <Text>Acknowledgement no. {e.ackNo}</Text> : null}
        {e.ackDate ? <Text>Acknowledgement date: {formatDate(e.ackDate.slice(0, 10))}</Text> : null}
        {!e.qrDataUrl ? <Text style={[s.small, { color: "#B45309" }]}>QR code missing, upload the result file</Text> : null}
      </View>
      {e.qrDataUrl ? (
        <View style={{ alignItems: "center" }}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
          <Image src={e.qrDataUrl} style={{ width: 92, height: 92 }} />
          {e.sample ? <Text style={[s.small, { color: "#B91C1C" }]}>SAMPLE</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

export function TermsList({ lines }: { lines: string[] }) {
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={s.label} minPresenceAhead={24}>
        Terms &amp; conditions
      </Text>
      {lines.map((l, i) => (
        <View key={i} style={{ flexDirection: "row", marginBottom: 1.5 }} wrap={false}>
          <Text style={{ width: 16, fontSize: 7.8, color: "#334155" }}>{i + 1}.</Text>
          <Text style={{ flex: 1, fontSize: 7.8, color: "#334155" }}>{l}</Text>
        </View>
      ))}
    </View>
  );
}
