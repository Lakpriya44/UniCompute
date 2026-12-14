export interface CreditPackage {
  credits: number;
  priceCents: number;
}

/** Purchasable top-up packages. Prices are in the smallest unit of PAYMENT_CURRENCY. */
export const CREDIT_PACKAGES: CreditPackage[] = [
  { credits: 100, priceCents: 500 },
  { credits: 250, priceCents: 1100 },
  { credits: 500, priceCents: 2000 },
];

export const findPackage = (credits: number) => CREDIT_PACKAGES.find((p) => p.credits === credits);
