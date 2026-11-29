import { APP_NAME } from "@/lib/brand";
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { registerFonts } from "./quotation-pdf";

/**
 * Unit labels: product, model, serial number and firm, with a QR code holding the unit's link
 * (/u/<serial>), so any phone camera opens it, even without the app.
 * - "thermal": one 50 x 25 mm label per page, for TSC / Zebra-type label printers.
 * - "a4": the A4 sheet (3 across, 8 down; 70 x 37 mm), as for item labels.
 */
const MM = 72 / 25.4;
export const UNIT_LABELS_PER_SHEET = 24;

export interface UnitLabel {
  serialNo: string;
  itemName: string;
  model: string | null;
  firm: string;
  qrDataUrl: string;
}

const t = StyleSheet.create({
  page: { width: 50 * MM, height: 25 * MM, fontFamily: "Outfit", flexDirection: "row", alignItems: "center", padding: 1.5 * MM, gap: 1.5 * MM },
  qr: { width: 21 * MM, height: 21 * MM },
  serial: { fontSize: 10, fontWeight: 600, color: "#000" },
  name: { fontSize: 6.5, color: "#000", lineHeight: 1.15, maxLines: 2 },
  small: { fontSize: 5.5, color: "#000", marginTop: 0.8 },
});

const a = StyleSheet.create({
  page: { fontFamily: "Outfit", flexDirection: "row", flexWrap: "wrap", paddingTop: ((297 - 37 * 8) / 2) * MM },
  label: { width: 70 * MM, height: 37 * MM, flexDirection: "row", alignItems: "center", paddingHorizontal: 3.5 * MM, paddingVertical: 2.5 * MM, gap: 2.5 * MM },
  qr: { width: 29 * MM, height: 29 * MM },
  serial: { fontSize: 13, fontWeight: 600, color: "#0B1F3A" },
  name: { fontSize: 8.5, color: "#0B1F3A", lineHeight: 1.2, marginTop: 1.5, maxLines: 2 },
  line: { fontSize: 7.5, color: "#334155", marginTop: 1.5 },
});

export function UnitLabelsPdf({ labels, size, outline }: { labels: UnitLabel[]; size: "thermal" | "a4"; outline?: boolean }) {
  registerFonts();
  if (size === "thermal") {
    return (
      <Document title="Unit labels" author={APP_NAME} creator={APP_NAME} producer={APP_NAME}>
        {labels.map((l) => (
          <Page key={l.serialNo} size={[50 * MM, 25 * MM]} style={t.page}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
            <Image src={l.qrDataUrl} style={t.qr} />
            <View style={{ flex: 1 }}>
              <Text style={t.serial}>{l.serialNo}</Text>
              <Text style={t.name}>{l.itemName}</Text>
              {l.model ? <Text style={t.small}>{l.model}</Text> : null}
              <Text style={t.small}>{l.firm}</Text>
            </View>
          </Page>
        ))}
      </Document>
    );
  }
  const pages: UnitLabel[][] = [];
  for (let i = 0; i < labels.length; i += UNIT_LABELS_PER_SHEET) pages.push(labels.slice(i, i + UNIT_LABELS_PER_SHEET));
  return (
    <Document title="Unit labels" author={APP_NAME} creator={APP_NAME} producer={APP_NAME}>
      {pages.map((list, n) => (
        <Page key={n} size="A4" style={a.page}>
          {list.map((l) => (
            <View key={l.serialNo} style={[a.label, outline ? { borderWidth: 0.4, borderColor: "#CBD5E1", borderStyle: "dashed" } : {}]} wrap={false}>
              {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
              <Image src={l.qrDataUrl} style={a.qr} />
              <View style={{ flex: 1 }}>
                <Text style={a.serial}>{l.serialNo}</Text>
                <Text style={a.name}>{l.itemName}</Text>
                {l.model ? <Text style={a.line}>Model {l.model}</Text> : null}
                <Text style={a.line}>{l.firm}</Text>
              </View>
            </View>
          ))}
        </Page>
      ))}
    </Document>
  );
}
