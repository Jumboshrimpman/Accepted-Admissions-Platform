/** Stripe card processing: 2.9% + $0.30, grossed up so tuition stays whole. */
export const STRIPE_CARD_FEE_RATE = 0.029;
export const STRIPE_CARD_FEE_FIXED_CENTS = 30;
export const STRIPE_CARD_FEE_LINE_NAME = "Card processing fee";
export const STRIPE_CARD_FEE_LINE_DESCRIPTION =
  "Stripe card processing fee (2.9% + $0.30) — $0 with Wise";

export function stripeCardCheckoutTotalCents(subtotalCents: number): number {
  const subtotal = Math.max(0, Math.round(subtotalCents));
  if (subtotal === 0) return 0;
  return Math.ceil((subtotal + STRIPE_CARD_FEE_FIXED_CENTS) / (1 - STRIPE_CARD_FEE_RATE));
}

export function stripeCardFeeCents(subtotalCents: number): number {
  return stripeCardCheckoutTotalCents(subtotalCents) - Math.max(0, Math.round(subtotalCents));
}

export function stripeCheckoutCharge(subtotalCents: number): {
  subtotalCents: number;
  stripeFeeCents: number;
  stripeTotalCents: number;
} {
  const subtotal = Math.max(0, Math.round(subtotalCents));
  const stripeTotalCents = stripeCardCheckoutTotalCents(subtotal);
  return {
    subtotalCents: subtotal,
    stripeFeeCents: stripeTotalCents - subtotal,
    stripeTotalCents,
  };
}
