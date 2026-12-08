/** Shapes of payment rows sent by forms (the rules themselves are in lib/payment-modes.ts and the writers). */
import { z } from "zod";

export const paymentRowSchema = z.object({
  mode: z.string().max(20),
  amountPaise: z.number().int().min(1).max(1e12),
  bankAccountId: z.string().uuid().nullish(),
  reference: z.string().max(60).nullish(),
});

export const paymentRowsSchema = z.array(paymentRowSchema);
export type PaymentRowInput = z.input<typeof paymentRowSchema>;
