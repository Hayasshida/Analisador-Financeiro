const WINDOWS_1252_EXTRAS: Readonly<Record<number, number>> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

export function encodeWindows1252(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f || (code >= 0xa0 && code <= 0xff)) {
      bytes[i] = code;
      continue;
    }
    const mapped = WINDOWS_1252_EXTRAS[code];
    if (mapped === undefined) {
      throw new Error(
        `Character U+${code.toString(16).toUpperCase()} is not representable in Windows-1252`,
      );
    }
    bytes[i] = mapped;
  }
  return bytes;
}

export function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Realistic Brazilian bank OFX 1.x (SGML without closing leaf tags, Windows-1252).
 */
const OFX_1X_ITAU_WINDOWS1252_TEXT = [
  "OFXHEADER:100",
  "DATA:OFXSGML",
  "VERSION:102",
  "SECURITY:NONE",
  "ENCODING:USASCII",
  "CHARSET:1252",
  "COMPRESSION:NONE",
  "OLDFILEUID:NONE",
  "NEWFILEUID:NONE",
  "",
  "<OFX>",
  "<SIGNONMSGSRSV1>",
  "<SONRS>",
  "<STATUS>",
  "<CODE>0",
  "<SEVERITY>INFO",
  "</STATUS>",
  "<DTSERVER>20260331120000[-3:BRT]",
  "<LANGUAGE>POR",
  "</SONRS>",
  "</SIGNONMSGSRSV1>",
  "<BANKMSGSRSV1>",
  "<STMTTRNRS>",
  "<TRNUID>1001",
  "<STMTRS>",
  "<CURDEF>BRL",
  "<BANKACCTFROM>",
  "<BANKID>0341",
  "<ACCTID>12345-6",
  "<ACCTTYPE>CHECKING",
  "</BANKACCTFROM>",
  "<BANKTRANLIST>",
  "<DTSTART>20260301000000[-3:BRT]",
  "<DTEND>20260320235959[-3:BRT]",
  "<STMTTRN>",
  "<TRNTYPE>DEBIT",
  "<DTPOSTED>20260310120000[-3:BRT]",
  "<TRNAMT>-150.50",
  "<FITID>20260310001",
  "<MEMO>COMPRA PÃO DE AÇÚCAR",
  "</STMTTRN>",
  "<STMTTRN>",
  "<TRNTYPE>CREDIT",
  "<DTPOSTED>20260315080000[-3:BRT]",
  "<TRNAMT>4500.00",
  "<FITID>20260315002",
  "<MEMO>SALÁRIO EMPRESA LTDA",
  "</STMTTRN>",
  "<STMTTRN>",
  "<TRNTYPE>PAYMENT",
  "<DTPOSTED>20260318193000[-3:BRT]",
  "<TRNAMT>-89.90",
  "<FITID>20260318003",
  "<MEMO>FARMÁCIA SÃO JOSÉ – FILIAL",
  "</STMTTRN>",
  "</BANKTRANLIST>",
  "</STMTRS>",
  "</STMTTRNRS>",
  "</BANKMSGSRSV1>",
  "</OFX>",
].join("\r\n");

export const OFX_1X_ITAU_WINDOWS1252_BYTES = encodeWindows1252(
  OFX_1X_ITAU_WINDOWS1252_TEXT,
);

/**
 * Overlapping Brazilian bank OFX 1.x statement: repeats 2 FITIDs from above and adds 1 new entry.
 */
export const OFX_1X_OVERLAPPING_WINDOWS1252_BYTES = encodeWindows1252(
  [
    "OFXHEADER:100",
    "DATA:OFXSGML",
    "VERSION:102",
    "SECURITY:NONE",
    "ENCODING:USASCII",
    "CHARSET:1252",
    "COMPRESSION:NONE",
    "OLDFILEUID:NONE",
    "NEWFILEUID:NONE",
    "",
    "<OFX>",
    "<BANKMSGSRSV1>",
    "<STMTTRNRS>",
    "<STMTRS>",
    "<CURDEF>BRL",
    "<BANKTRANLIST>",
    "<STMTTRN>",
    "<TRNTYPE>DEBIT",
    "<DTPOSTED>20260310120000[-3:BRT]",
    "<TRNAMT>-150.50",
    "<FITID>20260310001",
    "<MEMO>COMPRA PÃO DE AÇÚCAR",
    "</STMTTRN>",
    "<STMTTRN>",
    "<TRNTYPE>PAYMENT",
    "<DTPOSTED>20260318193000[-3:BRT]",
    "<TRNAMT>-89.90",
    "<FITID>20260318003",
    "<MEMO>FARMÁCIA SÃO JOSÉ – FILIAL",
    "</STMTTRN>",
    "<STMTTRN>",
    "<TRNTYPE>DEBIT",
    "<DTPOSTED>20260322141500[-3:BRT]",
    "<TRNAMT>-32.00",
    "<FITID>20260322004",
    "<MEMO>ESTACIONAMENTO AÇOUGUE CENTRAL",
    "</STMTTRN>",
    "</BANKTRANLIST>",
    "</STMTRS>",
    "</STMTTRNRS>",
    "</BANKMSGSRSV1>",
    "</OFX>",
  ].join("\r\n"),
);

/**
 * Realistic OFX 2.x XML (UTF-8) credit card statement with XML entities and NAME + MEMO.
 */
export const OFX_2X_NUBANK_UTF8_BYTES = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="220" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
  <SIGNONMSGSRSV1>
    <SONRS>
      <STATUS>
        <CODE>0</CODE>
        <SEVERITY>INFO</SEVERITY>
      </STATUS>
      <DTSERVER>20260331100000[0:GMT]</DTSERVER>
      <LANGUAGE>POR</LANGUAGE>
    </SONRS>
  </SIGNONMSGSRSV1>
  <CREDITCARDMSGSRSV1>
    <CCSTMTTRNRS>
      <TRNUID>1</TRNUID>
      <CCSTMTRS>
        <CURDEF>BRL</CURDEF>
        <BANKTRANLIST>
          <DTSTART>20260301</DTSTART>
          <DTEND>20260331</DTEND>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20260312000000[0:GMT]</DTPOSTED>
            <TRNAMT>-42.75</TRNAMT>
            <FITID>nu-20260312-01</FITID>
            <NAME>Café &amp; Companhia</NAME>
            <MEMO>Parcela 1/1</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CREDIT</TRNTYPE>
            <DTPOSTED>20260314153000[-3:BRT]</DTPOSTED>
            <TRNAMT>+19.90</TRNAMT>
            <FITID>nu-20260314-02</FITID>
            <NAME>Estorno Assinatura</NAME>
            <MEMO>Estorno Assinatura</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </CCSTMTRS>
    </CCSTMTTRNRS>
  </CREDITCARDMSGSRSV1>
</OFX>
`);

/**
 * OFX 1.x without FITID (tests deterministic fallback key and Brazilian quirks like comma decimal).
 */
export const OFX_NO_FITID_WINDOWS1252_BYTES = encodeWindows1252(
  [
    "OFXHEADER:100",
    "DATA:OFXSGML",
    "VERSION:102",
    "ENCODING:USASCII",
    "CHARSET:1252",
    "",
    "<OFX>",
    "<BANKMSGSRSV1>",
    "<STMTTRNRS>",
    "<STMTRS>",
    "<BANKTRANLIST>",
    "<STMTTRN>",
    "<TRNTYPE>DEBIT",
    "<DTPOSTED>20260311",
    "<TRNAMT>-45,90",
    "<MEMO>CAFÉ   AÇOUGUE CENTRAL",
    "</STMTTRN>",
    "<STMTTRN>",
    "<TRNTYPE>DEBIT",
    "<DTPOSTED>20260312",
    "<TRNAMT>25.00",
    "<FITID>",
    "<MEMO>Tarifa Bancária",
    "</STMTTRN>",
    "</BANKTRANLIST>",
    "</STMTRS>",
    "</STMTTRNRS>",
    "</BANKMSGSRSV1>",
    "</OFX>",
  ].join("\n"),
);

/**
 * Reimport variant of the no-FITID statement: different casing/whitespace on description + 1 new item.
 */
export const OFX_NO_FITID_REIMPORT_VARIANT_BYTES = encodeWindows1252(
  [
    "OFXHEADER:100",
    "DATA:OFXSGML",
    "VERSION:102",
    "ENCODING:USASCII",
    "CHARSET:1252",
    "",
    "<OFX>",
    "<BANKMSGSRSV1>",
    "<STMTTRNRS>",
    "<STMTRS>",
    "<BANKTRANLIST>",
    "<STMTTRN>",
    "<TRNTYPE>DEBIT",
    "<DTPOSTED>20260311",
    "<TRNAMT>-45.90",
    "<MEMO>  café açougue   central ",
    "</STMTTRN>",
    "<STMTTRN>",
    "<TRNTYPE>CREDIT",
    "<DTPOSTED>20260319",
    "<TRNAMT>120.00",
    "<MEMO>Reembolso João",
    "</STMTTRN>",
    "</BANKTRANLIST>",
    "</STMTRS>",
    "</STMTTRNRS>",
    "</BANKMSGSRSV1>",
    "</OFX>",
  ].join("\n"),
);

export const OFX_EMPTY_TRANSACTIONS_BYTES = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <CURDEF>BRL</CURDEF>
        <BANKTRANLIST>
          <DTSTART>20260301</DTSTART>
          <DTEND>20260331</DTEND>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`);
