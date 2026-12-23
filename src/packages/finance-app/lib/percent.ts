export function roundPercentOneDecimal(
  numerator: number,
  denominator: number,
): number {
  return Math.round((numerator / denominator) * 1000) / 10;
}
