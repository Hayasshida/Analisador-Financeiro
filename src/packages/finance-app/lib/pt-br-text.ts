export function compareByNamePtBr(
  a: { readonly name: string; readonly createdAt: string; readonly id: string },
  b: { readonly name: string; readonly createdAt: string; readonly id: string },
): number {
  const byName = a.name.localeCompare(b.name, "pt-BR");
  if (byName !== 0) {
    return byName;
  }
  const byCreatedAt = a.createdAt.localeCompare(b.createdAt);
  if (byCreatedAt !== 0) {
    return byCreatedAt;
  }
  return a.id.localeCompare(b.id);
}

export function normalizePtBrText(value: string): string {
  return value.normalize("NFC").toLocaleLowerCase("pt-BR");
}
