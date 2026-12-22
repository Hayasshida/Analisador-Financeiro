export function normalizeAmountCents(valueInReais: number): number {
  if (!Number.isFinite(valueInReais)) {
    throw new RangeError("Amount must be a finite number");
  }
  return Math.round(valueInReais * 100);
}

export function formatBrlFromCents(amountCents: number): string {
  const sign = amountCents < 0 ? "-" : "";
  const absCents = Math.abs(amountCents);
  const whole = Math.floor(absCents / 100);
  const fraction = String(absCents % 100).padStart(2, "0");
  return `${sign}R$ ${whole},${fraction}`;
}
