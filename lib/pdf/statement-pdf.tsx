import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { APP_NAME } from "@/lib/brand";
import { formatDate } from "@/lib/format";
import type { Statement } from "@/lib/statements";
import { registerFonts } from "./quotation-pdf";

const NAVY = "#0B1F3A";
const MUTED = "#64748B";
const LINE = "#CBD5E1";
const s = StyleSheet.create({
  page: { fontFamily: "Outfit", fontSize: 8.5, color: "#0F172A", paddingTop: 30, paddingBottom: 40, paddingHorizontal: 32, lineHeight: 1.3 },
  header: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 2, borderBottomColor: NAVY, paddingBottom: 8 },
  firm: { fontSize: 13, fontWeight: 600, color: NAVY, maxWidth: 330 },
  small: { fontSize: 7.5, color: MUTED },
  title: { fontFamily: "DM Serif Display", fontSize: 18, color: NAVY, textAlign: "right" },
  th: { color: "#fff", fontWeight: 500, fontSize: 7.2, paddingVertical: 3, paddingHorizontal: 3 },
  td: { paddingVertical: 3, paddingHorizontal: 3, fontSize: 8 },
  r: { textAlign: "right" },
});
const W = { date: "11%", what: "15%", no: "17%", detail: "21%", dr: "12%", cr: "12%", bal: "12%" };
const plain = (p: number) => new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(p / 100);

export interface StatementSection {
  /** The firm the statement is from (legal name, GSTIN, address). */
  firm: { legalName: string; gstin: string | null; address: string };
  heading: string;
  st: Statement;
  closingText: string;
}

/** A statement PDF in the invoice style: one page section per firm. */
export function StatementPdf({ title, party, from, to, sections }: { title: string; party: string[]; from: string; to: string; sections: StatementSection[] }) {
  registerFonts();
  return (
    <Document title={title} author={APP_NAME} creator={APP_NAME} producer={APP_NAME}>
      {sections.map((sec, i) => (
        <Page key={i} size="A4" style={s.page}>
          <View style={s.header}>
            <View>
              <Text style={s.firm}>{sec.firm.legalName}</Text>
              <Text style={s.small}>{sec.firm.address}</Text>
              <Text style={[s.small, { color: "#0F172A", fontWeight: 600 }]}>GSTIN: {sec.firm.gstin ?? "Not registered"}</Text>
            </View>
            <View>
              <Text style={s.title}>Statement</Text>
              <Text style={[s.small, s.r]}>
                {formatDate(from)} to {formatDate(to)}
              </Text>
            </View>
          </View>
          <View style={{ marginTop: 8 }}>
            {party.map((p, n) => (
              <Text key={n} style={n === 0 ? { fontWeight: 600 } : s.small}>
                {p}
              </Text>
            ))}
            <Text style={[s.small, { marginTop: 2 }]}>{sec.heading}</Text>
          </View>
          <View style={{ marginTop: 8, borderWidth: 0.6, borderColor: LINE }}>
            <View style={{ flexDirection: "row", backgroundColor: NAVY }} fixed>
              <Text style={[s.th, { width: W.date }]}>Date</Text>
              <Text style={[s.th, { width: W.what }]}>What</Text>
              <Text style={[s.th, { width: W.no }]}>Number</Text>
              <Text style={[s.th, { width: W.detail }]}>Details</Text>
              <Text style={[s.th, s.r, { width: W.dr }]}>Adds</Text>
              <Text style={[s.th, s.r, { width: W.cr }]}>Takes off</Text>
              <Text style={[s.th, s.r, { width: W.bal }]}>Balance</Text>
            </View>
            <View style={{ flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: LINE }}>
              <Text style={[s.td, { width: "76%", fontWeight: 600 }]}>Opening balance</Text>
              <Text style={[s.td, s.r, { width: "24%", fontWeight: 600 }]}>{plain(sec.st.openingPaise)}</Text>
            </View>
            {sec.st.rows.map((r, n) => (
              <View key={n} style={{ flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: LINE }} wrap={false}>
                <Text style={[s.td, { width: W.date }]}>{formatDate(r.date)}</Text>
                <Text style={[s.td, { width: W.what }]}>{r.what}</Text>
                <Text style={[s.td, { width: W.no }]}>{r.no}</Text>
                <Text style={[s.td, { width: W.detail }]}>{r.detail}</Text>
                <Text style={[s.td, s.r, { width: W.dr }]}>{r.debitPaise ? plain(r.debitPaise) : ""}</Text>
                <Text style={[s.td, s.r, { width: W.cr }]}>{r.creditPaise ? plain(r.creditPaise) : ""}</Text>
                <Text style={[s.td, s.r, { width: W.bal }]}>{plain(r.balancePaise)}</Text>
              </View>
            ))}
          </View>
          <Text style={{ marginTop: 8, fontSize: 11, fontWeight: 600, color: NAVY }}>Closing: {sec.closingText}</Text>
        </Page>
      ))}
    </Document>
  );
}
