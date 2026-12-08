/** Shapes the forms send for terms (the rules are in lib/terms.ts and db/terms-writer.ts). */
import { z } from "zod";

export const termsChoiceSchema = z.object({
  setId: z.string().uuid().nullish(),
  lines: z.array(z.string().max(400)).max(30).nullish(),
});
export type TermsChoiceInput = z.input<typeof termsChoiceSchema>;
