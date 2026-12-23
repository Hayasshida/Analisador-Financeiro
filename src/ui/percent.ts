export function formatPercentPtBr(value: number): string {
  return `${String(value).replace(".", ",")}%`;
}
