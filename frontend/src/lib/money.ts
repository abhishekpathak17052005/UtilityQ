export type SupportedCurrency = "USD" | "EUR" | "GBP" | "INR";

const SUPPORTED_CURRENCIES: readonly SupportedCurrency[] = [
  "USD",
  "EUR",
  "GBP",
  "INR",
];

const LOCALE_BY_CURRENCY: Record<SupportedCurrency, string> = {
  USD: "en-US",
  EUR: "de-DE",
  GBP: "en-GB",
  INR: "en-IN",
};

export function assertCurrencyCode(currency: string): SupportedCurrency {
  const normalized = (currency || "").trim().toUpperCase();
  if (!SUPPORTED_CURRENCIES.includes(normalized as SupportedCurrency)) {
    throw new Error(
      `Invalid or missing ISO currency code "${currency}". Monetary values must carry an explicit supported currency.`
    );
  }
  return normalized as SupportedCurrency;
}

/**
 * Formats a monetary value strictly in its recorded ISO currency.
 * Never infers or swaps the currency symbol without an explicit conversion.
 */
export function formatMoney(
  amount: number,
  currency: SupportedCurrency,
  options?: { maximumFractionDigits?: number; showCode?: boolean }
): string {
  const code = assertCurrencyCode(currency);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const maxFrac = options?.maximumFractionDigits ?? 2;
  const formatted = new Intl.NumberFormat(LOCALE_BY_CURRENCY[code], {
    style: "currency",
    currency: code,
    minimumFractionDigits: maxFrac === 0 ? 0 : 2,
    maximumFractionDigits: maxFrac,
  }).format(safeAmount);
  return options?.showCode ? `${formatted} ${code}` : formatted;
}

/**
 * Formats an hourly billing rate with explicit ISO currency code.
 */
export function formatHourlyRate(
  rate: number,
  currency: SupportedCurrency
): string {
  return `${formatMoney(rate, currency, { maximumFractionDigits: 2 })}/hr`;
}

/**
 * Aggregates monetary amounts strictly grouped by ISO currency.
 * Prevents summing USD, INR, EUR, and GBP together without conversion.
 */
export function sumByCurrency(
  records: Array<{ amount: number; currency: SupportedCurrency }>
): Partial<Record<SupportedCurrency, number>> {
  const totals: Partial<Record<SupportedCurrency, number>> = {};
  for (const row of records) {
    const code = assertCurrencyCode(row.currency);
    const val = Number.isFinite(row.amount) ? row.amount : 0;
    totals[code] = Math.round(((totals[code] ?? 0) + val) * 100) / 100;
  }
  return totals;
}
