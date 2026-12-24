import { AppError } from "./errors";
import { assertValidIsoDate } from "./financial-month";
import { bytesToHex } from "./hex";
import { normalizePtBrText } from "./pt-br-text";
import type { OfxDetectedEncoding, OfxVersion } from "./types";

export interface ParsedOfxEntry {
  readonly importKey: string;
  readonly fitId: string | null;
  readonly occurredOn: string;
  readonly amountCents: number;
  readonly description: string;
}

export interface ParsedOfxDocument {
  readonly ofxVersion: OfxVersion;
  readonly detectedEncoding: OfxDetectedEncoding;
  readonly entries: readonly ParsedOfxEntry[];
}

const UNSIGNED_DEBIT_TRNTYPES = new Set([
  "DEBIT",
  "DIRECTDEBIT",
  "FEE",
  "SRVCHG",
  "CHECK",
  "CASH",
  "REPEATPMT",
]);

interface TextRange {
  readonly start: number;
  readonly end: number;
}

function findCreditCardStatementRanges(ofxBody: string): readonly TextRange[] {
  const searchable = ofxBody.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, (match) =>
    " ".repeat(match.length),
  );
  const ranges: TextRange[] = [];
  const pattern = /<(CCSTMTRS|CREDITCARDMSGSRSV1)\b[^>]*>[\s\S]*?<\/\1>/gi;
  let match = pattern.exec(searchable);
  while (match !== null) {
    ranges.push({
      start: match.index,
      end: match.index + match[0].length,
    });
    match = pattern.exec(searchable);
  }
  return ranges;
}

function isInsideAnyRange(
  index: number,
  ranges: readonly TextRange[],
): boolean {
  return ranges.some((range) => index >= range.start && index < range.end);
}

function isUtf8Label(value: string): boolean {
  return value === "UTF-8" || value === "UTF8" || value === "65001";
}

function isLegacyLatinLabel(value: string): boolean {
  return (
    value === "1252" ||
    value === "WINDOWS-1252" ||
    value === "CP1252" ||
    value === "ISO-8859-1" ||
    value === "ISO8859-1" ||
    value === "8859-1" ||
    value === "LATIN1"
  );
}

function decodeUtf8OrFallbackWindows1252(bytes: Uint8Array): {
  readonly text: string;
  readonly detectedEncoding: OfxDetectedEncoding;
} {
  try {
    return {
      text: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      detectedEncoding: "utf-8",
    };
  } catch {
    return {
      text: new TextDecoder("windows-1252").decode(bytes),
      detectedEncoding: "windows-1252",
    };
  }
}

function decodeOfxBytes(bytes: Uint8Array): {
  readonly text: string;
  readonly detectedEncoding: OfxDetectedEncoding;
} {
  if (bytes.byteLength === 0) {
    throw new AppError("VALIDATION_ERROR", "O arquivo OFX está vazio.");
  }

  // Handle BOMs first
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    return {
      text: new TextDecoder("utf-8").decode(bytes.subarray(3)),
      detectedEncoding: "utf-8",
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      text: new TextDecoder("utf-16le").decode(bytes.subarray(2)),
      detectedEncoding: "utf-16le",
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      text: new TextDecoder("utf-16be").decode(bytes.subarray(2)),
      detectedEncoding: "utf-16be",
    };
  }

  if (bytes.includes(0x00)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo selecionado não é um extrato OFX válido ou está corrompido.",
    );
  }

  const previewSlice = new TextDecoder("latin1").decode(
    bytes.subarray(0, 2048),
  );
  const ofxTagIndex = previewSlice.search(/<OFX\b/i);
  const headerSection =
    ofxTagIndex >= 0 ? previewSlice.slice(0, ofxTagIndex) : previewSlice;

  const xmlEncodingMatch =
    /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(headerSection);
  const encodingMatch =
    /(?:^|[\r\n\s])ENCODING\s*:\s*([^\r\n\s]+)/i.exec(headerSection);
  const charsetMatch =
    /(?:^|[\r\n\s])CHARSET\s*:\s*([^\r\n\s]+)/i.exec(headerSection);

  const xmlEncoding = (xmlEncodingMatch?.[1] ?? "").trim().toUpperCase();
  const encoding = (encodingMatch?.[1] ?? "").trim().toUpperCase();
  const charset = (charsetMatch?.[1] ?? "").trim().toUpperCase();

  // Per OFX 1.03 and XML 1.0, explicit UTF-8 in <?xml encoding=?> or ENCODING:UTF-8
  // takes precedence over legacy CHARSET headers.
  if (isUtf8Label(xmlEncoding) || isUtf8Label(encoding)) {
    return decodeUtf8OrFallbackWindows1252(bytes);
  }

  if (
    isLegacyLatinLabel(xmlEncoding) ||
    isLegacyLatinLabel(encoding) ||
    isLegacyLatinLabel(charset)
  ) {
    return {
      text: new TextDecoder("windows-1252").decode(bytes),
      detectedEncoding: "windows-1252",
    };
  }

  return decodeUtf8OrFallbackWindows1252(bytes);
}

function decodeXmlEntities(raw: string): string {
  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      switch (entity) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default: {
          const codePoint =
            entity.startsWith("#x") || entity.startsWith("#X")
              ? Number.parseInt(entity.slice(2), 16)
              : Number.parseInt(entity.slice(1), 10);
          if (
            Number.isInteger(codePoint) &&
            codePoint > 0 &&
            codePoint <= 0x10ffff
          ) {
            return String.fromCodePoint(codePoint);
          }
          return match;
        }
      }
    },
  );
}

function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function extractLeafTagValue(block: string, tagName: string): string | null {
  const pattern = new RegExp(
    `<${tagName}(?:\\s[^>]*?)?(\\/?)>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([^<]*))(?:</${tagName}>)?`,
    "i",
  );
  const match = pattern.exec(block);
  if (!match || match[1] === "/") {
    return null;
  }
  const cdataContent = match[2];
  const plainContent = match[3];
  const value =
    cdataContent !== undefined
      ? collapseWhitespace(cdataContent)
      : collapseWhitespace(decodeXmlEntities(plainContent ?? ""));
  return value.length > 0 ? value : null;
}

function assertWellFormedOfx2Xml(ofxBody: string): void {
  // Strip CDATA sections before checking tag balance so literal '<' inside CDATA is ignored
  const withoutCdata = ofxBody.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const stack: string[] = [];
  const tagPattern = /<(\/?)([A-Za-z_][\w.:-]*)(?:\s[^>]*?)?(\/?)>/g;
  let match = tagPattern.exec(withoutCdata);

  while (match !== null) {
    const isClosing = match[1] === "/";
    const tagName = match[2]!.toUpperCase();
    const isSelfClosing = match[3] === "/";

    if (isClosing) {
      if (isSelfClosing || stack.length === 0 || stack[stack.length - 1] !== tagName) {
        throw new AppError(
          "VALIDATION_ERROR",
          "O arquivo OFX 2.x (XML) está incompleto ou corrompido.",
        );
      }
      stack.pop();
    } else if (!isSelfClosing) {
      stack.push(tagName);
    }

    match = tagPattern.exec(withoutCdata);
  }

  if (stack.length > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo OFX 2.x (XML) está incompleto ou corrompido.",
    );
  }
}

function parseOfxDate(raw: string): string {
  const match =
    /^(\d{4})(\d{2})(\d{2})(?:\d{2}(?:\d{2}(?:\d{2}(?:\.\d+)?)?)?)?(?:\s*\[[^\]]+\])?$/.exec(
      raw.trim(),
    );
  if (!match) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém data de Lançamento inválida.",
    );
  }
  try {
    return assertValidIsoDate(`${match[1]}-${match[2]}-${match[3]}`);
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém data de Lançamento inválida.",
    );
  }
}

function splitUnsignedDecimalParts(unsignedRaw: string): {
  readonly wholeDigits: string;
  readonly fracDigits: string;
} | null {
  // Pure integer or simple decimal with '.' or ',' (including leading decimal like .50 or ,50)
  const simpleMatch = /^(\d*)(?:([.,])(\d+))?$/.exec(unsignedRaw);
  if (simpleMatch) {
    const whole = simpleMatch[1] ?? "";
    const frac = simpleMatch[3] ?? "";
    if (whole.length === 0 && frac.length === 0) {
      return null;
    }
    return {
      wholeDigits: whole || "0",
      fracDigits: frac,
    };
  }

  // Grouped thousands with explicit decimal separator: e.g. 1.500,00 or 1,500.00
  const brGroupedMatch = /^(\d{1,3}(?:\.\d{3})+),(\d+)$/.exec(unsignedRaw);
  if (brGroupedMatch) {
    return {
      wholeDigits: brGroupedMatch[1]!.replace(/\./g, ""),
      fracDigits: brGroupedMatch[2]!,
    };
  }

  const usGroupedMatch = /^(\d{1,3}(?:,\d{3})+)\.(\d+)$/.exec(unsignedRaw);
  if (usGroupedMatch) {
    return {
      wholeDigits: usGroupedMatch[1]!.replace(/,/g, ""),
      fracDigits: usGroupedMatch[2]!,
    };
  }

  return null;
}

function parseOfxAmountCents(
  raw: string,
  trnType: string | null,
  isCreditCardStatement: boolean,
): number {
  const trimmed = raw.trim();
  const signMatch = /^([+-]?)(.+)$/.exec(trimmed);
  if (!signMatch) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém valor monetário inválido.",
    );
  }

  const explicitSign = signMatch[1] ?? "";
  const unsignedPart = signMatch[2]!.trim();
  const parts = splitUnsignedDecimalParts(unsignedPart);
  if (!parts) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém valor monetário inválido.",
    );
  }

  // Reject non-zero sub-cent precision rather than silently rounding
  if (parts.fracDigits.length > 2 && /[^0]/.test(parts.fracDigits.slice(2))) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém valor monetário com mais de duas casas decimais.",
    );
  }

  const wholePart = Number.parseInt(parts.wholeDigits, 10);
  const centsPart = Number.parseInt(`${parts.fracDigits}00`.slice(0, 2), 10);
  const absCents = wholePart * 100 + centsPart;

  if (!Number.isSafeInteger(absCents) || absCents === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém valor monetário inválido ou zerado.",
    );
  }

  const normalizedTrnType = trnType?.toUpperCase() ?? null;
  let sign: 1 | -1;
  if (explicitSign === "-") {
    sign = -1;
  } else if (explicitSign === "+") {
    sign = 1;
  } else if (
    normalizedTrnType !== null &&
    (UNSIGNED_DEBIT_TRNTYPES.has(normalizedTrnType) ||
      (normalizedTrnType === "PAYMENT" && !isCreditCardStatement))
  ) {
    sign = -1;
  } else {
    sign = 1;
  }

  return sign * absCents;
}

function buildDescription(name: string | null, memo: string | null): string {
  if (name && memo) {
    const normalizedName = normalizePtBrText(name);
    const normalizedMemo = normalizePtBrText(memo);
    if (normalizedName === normalizedMemo) {
      return memo;
    }
    if (normalizedMemo.includes(normalizedName)) {
      return memo;
    }
    if (normalizedName.includes(normalizedMemo)) {
      return name;
    }
    return `${name} - ${memo}`;
  }
  return memo ?? name ?? "Lançamento OFX";
}

const textEncoder = new TextEncoder();

async function computeFallbackImportKey(
  occurredOn: string,
  amountCents: number,
  description: string,
): Promise<string> {
  const normalizedDescription = normalizePtBrText(
    description.trim().replace(/\s+/g, " "),
  );
  const canonical = `${occurredOn}|${amountCents}|${normalizedDescription}`;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(canonical),
  );
  return `fallback:${bytesToHex(new Uint8Array(digest))}`;
}

export async function parseOfxDocument(
  bytes: Uint8Array,
): Promise<ParsedOfxDocument> {
  const { text, detectedEncoding } = decodeOfxBytes(bytes);
  if (!text.trim()) {
    throw new AppError("VALIDATION_ERROR", "O arquivo OFX está vazio.");
  }

  const withoutComments = text.replace(/<!--[\s\S]*?-->/g, "");
  const ofxVersion: OfxVersion = /^\s*<\?(?:xml|OFX)\b/i.test(withoutComments)
    ? "2.x"
    : "1.x";

  const openOfxMatch = /<OFX\b[^>]*>/i.exec(withoutComments);
  if (!openOfxMatch) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo selecionado não é um extrato OFX válido.",
    );
  }

  const closeOfxMatch = /<\/OFX>/i.exec(
    withoutComments.slice(openOfxMatch.index + openOfxMatch[0].length),
  );
  if (!closeOfxMatch) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo OFX está incompleto ou corrompido (tag </OFX> ausente).",
    );
  }

  const ofxBody = withoutComments.slice(
    openOfxMatch.index + openOfxMatch[0].length,
    openOfxMatch.index + openOfxMatch[0].length + closeOfxMatch.index,
  );

  if (ofxVersion === "2.x") {
    assertWellFormedOfx2Xml(ofxBody);
  }

  const openStmtCount = (ofxBody.match(/<STMTTRN\b[^>]*>/gi) ?? []).length;
  const closeStmtCount = (ofxBody.match(/<\/STMTTRN>/gi) ?? []).length;
  if (openStmtCount !== closeStmtCount) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo OFX está incompleto ou corrompido (bloco <STMTTRN> malformado).",
    );
  }

  const creditCardStatementRanges = findCreditCardStatementRanges(ofxBody);
  const entries: ParsedOfxEntry[] = [];
  const blockPattern = /<STMTTRN\b[^>]*>([\s\S]*?)<\/STMTTRN>/gi;
  let match = blockPattern.exec(ofxBody);
  while (match !== null) {
    const block = match[1]!;
    if (/<STMTTRN\b/i.test(block)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "O arquivo OFX está incompleto ou corrompido (bloco <STMTTRN> malformado).",
      );
    }

    const dtPosted = extractLeafTagValue(block, "DTPOSTED");
    const trnAmt = extractLeafTagValue(block, "TRNAMT");
    if (!dtPosted || !trnAmt) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Arquivo OFX contém movimentação incompleta.",
      );
    }

    const trnType = extractLeafTagValue(block, "TRNTYPE");
    const occurredOn = parseOfxDate(dtPosted);
    const isCreditCardStatement = isInsideAnyRange(
      match.index,
      creditCardStatementRanges,
    );
    const amountCents = parseOfxAmountCents(
      trnAmt,
      trnType,
      isCreditCardStatement,
    );
    const fitId = extractLeafTagValue(block, "FITID");
    const name = extractLeafTagValue(block, "NAME");
    const memo = extractLeafTagValue(block, "MEMO");
    const description = buildDescription(name, memo);
    const importKey = fitId
      ? `fitid:${fitId}`
      : await computeFallbackImportKey(occurredOn, amountCents, description);

    entries.push({
      importKey,
      fitId,
      occurredOn,
      amountCents,
      description,
    });
    match = blockPattern.exec(ofxBody);
  }

  if (entries.length !== openStmtCount) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo OFX está incompleto ou corrompido (bloco <STMTTRN> malformado).",
    );
  }

  if (entries.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo OFX não contém movimentações para importar.",
    );
  }

  return {
    ofxVersion,
    detectedEncoding,
    entries,
  };
}
