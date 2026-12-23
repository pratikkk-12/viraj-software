import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cleanIndianMobile } from "./enquiries";
import { applyMapping, decodeCsv, leadFromGraph, leadFromInbound, leadgenIdsFromWebhook, leadsFromTable, parseCsv, validMetaSignature, verifyChallenge } from "./meta-leads";

describe("Meta ad leads: the pure parts", () => {
  it("phone cleaning: +91, 91 and a leading 0 all become the 10 digits", () => {
    for (const p of ["+91 98765 43210", "919876543210", "09876543210", "p:+919876543210".slice(2), "98765-43210"]) expect(cleanIndianMobile(p)).toEqual({ mobile: "9876543210", valid: true });
    expect(cleanIndianMobile("12345").valid).toBe(false);
    expect(cleanIndianMobile("5876543210").valid).toBe(false);
  });

  it("the signature must be sha256= plus the HMAC of the raw body with the app secret", () => {
    const body = '{"entry":[]}';
    const sig = `sha256=${createHmac("sha256", "s3cret").update(body).digest("hex")}`;
    expect(validMetaSignature(body, sig, "s3cret")).toBe(true);
    expect(validMetaSignature(`${body} `, sig, "s3cret")).toBe(false);
    expect(validMetaSignature(body, sig, "other")).toBe(false);
    expect(validMetaSignature(body, null, "s3cret")).toBe(false);
    expect(validMetaSignature(body, "sha256=abc", "s3cret")).toBe(false);
    expect(validMetaSignature(body, sig, "")).toBe(false);
  });

  it("the verify handshake answers the challenge only with the right token", () => {
    const q = (t: string) => new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": t, "hub.challenge": "1158201444" });
    expect(verifyChallenge(q("tok"), "tok")).toBe("1158201444");
    expect(verifyChallenge(q("bad"), "tok")).toBeNull();
    expect(verifyChallenge(q("tok"), "")).toBeNull();
    expect(verifyChallenge(new URLSearchParams({ "hub.mode": "unsubscribe", "hub.verify_token": "tok", "hub.challenge": "1" }), "tok")).toBeNull();
  });

  it("only leadgen changes are taken from a webhook body", () => {
    const ids = leadgenIdsFromWebhook({ entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "444", form_id: "77" } }, { field: "feed", value: { leadgen_id: "5" } }, { field: "leadgen", value: { leadgen_id: "x; drop" } }] }] });
    expect(ids).toEqual([{ leadgenId: "444", formId: "77" }]);
    expect(leadgenIdsFromWebhook(null)).toEqual([]);
  });

  it("a Graph lead: name, phone and city apart from the form's own questions", () => {
    const l = leadFromGraph({ id: "1", created_time: "2026-11-20T10:00:00+0000", form_id: "77", campaign_name: "Kharif", ad_name: "Video", field_data: [{ name: "full_name", values: ["Ramesh Pawar"] }, { name: "phone_number", values: ["+919822012345"] }, { name: "city", values: ["Supe"] }, { name: "which_machine?", values: ["7 ft rotavator"] }] }, "Rotavator offer");
    expect(l).toMatchObject({ metaLeadId: "1", formId: "77", formName: "Rotavator offer", campaign: "Kharif", ad: "Video", name: "Ramesh Pawar", phone: "+919822012345", city: "Supe", answers: [{ question: "which_machine?", value: "7 ft rotavator" }] });
    expect(l.createdAt?.toISOString()).toBe("2026-11-20T10:00:00.000Z");
  });

  it("form mapping puts answers in the right fields; unmapped answers go to the notes", () => {
    const m = applyMapping({ city: "Supe", product: null, answers: [{ question: "Your village?", value: "Morgaon" }, { question: "Which machine?", value: "7 ft" }, { question: "When?", value: "This month" }] }, { your_village: "village", which_machine: "interested" });
    expect(m).toEqual({ village: "Morgaon", taluka: null, district: null, interestedText: "7 ft", notes: "When?: This month" });
    expect(applyMapping({ city: "Supe", product: "Cultivator", answers: [] }, {})).toMatchObject({ village: "Supe", interestedText: "Cultivator", notes: null });
  });

  it("the connector JSON: clear errors for a missing name or phone", () => {
    expect(leadFromInbound({ phone: "9822012345" })).toEqual({ error: "Missing name." });
    expect(leadFromInbound({ name: "A" })).toEqual({ error: "Missing phone." });
    expect(leadFromInbound("x")).toEqual({ error: "Please send a JSON object." });
    const ok = leadFromInbound({ name: "Ramesh", phone: "p:+919822012345", village: "Supe", answers: { "Which machine?": "7 ft" }, meta_lead_id: "l:123" });
    expect(ok).toMatchObject({ lead: { name: "Ramesh", phone: "+919822012345", city: "Supe", metaLeadId: "123", answers: [{ question: "Which machine?", value: "7 ft" }] } });
  });

  it("Meta's UTF-16 tab-separated file is read, with its p: and l: prefixes", () => {
    const text = 'id\tcreated_time\tad_name\tcampaign_name\tform_name\twhich_machine?\tfull_name\tphone_number\tcity\nl:111\t2026-11-20T10:00:00+05:30\tVideo\tKharif\tRotavator offer\t7 ft\tRamesh Pawar\tp:+919822012345\tSupe\n\t\t\t\t\t\t\t\t\n';
    const bytes = new Uint8Array([0xff, 0xfe, ...new Uint8Array(Buffer.from(text, "utf16le"))]);
    const { leads, skipped } = leadsFromTable(parseCsv(decodeCsv(bytes)));
    expect(skipped).toEqual([]);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ metaLeadId: "111", formName: "Rotavator offer", ad: "Video", campaign: "Kharif", name: "Ramesh Pawar", phone: "+919822012345", city: "Supe", answers: [{ question: "which_machine?", value: "7 ft" }] });
    // Commas and quotes.
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n')).toEqual([["a", "b"], ["x, y", 'he said "hi"']]);
  });
});
