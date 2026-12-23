export const UNASSIGNED_FILTER_VALUE = "__unassigned__";

export function decodeTriStateFilter(raw: string): string | null | undefined {
  if (raw === "") {
    return undefined;
  }
  if (raw === UNASSIGNED_FILTER_VALUE) {
    return null;
  }
  return raw;
}
