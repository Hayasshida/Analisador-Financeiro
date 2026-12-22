import { formatBrlFromCents, normalizeAmountCents } from "./lib/impl";

export function formatMoney(valueInReais: number): string {
  const cents = normalizeAmountCents(valueInReais);
  return formatBrlFromCents(cents);
}
