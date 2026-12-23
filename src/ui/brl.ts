export type ParseBrlResult =
  | { readonly ok: true; readonly value: number | null }
  | { readonly ok: false };

function formatThousandsPtBr(integerDigits: string): string {
  return integerDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatCentsForInput(cents: number | null): string {
  if (cents === null) {
    return "";
  }
  const sign = cents < 0 ? "-" : "";
  const absCents = Math.abs(cents);
  const integerPart = Math.trunc(absCents / 100);
  const decimalPart = absCents % 100;
  return `${sign}${formatThousandsPtBr(String(integerPart))},${String(decimalPart).padStart(2, "0")}`;
}

export function formatCentsAsBrl(cents: number): string {
  if (cents < 0) {
    return `-R$ ${formatCentsForInput(Math.abs(cents))}`;
  }
  return `R$ ${formatCentsForInput(cents)}`;
}

function parseUnsignedBrlMagnitude(raw: string): number | null {
  if (!raw || raw.startsWith("-") || raw.startsWith("+")) {
    return null;
  }

  let integerDigits: string;
  let decimalDigits: string;

  if (raw.includes(",")) {
    const parts = raw.split(",");
    if (parts.length !== 2) {
      return null;
    }
    const [rawInt = "", rawDec = ""] = parts;
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(rawInt)) {
      return null;
    }
    if (!/^\d{1,2}$/.test(rawDec)) {
      return null;
    }
    integerDigits = rawInt.replace(/\./g, "");
    decimalDigits = rawDec.padEnd(2, "0");
  } else if (raw.includes(".")) {
    if (/^\d+\.\d{1,2}$/.test(raw)) {
      const [rawInt = "", rawDec = ""] = raw.split(".");
      integerDigits = rawInt;
      decimalDigits = rawDec.padEnd(2, "0");
    } else if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
      integerDigits = raw.replace(/\./g, "");
      decimalDigits = "00";
    } else {
      return null;
    }
  } else if (/^\d+$/.test(raw)) {
    integerDigits = raw;
    decimalDigits = "00";
  } else {
    return null;
  }

  const reais = Number.parseInt(integerDigits, 10);
  const centavos = Number.parseInt(decimalDigits, 10);
  const totalCents = reais * 100 + centavos;

  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    return null;
  }

  return totalCents;
}

export function parseOptionalNonNegativeBrlCents(raw: string): ParseBrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }

  const withoutPrefix = trimmed.replace(/^R\$\s*/i, "").trim();
  const totalCents = parseUnsignedBrlMagnitude(withoutPrefix);
  if (totalCents === null) {
    return { ok: false };
  }

  return { ok: true, value: totalCents };
}

export function parsePositiveBrlCents(raw: string): number | null {
  const parsed = parseOptionalNonNegativeBrlCents(raw);
  if (!parsed.ok || parsed.value === null || parsed.value <= 0) {
    return null;
  }
  return parsed.value;
}

export function parseOptionalSignedBrlCents(raw: string): ParseBrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }

  let isNegative = false;
  let rest = trimmed;

  if (rest.startsWith("-")) {
    isNegative = true;
    rest = rest.slice(1).trim();
  }

  rest = rest.replace(/^R\$\s*/i, "").trim();

  if (!isNegative && rest.startsWith("-")) {
    isNegative = true;
    rest = rest.slice(1).trim();
  }

  const totalCents = parseUnsignedBrlMagnitude(rest);
  if (totalCents === null) {
    return { ok: false };
  }

  const signedCents = isNegative && totalCents > 0 ? -totalCents : totalCents;
  if (!Number.isSafeInteger(signedCents)) {
    return { ok: false };
  }

  return { ok: true, value: signedCents };
}
