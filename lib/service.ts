/** Mark done for service men: what happened, and the default work tiles. Safe in the browser and on the server. */

/** "What happened?": only DONE closes a visit (and earns points); the others keep it open and log the attempt. */
export const OUTCOMES = {
  DONE: { mr: "काम पूर्ण झाले", en: "Done", short: "Done" },
  PART_NEEDED: { mr: "पार्ट लागणार, पुन्हा यावे लागेल", en: "Part needed, come again", short: "Part needed" },
  NOT_THERE: { mr: "ग्राहक भेटले नाहीत", en: "Customer not there", short: "Customer not there" },
  NOT_FIXED: { mr: "दुरुस्त झाले नाही", en: "Couldn't fix", short: "Couldn't fix" },
} as const;
export type Outcome = keyof typeof OUTCOMES;
export const OUTCOME_KEYS = Object.keys(OUTCOMES) as Outcome[];
export const isOutcome = (v: unknown): v is Outcome => typeof v === "string" && v in OUTCOMES;

/** The tiles a new database starts with (Settings > Service changes them). */
export const DEFAULT_WORK_CHOICES: { mr: string; en: string }[] = [
  { mr: "ब्लेड बदलले", en: "Blades changed" },
  { mr: "गिअरबॉक्स ऑईल बदलले", en: "Gearbox oil changed" },
  { mr: "ऑईल सील बदलले", en: "Oil seal changed" },
  { mr: "बेअरिंग बदलले", en: "Bearing changed" },
  { mr: "बोल्ट घट्ट केले", en: "Bolts tightened" },
  { mr: "चेन / गिअर दुरुस्त केले", en: "Chain or gear repaired" },
  { mr: "ग्रीसिंग केले", en: "Greasing done" },
  { mr: "वेल्डिंग केले", en: "Welding done" },
  { mr: "तपासले, दोष नाही", en: "Checked, no fault" },
  { mr: "इतर", en: "Other" },
];

/** Longest voice note, in seconds. */
export const VOICE_MAX_SECONDS = 60;

// ---- Parts used on a visit -------------------------------------------------------------------------

/** Marathi names and the warranty part for the common spare parts, by the product's name. */
const PARTS: { match: RegExp; mr: string; warrantyPart: string | null }[] = [
  { match: /blade/i, mr: "ब्लेड", warrantyPart: "Blades" },
  { match: /oil seal|seal/i, mr: "ऑईल सील", warrantyPart: "Gearbox" },
  { match: /bearing/i, mr: "बेअरिंग", warrantyPart: "Gearbox" },
  { match: /gearbox oil|oil/i, mr: "गिअरबॉक्स ऑईल", warrantyPart: "Gearbox" },
  { match: /bolt/i, mr: "बोल्ट किट", warrantyPart: "Blades" },
];
export function partInfo(name: string): { mr: string; warrantyPart: string | null } {
  const p = PARTS.find((x) => x.match.test(name));
  return p ? { mr: p.mr, warrantyPart: p.warrantyPart } : { mr: name, warrantyPart: null };
}

export const PART_PAYS = { FREE: "Free (warranty)", CUSTOMER: "Customer pays" } as const;
export type PartPays = keyof typeof PART_PAYS;

/**
 * Free on a warranty repair when the part's warranty part is Active on the unit's saved warranty;
 * Customer pays otherwise. The service man never chooses.
 */
export function partPays(visitType: string, warrantyPart: string | null, activeParts: string[]): PartPays {
  return visitType === "WARRANTY_REPAIR" && !!warrantyPart && activeParts.includes(warrantyPart) ? "FREE" : "CUSTOMER";
}
