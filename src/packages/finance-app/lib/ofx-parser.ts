import { AppError } from "./errors";
import { assertValidIsoDate } from "./financial-month";
import { normalizePtBrText } from "./named-entity-service";
import type { OfxVersion } from "./types";

export interface ParsedOfxTransaction {
  readonly importKey: string;
  readonly fitId: string | null;
  readonly occurredOn: string;
  readonly amountCents: number;
  readonly description: string;
}

export interface ParsedOfxDocument {
  readonly ofxVersion: OfxVersion;
  readonly detectedEncoding: string;
  readonly transactions: readonly ParsedOfxTransaction[];
}

function decodeOfxBytes(bytes: Uint8Array): {
  readonly text: string;
  readonly detectedEncoding: string;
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

  const headerPreview = new TextDecoder("latin1").decode(
    bytes.subarray(0, 1024),
  );
  const xmlEncodingMatch =
    /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(headerPreview);
  const charsetMatch = /^CHARSET\s*:\s*([^\r\n]+)/im.exec(headerPreview);
  const encodingMatch = /^ENCODING\s*:\s*([^\r\n]+)/im.exec(headerPreview);

  const declaredEncoding = (xmlEncodingMatch?.[1] ?? "").trim().toUpperCase();
  const charset = (charsetMatch?.[1] ?? "").trim().toUpperCase();
  const encoding = (encodingMatch?.[1] ?? "").trim().toUpperCase();

  const isLegacyLatin = (value: string) =>
    value === "1252" ||
    value === "WINDOWS-1252" ||
    value === "CP1252" ||
    value === "ISO-8859-1" ||
    value === "ISO8859-1" ||
    value === "8859-1" ||
    value === "LATIN1";

  if (
    isLegacyLatin(declaredEncoding) ||
    isLegacyLatin(charset) ||
    isLegacyLatin(encoding)
  ) {
    return {
      text: new TextDecoder("windows-1252").decode(bytes),
      detectedEncoding: "windows-1252",
    };
  }

  // Try strict UTF-8 first (covers UTF-8 declarations, OFX 2.x default, and CHARSET:NONE);
  // fall back to Windows-1252 when invalid UTF-8 byte sequences are encountered.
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

function cleanText(raw: string): string {
  return decodeXmlEntities(raw).replace(/\s+/g, " ").trim();
}

function extractLeafTagValue(block: string, tagName: string): string | null {
  const pattern = new RegExp(
    `<${tagName}(?:\\s[^>]*)?(\\/?)>([^<]*)(?:</${tagName}>)?`,
    "i",
  );
  const match = pattern.exec(block);
  if (!match || match[1] === "/") {
    return null;
  }
  const value = cleanText(match[2] ?? "");
  return value.length > 0 ? value : null;
}

function parseOfxDate(raw: string): string {
  const match =
    /^(\d{4})(\d{2})(\d{2})(?:\d{4,6}(?:\.\d+)?)?(?:\[[^\]]+\])?$/.exec(
      raw.trim(),
    );
  if (!match) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém data de lançamento inválida.",
    );
  }
  return assertValidIsoDate(`${match[1]}-${match[2]}-${match[3]}`);
}

function parseOfxAmountCents(raw: string, trnType: string | null): number {
  const trimmed = raw.trim();
  const match = /^([+-]?)(\d+)(?:([.,])(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém valor monetário inválido.",
    );
  }

  const explicitSign = match[1] ?? "";
  const wholePart = Number.parseInt(match[2]!, 10);
  const fracRaw = match[4] ?? "";

  // Reject non-zero sub-cent precision rather than silently rounding
  if (fracRaw.length > 2 && /[^0]/.test(fracRaw.slice(2))) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém valor monetário com mais de duas casas decimais.",
    );
  }

  const centsPart = Number.parseInt(`${fracRaw}00`.slice(0, 2), 10);
  const absCents = wholePart * 100 + centsPart;

  if (!Number.isSafeInteger(absCents) || absCents === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Arquivo OFX contém valor monetário inválido ou zerado.",
    );
  }

  let sign: 1 | -1;
  if (explicitSign === "-") {
    sign = -1;
  } else if (explicitSign === "+") {
    sign = 1;
  } else if (trnType?.toUpperCase() === "DEBIT") {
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
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `fallback:${hex}`;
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

  const openStmtCount = (ofxBody.match(/<STMTTRN\b[^>]*>/gi) ?? []).length;
  const closeStmtCount = (ofxBody.match(/<\/STMTTRN>/gi) ?? []).length;
  if (openStmtCount !== closeStmtCount) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo OFX está incompleto ou corrompido (bloco <STMTTRN> malformado).",
    );
  }

  const transactions: ParsedOfxTransaction[] = [];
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
    const amountCents = parseOfxAmountCents(trnAmt, trnType);
    const fitId = extractLeafTagValue(block, "FITID");
    const name = extractLeafTagValue(block, "NAME");
    const memo = extractLeafTagValue(block, "MEMO");
    const description = buildDescription(name, memo);
    const importKey = fitId
      ? `fitid:${fitId}`
      : await computeFallbackImportKey(occurredOn, amountCents, description);

    transactions.push({
      importKey,
      fitId,
      occurredOn,
      amountCents,
      description,
    });
    match = blockPattern.exec(ofxBody);
  }

  if (transactions.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O arquivo OFX não contém movimentações para importar.",
    );
  }

  return {
    ofxVersion,
    detectedEncoding,
    transactions,
  };
}
