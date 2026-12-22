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

export function parseOptionalNonNegativeBrlCents(raw: string): ParseBrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }

  const withoutPrefix = trimmed.replace(/^R\$\s*/i, "").trim();
  if (!withoutPrefix || withoutPrefix.startsWith("-")) {
    return { ok: false };
  }

  let integerDigits: string;
  let decimalDigits: string;

  if (withoutPrefix.includes(",")) {
    const parts = withoutPrefix.split(",");
    if (parts.length !== 2) {
      return { ok: false };
    }
    const [rawInt = "", rawDec = ""] = parts;
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(rawInt)) {
      return { ok: false };
    }
    if (!/^\d{1,2}$/.test(rawDec)) {
      return { ok: false };
    }
    integerDigits = rawInt.replace(/\./g, "");
    decimalDigits = rawDec.padEnd(2, "0");
  } else if (withoutPrefix.includes(".")) {
    if (/^\d+\.\d{1,2}$/.test(withoutPrefix)) {
      const [rawInt = "", rawDec = ""] = withoutPrefix.split(".");
      integerDigits = rawInt;
      decimalDigits = rawDec.padEnd(2, "0");
    } else if (/^\d{1,3}(?:\.\d{3})+$/.test(withoutPrefix)) {
      integerDigits = withoutPrefix.replace(/\./g, "");
      decimalDigits = "00";
    } else {
      return { ok: false };
    }
  } else if (/^\d+$/.test(withoutPrefix)) {
    integerDigits = withoutPrefix;
    decimalDigits = "00";
  } else {
    return { ok: false };
  }

  const reais = Number.parseInt(integerDigits, 10);
  const centavos = Number.parseInt(decimalDigits, 10);
  const totalCents = reais * 100 + centavos;

  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    return { ok: false };
  }

  return { ok: true, value: totalCents };
}
