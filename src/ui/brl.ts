export type ParseBrlResult =
  | { readonly ok: true; readonly value: number | null }
  | { readonly ok: false; readonly error: string };

const INVALID_INCOME_MESSAGE =
  "Informe uma renda mensal válida em R$ (ex.: 5.000,00) ou deixe em branco.";

function formatThousandsPtBr(integerDigits: string): string {
  return integerDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatCentsForInput(cents: number | null): string {
  if (cents === null) {
    return "";
  }
  const integerPart = Math.trunc(cents / 100);
  const decimalPart = Math.abs(cents % 100);
  return `${formatThousandsPtBr(String(integerPart))},${String(decimalPart).padStart(2, "0")}`;
}

export function formatCentsAsBrl(cents: number): string {
  return `R$ ${formatCentsForInput(cents)}`;
}

export function parseBrlInputToCents(raw: string): ParseBrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }

  const withoutPrefix = trimmed.replace(/^R\$\s*/i, "").trim();
  if (!withoutPrefix || withoutPrefix.startsWith("-")) {
    return { ok: false, error: INVALID_INCOME_MESSAGE };
  }

  let integerDigits: string;
  let decimalDigits: string;

  if (withoutPrefix.includes(",")) {
    const parts = withoutPrefix.split(",");
    if (parts.length !== 2) {
      return { ok: false, error: INVALID_INCOME_MESSAGE };
    }
    const [rawInt = "", rawDec = ""] = parts;
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(rawInt)) {
      return { ok: false, error: INVALID_INCOME_MESSAGE };
    }
    if (!/^\d{1,2}$/.test(rawDec)) {
      return { ok: false, error: INVALID_INCOME_MESSAGE };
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
      return { ok: false, error: INVALID_INCOME_MESSAGE };
    }
  } else if (/^\d+$/.test(withoutPrefix)) {
    integerDigits = withoutPrefix;
    decimalDigits = "00";
  } else {
    return { ok: false, error: INVALID_INCOME_MESSAGE };
  }

  const reais = Number.parseInt(integerDigits, 10);
  const centavos = Number.parseInt(decimalDigits, 10);
  const totalCents = reais * 100 + centavos;

  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    return { ok: false, error: INVALID_INCOME_MESSAGE };
  }

  return { ok: true, value: totalCents };
}
