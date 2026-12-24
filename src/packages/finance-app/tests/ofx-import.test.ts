import { describe, expect, it } from "vitest";
import {
  encodeUtf8,
  encodeWindows1252,
  OFX_1X_ITAU_WINDOWS1252_BYTES,
  OFX_1X_OVERLAPPING_WINDOWS1252_BYTES,
  OFX_2X_NUBANK_UTF8_BYTES,
  OFX_EMPTY_ENTRIES_BYTES,
  OFX_NO_FITID_REIMPORT_VARIANT_BYTES,
  OFX_NO_FITID_WINDOWS1252_BYTES,
} from "../../../test/ofx-fixtures";
import { useTestDatabase } from "../../../test/test-db";
import { AppError, createApp } from "../index";

const createTestDb = useTestDatabase();

async function createAuthenticatedFixture() {
  const db = createTestDb();
  const app = await createApp(db);
  await app.auth.register({
    name: "Ana Silva",
    username: "ana",
    password: "senha-forte-123",
  });
  const user = await app.auth.login({
    username: "ana",
    password: "senha-forte-123",
  });
  const account = await app.bankAccounts.create({
    name: "Conta Itaú",
    institution: "Itaú",
    accountType: "checking",
    initialBalanceCents: 100_000,
  });
  const maria = await app.people.create({ name: "Maria" });
  const categories = await app.categories.list();
  const alimentacao = categories.find((c) => c.name === "Alimentação")!;
  const salario = categories.find((c) => c.name === "Salário")!;

  return { app, db, user, account, maria, alimentacao, salario };
}

describe("Importação OFX: parsing, deduplicação e gravação", () => {
  it("requires authentication for preview and confirm", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await expect(
      app.ofxImport.preview({
        bankAccountId: "acc-1",
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
      }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    await expect(
      app.ofxImport.confirm({
        bankAccountId: "acc-1",
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
      }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("parses OFX 1.x SGML in Windows-1252 preserving pt-BR accents, previews new items, confirms atomically, and updates Conta Bancária balance", async () => {
    const { app, account } = await createAuthenticatedFixture();

    const preview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });

    expect(preview.bankAccountId).toBe(account.id);
    expect(preview.ofxVersion).toBe("1.x");
    expect(preview.detectedEncoding).toBe("windows-1252");
    expect(preview.totalItems).toBe(3);
    expect(preview.duplicateItems).toEqual([]);
    expect(preview.newItems).toEqual([
      {
        importKey: "fitid:20260310001",
        fitId: "20260310001",
        occurredOn: "2026-03-10",
        amountCents: -15_050,
        description: "COMPRA PÃO DE AÇÚCAR",
      },
      {
        importKey: "fitid:20260315002",
        fitId: "20260315002",
        occurredOn: "2026-03-15",
        amountCents: 450_000,
        description: "SALÁRIO EMPRESA LTDA",
      },
      {
        importKey: "fitid:20260318003",
        fitId: "20260318003",
        occurredOn: "2026-03-18",
        amountCents: -8_990,
        description: "FARMÁCIA SÃO JOSÉ – FILIAL",
      },
    ]);

    // Preview must not write anything to the database
    expect(await app.entries.list()).toEqual([]);

    const result = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });

    expect(result.bankAccountId).toBe(account.id);
    expect(result.skippedDuplicatesCount).toBe(0);
    expect(result.importedEntries).toHaveLength(3);
    expect(result.importedEntries.map((e) => e.source)).toEqual([
      "ofx",
      "ofx",
      "ofx",
    ]);
    expect(result.importedEntries.map((e) => e.importKey)).toEqual([
      "fitid:20260310001",
      "fitid:20260315002",
      "fitid:20260318003",
    ]);

    // Conta Bancária balance updated: 1000.00 - 150.50 + 4500.00 - 89.90 = 5259.60
    const accounts = await app.bankAccounts.list();
    expect(accounts[0]?.currentBalanceCents).toBe(525_960);
  });

  it("parses OFX 2.x XML in UTF-8 (credit card statements, XML entities, CDATA, NAME+MEMO) and handles ENCODING:UTF-8 precedence, decimals, unsigned debits, and CHARSET:NONE fallback", async () => {
    const { app, account } = await createAuthenticatedFixture();

    const ofx2Preview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: OFX_2X_NUBANK_UTF8_BYTES,
    });

    expect(ofx2Preview.ofxVersion).toBe("2.x");
    expect(ofx2Preview.detectedEncoding).toBe("utf-8");
    expect(ofx2Preview.newItems).toEqual([
      {
        importKey: "fitid:nu-20260312-01",
        fitId: "nu-20260312-01",
        occurredOn: "2026-03-12",
        amountCents: -4_275,
        description: "Café & Companhia - Parcela 1/1",
      },
      {
        importKey: "fitid:nu-20260314-02",
        fitId: "nu-20260314-02",
        occurredOn: "2026-03-14",
        amountCents: 1_990,
        description: "Estorno Assinatura",
      },
    ]);

    // OFX 2.x XML with CDATA and self-closing empty FITID
    const cdataBytes = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
    <STMTTRN>
      <TRNTYPE>DEBIT</TRNTYPE>
      <DTPOSTED>2026031610 [-3:BRT]</DTPOSTED>
      <TRNAMT>-.50</TRNAMT>
      <FITID />
      <MEMO><![CDATA[Café & <Cia>]]></MEMO>
    </STMTTRN>
  </BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`);

    const cdataPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: cdataBytes,
    });
    expect(cdataPreview.newItems).toHaveLength(1);
    expect(cdataPreview.newItems[0]).toMatchObject({
      fitId: null,
      occurredOn: "2026-03-16",
      amountCents: -50,
      description: "Café & <Cia>",
    });
    expect(cdataPreview.newItems[0]?.importKey).toMatch(/^fallback:[0-9a-f]{64}$/);

    // OFX 1.x where ENCODING:UTF-8 takes precedence over legacy CHARSET:1252
    const utf8PrecedenceBytes = encodeUtf8(
      [
        "OFXHEADER:100 DATA:OFXSGML VERSION:102 ENCODING:UTF-8 CHARSET:1252",
        "<OFX><BANKTRANLIST><STMTTRN>",
        "<TRNTYPE>DEBIT",
        "<DTPOSTED>20260317120000 [-3:BRT]",
        "<TRNAMT>-1.500,25",
        "<FITID>utf8-prec-1",
        "<MEMO>Pão de Açúcar – São Paulo",
        "</STMTTRN></BANKTRANLIST></OFX>",
      ].join("\n"),
    );
    const utf8PrecPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: utf8PrecedenceBytes,
    });
    expect(utf8PrecPreview.detectedEncoding).toBe("utf-8");
    expect(utf8PrecPreview.newItems[0]).toEqual({
      importKey: "fitid:utf8-prec-1",
      fitId: "utf8-prec-1",
      occurredOn: "2026-03-17",
      amountCents: -150_025,
      description: "Pão de Açúcar – São Paulo",
    });

    // CHARSET:NONE with raw Windows-1252 bytes + decimal comma + grouped US amount + unsigned DEBIT/FEE + numeric entity
    const quirksBytes = encodeWindows1252(
      [
        "OFXHEADER:100",
        "DATA:OFXSGML",
        "VERSION:102",
        "ENCODING:USASCII",
        "CHARSET:NONE",
        "",
        "<OFX>",
        "<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>",
        "<STMTTRN>",
        "<TRNTYPE>DEBIT",
        "<DTPOSTED>20260311",
        "<TRNAMT>-45,90",
        "<FITID>q1",
        "<MEMO>Padaria Pão &amp; Café &#35;1",
        "</STMTTRN>",
        "<STMTTRN>",
        "<TRNTYPE>FEE",
        "<DTPOSTED>20260312",
        "<TRNAMT>25.00",
        "<FITID>q2",
        "<NAME>Tarifa Bancária</NAME>",
        "</STMTTRN>",
        "<STMTTRN>",
        "<TRNTYPE>CREDIT",
        "<DTPOSTED>20260313",
        "<TRNAMT>1,200.50",
        "<FITID>q3",
        "<NAME>PIX</NAME>",
        "<MEMO>PIX Recebido João</MEMO>",
        "</STMTTRN>",
        "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>",
        "</OFX>",
      ].join("\n"),
    );

    const quirksPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: quirksBytes,
    });

    expect(quirksPreview.ofxVersion).toBe("1.x");
    expect(quirksPreview.detectedEncoding).toBe("windows-1252");
    expect(quirksPreview.newItems).toEqual([
      {
        importKey: "fitid:q1",
        fitId: "q1",
        occurredOn: "2026-03-11",
        amountCents: -4_590,
        description: "Padaria Pão & Café #1",
      },
      {
        importKey: "fitid:q2",
        fitId: "q2",
        occurredOn: "2026-03-12",
        amountCents: -2_500,
        description: "Tarifa Bancária",
      },
      {
        importKey: "fitid:q3",
        fitId: "q3",
        occurredOn: "2026-03-13",
        amountCents: 120_050,
        description: "PIX Recebido João",
      },
    ]);
  });

  it("imports unsigned ATM and POS OFX Lançamentos as positive inflows while keeping explicitly negative ATM and POS as outflows", async () => {
    const { app, account } = await createAuthenticatedFixture();

    const ofxBytes = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
    <STMTTRN>
      <TRNTYPE>ATM</TRNTYPE>
      <DTPOSTED>20260310</DTPOSTED>
      <TRNAMT>200.00</TRNAMT>
      <FITID>unsigned-atm-deposit</FITID>
      <MEMO>Depósito Caixa Eletrônico</MEMO>
    </STMTTRN>
    <STMTTRN>
      <TRNTYPE>ATM</TRNTYPE>
      <DTPOSTED>20260311</DTPOSTED>
      <TRNAMT>-150.00</TRNAMT>
      <FITID>negative-atm-withdrawal</FITID>
      <MEMO>Saque Banco 24h</MEMO>
    </STMTTRN>
    <STMTTRN>
      <TRNTYPE>ATM</TRNTYPE>
      <DTPOSTED>20260312</DTPOSTED>
      <TRNAMT>+50.00</TRNAMT>
      <FITID>positive-atm-deposit</FITID>
      <MEMO>Depósito Confirmado ATM</MEMO>
    </STMTTRN>
    <STMTTRN>
      <TRNTYPE>POS</TRNTYPE>
      <DTPOSTED>20260313</DTPOSTED>
      <TRNAMT>45.90</TRNAMT>
      <FITID>unsigned-pos-refund</FITID>
      <MEMO>Estorno Compra Débito Padaria</MEMO>
    </STMTTRN>
    <STMTTRN>
      <TRNTYPE>POS</TRNTYPE>
      <DTPOSTED>20260314</DTPOSTED>
      <TRNAMT>-32.40</TRNAMT>
      <FITID>negative-pos-purchase</FITID>
      <MEMO>Compra Débito Farmácia</MEMO>
    </STMTTRN>
    <STMTTRN>
      <TRNTYPE>POS</TRNTYPE>
      <DTPOSTED>20260315</DTPOSTED>
      <TRNAMT>+12.30</TRNAMT>
      <FITID>positive-pos-refund</FITID>
      <MEMO>Estorno Parcial POS</MEMO>
    </STMTTRN>
  </BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`);

    const preview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: ofxBytes,
    });

    expect(
      preview.newItems.map((item) => ({
        fitId: item.fitId,
        amountCents: item.amountCents,
      })),
    ).toEqual([
      { fitId: "unsigned-atm-deposit", amountCents: 20_000 },
      { fitId: "negative-atm-withdrawal", amountCents: -15_000 },
      { fitId: "positive-atm-deposit", amountCents: 5_000 },
      { fitId: "unsigned-pos-refund", amountCents: 4_590 },
      { fitId: "negative-pos-purchase", amountCents: -3_240 },
      { fitId: "positive-pos-refund", amountCents: 1_230 },
    ]);

    const confirmed = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: ofxBytes,
    });

    expect(
      confirmed.importedEntries.map((entry) => ({
        importKey: entry.importKey,
        amountCents: entry.amountCents,
      })),
    ).toEqual([
      { importKey: "fitid:unsigned-atm-deposit", amountCents: 20_000 },
      { importKey: "fitid:negative-atm-withdrawal", amountCents: -15_000 },
      { importKey: "fitid:positive-atm-deposit", amountCents: 5_000 },
      { importKey: "fitid:unsigned-pos-refund", amountCents: 4_590 },
      { importKey: "fitid:negative-pos-purchase", amountCents: -3_240 },
      { importKey: "fitid:positive-pos-refund", amountCents: 1_230 },
    ]);
  });

  it("imports unsigned PAYMENT OFX Lançamentos as positive inflows in credit card statements (<CCSTMTRS>), as negative outflows in bank statements (<STMTRS>), and preserves explicit signs", async () => {
    const { app, account } = await createAuthenticatedFixture();
    const creditCardAccount = await app.bankAccounts.create({
      name: "Cartão Nubank",
      institution: "Nubank",
      accountType: "credit_card",
      initialBalanceCents: 0,
    });

    const creditCardOfxBytes = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <CREDITCARDMSGSRSV1>
    <CCSTMTTRNRS>
      <CCSTMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260310</DTPOSTED>
            <TRNAMT>1250.00</TRNAMT>
            <FITID>cc-unsigned-payment</FITID>
            <MEMO>Pagamento de Fatura</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260311</DTPOSTED>
            <TRNAMT>-89.90</TRNAMT>
            <FITID>cc-negative-payment</FITID>
            <MEMO>Estorno Pagamento Fatura</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260312</DTPOSTED>
            <TRNAMT>+500.00</TRNAMT>
            <FITID>cc-positive-payment</FITID>
            <MEMO>Pagamento Parcial Fatura</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </CCSTMTRS>
    </CCSTMTTRNRS>
  </CREDITCARDMSGSRSV1>
</OFX>`);

    const ccPreview = await app.ofxImport.preview({
      bankAccountId: creditCardAccount.id,
      bytes: creditCardOfxBytes,
    });
    expect(
      ccPreview.newItems.map((item) => ({
        fitId: item.fitId,
        amountCents: item.amountCents,
      })),
    ).toEqual([
      { fitId: "cc-unsigned-payment", amountCents: 125_000 },
      { fitId: "cc-negative-payment", amountCents: -8_990 },
      { fitId: "cc-positive-payment", amountCents: 50_000 },
    ]);

    const ccConfirmed = await app.ofxImport.confirm({
      bankAccountId: creditCardAccount.id,
      bytes: creditCardOfxBytes,
    });
    expect(
      ccConfirmed.importedEntries.map((entry) => ({
        importKey: entry.importKey,
        amountCents: entry.amountCents,
      })),
    ).toEqual([
      { importKey: "fitid:cc-unsigned-payment", amountCents: 125_000 },
      { importKey: "fitid:cc-negative-payment", amountCents: -8_990 },
      { importKey: "fitid:cc-positive-payment", amountCents: 50_000 },
    ]);

    const bankOfxBytes = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260313</DTPOSTED>
            <TRNAMT>120.50</TRNAMT>
            <FITID>bank-unsigned-payment</FITID>
            <MEMO>Pagamento Boleto Energia</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260314</DTPOSTED>
            <TRNAMT>-89.90</TRNAMT>
            <FITID>bank-negative-payment</FITID>
            <MEMO>Pagamento Internet</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260315</DTPOSTED>
            <TRNAMT>+75.00</TRNAMT>
            <FITID>bank-positive-payment</FITID>
            <MEMO>Devolução Pagamento Boleto</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`);

    const bankPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: bankOfxBytes,
    });
    expect(
      bankPreview.newItems.map((item) => ({
        fitId: item.fitId,
        amountCents: item.amountCents,
      })),
    ).toEqual([
      { fitId: "bank-unsigned-payment", amountCents: -12_050 },
      { fitId: "bank-negative-payment", amountCents: -8_990 },
      { fitId: "bank-positive-payment", amountCents: 7_500 },
    ]);

    const bankConfirmed = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: bankOfxBytes,
    });
    expect(
      bankConfirmed.importedEntries.map((entry) => ({
        importKey: entry.importKey,
        amountCents: entry.amountCents,
      })),
    ).toEqual([
      { importKey: "fitid:bank-unsigned-payment", amountCents: -12_050 },
      { importKey: "fitid:bank-negative-payment", amountCents: -8_990 },
      { importKey: "fitid:bank-positive-payment", amountCents: 7_500 },
    ]);

    // Multi-statement OFX document resolves PAYMENT sign per statement block
    const combinedOfxBytes = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260316</DTPOSTED>
            <TRNAMT>100.00</TRNAMT>
            <FITID>mixed-bank-payment</FITID>
            <MEMO>Pagamento Conta Água</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
  <CREDITCARDMSGSRSV1>
    <CCSTMTTRNRS>
      <CCSTMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>PAYMENT</TRNTYPE>
            <DTPOSTED>20260317</DTPOSTED>
            <TRNAMT>300.00</TRNAMT>
            <FITID>mixed-cc-payment</FITID>
            <MEMO>Pagamento Fatura Cartão</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </CCSTMTRS>
    </CCSTMTTRNRS>
  </CREDITCARDMSGSRSV1>
</OFX>`);

    const combinedPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: combinedOfxBytes,
    });
    expect(
      combinedPreview.newItems.map((item) => ({
        fitId: item.fitId,
        amountCents: item.amountCents,
      })),
    ).toEqual([
      { fitId: "mixed-bank-payment", amountCents: -10_000 },
      { fitId: "mixed-cc-payment", amountCents: 30_000 },
    ]);
  });

  it("keeps strictly debit OFX Lançamentos without explicit sign as negative outflows while honoring explicit positive signs", async () => {
    const { app, account } = await createAuthenticatedFixture();

    const strictDebitsOfxBytes = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20260301</DTPOSTED>
            <TRNAMT>10.00</TRNAMT>
            <FITID>strict-debit</FITID>
            <MEMO>Débito Avulso</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>DIRECTDEBIT</TRNTYPE>
            <DTPOSTED>20260302</DTPOSTED>
            <TRNAMT>20.00</TRNAMT>
            <FITID>strict-directdebit</FITID>
            <MEMO>Débito Automático</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>FEE</TRNTYPE>
            <DTPOSTED>20260303</DTPOSTED>
            <TRNAMT>30.00</TRNAMT>
            <FITID>strict-fee</FITID>
            <MEMO>Tarifa Mensal</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>SRVCHG</TRNTYPE>
            <DTPOSTED>20260304</DTPOSTED>
            <TRNAMT>40.00</TRNAMT>
            <FITID>strict-srvchg</FITID>
            <MEMO>Taxa de Serviço</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CHECK</TRNTYPE>
            <DTPOSTED>20260305</DTPOSTED>
            <TRNAMT>50.00</TRNAMT>
            <FITID>strict-check</FITID>
            <MEMO>Cheque Compensado</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CASH</TRNTYPE>
            <DTPOSTED>20260306</DTPOSTED>
            <TRNAMT>60.00</TRNAMT>
            <FITID>strict-cash</FITID>
            <MEMO>Retirada em Espécie</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>REPEATPMT</TRNTYPE>
            <DTPOSTED>20260307</DTPOSTED>
            <TRNAMT>70.00</TRNAMT>
            <FITID>strict-repeatpmt</FITID>
            <MEMO>Assinatura Recorrente</MEMO>
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>FEE</TRNTYPE>
            <DTPOSTED>20260308</DTPOSTED>
            <TRNAMT>+15.00</TRNAMT>
            <FITID>explicit-positive-fee</FITID>
            <MEMO>Estorno de Tarifa</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
  <CREDITCARDMSGSRSV1>
    <CCSTMTTRNRS>
      <CCSTMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>DEBIT</TRNTYPE>
            <DTPOSTED>20260309</DTPOSTED>
            <TRNAMT>80.00</TRNAMT>
            <FITID>cc-strict-debit</FITID>
            <MEMO>Compra Cartão Sem Sinal</MEMO>
          </STMTTRN>
        </BANKTRANLIST>
      </CCSTMTRS>
    </CCSTMTTRNRS>
  </CREDITCARDMSGSRSV1>
</OFX>`);

    const preview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: strictDebitsOfxBytes,
    });
    expect(
      preview.newItems.map((item) => ({
        fitId: item.fitId,
        amountCents: item.amountCents,
      })),
    ).toEqual([
      { fitId: "strict-debit", amountCents: -1_000 },
      { fitId: "strict-directdebit", amountCents: -2_000 },
      { fitId: "strict-fee", amountCents: -3_000 },
      { fitId: "strict-srvchg", amountCents: -4_000 },
      { fitId: "strict-check", amountCents: -5_000 },
      { fitId: "strict-cash", amountCents: -6_000 },
      { fitId: "strict-repeatpmt", amountCents: -7_000 },
      { fitId: "explicit-positive-fee", amountCents: 1_500 },
      { fitId: "cc-strict-debit", amountCents: -8_000 },
    ]);

    const confirmed = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: strictDebitsOfxBytes,
    });
    expect(
      confirmed.importedEntries.map((entry) => ({
        importKey: entry.importKey,
        amountCents: entry.amountCents,
      })),
    ).toEqual([
      { importKey: "fitid:strict-debit", amountCents: -1_000 },
      { importKey: "fitid:strict-directdebit", amountCents: -2_000 },
      { importKey: "fitid:strict-fee", amountCents: -3_000 },
      { importKey: "fitid:strict-srvchg", amountCents: -4_000 },
      { importKey: "fitid:strict-check", amountCents: -5_000 },
      { importKey: "fitid:strict-cash", amountCents: -6_000 },
      { importKey: "fitid:strict-repeatpmt", amountCents: -7_000 },
      { importKey: "fitid:explicit-positive-fee", amountCents: 1_500 },
      { importKey: "fitid:cc-strict-debit", amountCents: -8_000 },
    ]);
  });

  it("deduplicates by Conta Bancária using FITID and deterministic fallback (date + amount + normalized pt-BR description), handles intra-file duplicates, and allows same file on another Conta Bancária", async () => {
    const { app, account } = await createAuthenticatedFixture();
    const otherAccount = await app.bankAccounts.create({
      name: "Conta Secundária",
      accountType: "checking",
      initialBalanceCents: 0,
    });

    // 1. Import OFX 1.x with FITIDs into primary Conta Bancária
    await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });

    // Overlapping file on SAME Conta Bancária detects 2 already_imported duplicates and 1 new item
    const overlapPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: OFX_1X_OVERLAPPING_WINDOWS1252_BYTES,
    });
    expect(overlapPreview.newItems.map((i) => i.fitId)).toEqual([
      "20260322004",
    ]);
    expect(overlapPreview.duplicateItems).toHaveLength(2);
    expect(
      overlapPreview.duplicateItems.map((i) => ({
        fitId: i.fitId,
        reason: i.duplicateReason,
      })),
    ).toEqual([
      {
        fitId: "20260310001",
        reason: "already_imported",
      },
      {
        fitId: "20260318003",
        reason: "already_imported",
      },
    ]);

    const overlapConfirm = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_1X_OVERLAPPING_WINDOWS1252_BYTES,
    });
    expect(overlapConfirm.importedEntries).toHaveLength(1);
    expect(overlapConfirm.skippedDuplicatesCount).toBe(2);
    expect(overlapConfirm.importedEntries[0]?.description).toBe(
      "ESTACIONAMENTO AÇOUGUE CENTRAL",
    );

    // Same file on ANOTHER Conta Bancária is NOT blocked
    const otherAccountPreview = await app.ofxImport.preview({
      bankAccountId: otherAccount.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });
    expect(otherAccountPreview.newItems).toHaveLength(3);
    expect(otherAccountPreview.duplicateItems).toEqual([]);
    const otherConfirm = await app.ofxImport.confirm({
      bankAccountId: otherAccount.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });
    expect(otherConfirm.importedEntries).toHaveLength(3);

    // 2. Fallback deduplication without FITID (date + amount + normalized pt-BR description)
    const noFitIdPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: OFX_NO_FITID_WINDOWS1252_BYTES,
    });
    expect(noFitIdPreview.newItems).toHaveLength(2);
    expect(noFitIdPreview.newItems[0]?.fitId).toBeNull();
    expect(noFitIdPreview.newItems[0]?.importKey).toMatch(
      /^fallback:[0-9a-f]{64}$/,
    );
    expect(noFitIdPreview.newItems[1]?.fitId).toBeNull();
    expect(noFitIdPreview.newItems[1]?.importKey).toMatch(
      /^fallback:[0-9a-f]{64}$/,
    );
    expect(noFitIdPreview.newItems[0]?.importKey).not.toBe(
      noFitIdPreview.newItems[1]?.importKey,
    );

    await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_NO_FITID_WINDOWS1252_BYTES,
    });

    // Reimporting with different casing and whitespace still matches the fallback key
    const variantPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: OFX_NO_FITID_REIMPORT_VARIANT_BYTES,
    });
    expect(variantPreview.duplicateItems).toHaveLength(1);
    expect(variantPreview.duplicateItems[0]).toMatchObject({
      occurredOn: "2026-03-11",
      amountCents: -4_590,
      duplicateReason: "already_imported",
    });
    expect(variantPreview.newItems).toHaveLength(1);
    expect(variantPreview.newItems[0]).toMatchObject({
      occurredOn: "2026-03-19",
      amountCents: 12_000,
      description: "Reembolso João",
    });

    // Same no-FITID file on ANOTHER Conta Bancária still shows all items as new
    const otherNoFitIdPreview = await app.ofxImport.preview({
      bankAccountId: otherAccount.id,
      bytes: OFX_NO_FITID_WINDOWS1252_BYTES,
    });
    expect(otherNoFitIdPreview.newItems).toHaveLength(2);
    expect(otherNoFitIdPreview.duplicateItems).toEqual([]);

    // 3. Intra-file duplicate FITID is flagged as duplicate_in_file and skipped safely on confirm
    const intraFileBytes = encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
    <STMTTRN>
      <TRNTYPE>DEBIT</TRNTYPE>
      <DTPOSTED>20260325</DTPOSTED>
      <TRNAMT>-15.00</TRNAMT>
      <FITID>dup-in-file-1</FITID>
      <MEMO>Lanche</MEMO>
    </STMTTRN>
    <STMTTRN>
      <TRNTYPE>DEBIT</TRNTYPE>
      <DTPOSTED>20260325</DTPOSTED>
      <TRNAMT>-15.00</TRNAMT>
      <FITID>dup-in-file-1</FITID>
      <MEMO>Lanche</MEMO>
    </STMTTRN>
  </BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`);

    const intraPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: intraFileBytes,
    });
    expect(intraPreview.newItems).toHaveLength(1);
    expect(intraPreview.duplicateItems).toHaveLength(1);
    expect(intraPreview.duplicateItems[0]?.duplicateReason).toBe(
      "duplicate_in_file",
    );

    const intraConfirm = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: intraFileBytes,
    });
    expect(intraConfirm.importedEntries).toHaveLength(1);
    expect(intraConfirm.skippedDuplicatesCount).toBe(1);
  });

  it("preserves manual edits on description, Pessoa, and Categoria on overlapping reimport and brings back physically deleted items as new", async () => {
    const { app, account, maria, alimentacao } =
      await createAuthenticatedFixture();

    const firstConfirm = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });
    const mercado = firstConfirm.importedEntries.find(
      (e) => e.importKey === "fitid:20260310001",
    )!;
    const farmacia = firstConfirm.importedEntries.find(
      (e) => e.importKey === "fitid:20260318003",
    )!;

    // Manually edit description, Pessoa, and Categoria on mercado
    await app.entries.update(mercado.id, {
      bankAccountId: account.id,
      amountCents: mercado.amountCents,
      occurredOn: mercado.occurredOn,
      description: "Compras da Semana (Editado)",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    // Physically delete farmacia
    await app.entries.delete(farmacia.id);

    // Reimport overlapping file:
    // - 20260310001 (edited mercado) -> duplicate (ignored, edits preserved)
    // - 20260318003 (deleted farmacia) -> new again!
    // - 20260322004 (new estacionamento) -> new!
    const reimportPreview = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: OFX_1X_OVERLAPPING_WINDOWS1252_BYTES,
    });
    expect(reimportPreview.duplicateItems.map((i) => i.fitId)).toEqual([
      "20260310001",
    ]);
    expect(reimportPreview.newItems.map((i) => i.fitId)).toEqual([
      "20260318003",
      "20260322004",
    ]);

    const reimportResult = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_1X_OVERLAPPING_WINDOWS1252_BYTES,
    });
    expect(reimportResult.skippedDuplicatesCount).toBe(1);
    expect(reimportResult.importedEntries.map((e) => e.importKey)).toEqual([
      "fitid:20260318003",
      "fitid:20260322004",
    ]);

    // Verify manual edits on mercado were NOT overwritten
    const allEntries = await app.entries.list({ bankAccountId: account.id });
    const reloadedMercado = allEntries.find((e) => e.id === mercado.id)!;
    expect(reloadedMercado).toMatchObject({
      description: "Compras da Semana (Editado)",
      personId: maria.id,
      categoryId: alimentacao.id,
      importKey: "fitid:20260310001",
    });

    // Also verify manual edit preservation for no-FITID fallback items
    const noFitIdConfirm = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_NO_FITID_WINDOWS1252_BYTES,
    });
    const acougue = noFitIdConfirm.importedEntries.find(
      (e) => e.occurredOn === "2026-03-11",
    )!;
    await app.entries.update(acougue.id, {
      bankAccountId: account.id,
      amountCents: acougue.amountCents,
      occurredOn: acougue.occurredOn,
      description: "Açougue Editado Manualmente",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    const noFitIdReimport = await app.ofxImport.preview({
      bankAccountId: account.id,
      bytes: OFX_NO_FITID_REIMPORT_VARIANT_BYTES,
    });
    expect(noFitIdReimport.duplicateItems).toHaveLength(1);
    expect(noFitIdReimport.newItems).toHaveLength(1);
    expect(noFitIdReimport.newItems[0]?.description).toBe("Reembolso João");
  });

  it("applies optional Pessoa and Categoria classifications on confirm, rolls back atomically on invalid classification, rejects archived Contas Bancárias, and isolates Usuários", async () => {
    const { app, account, maria, alimentacao, salario } =
      await createAuthenticatedFixture();

    const archivedAccount = await app.bankAccounts.create({
      name: "Conta Arquivada",
      accountType: "savings",
    });
    await app.bankAccounts.archive(archivedAccount.id);

    // Archived Conta Bancária rejected on preview and confirm
    await expect(
      app.ofxImport.preview({
        bankAccountId: archivedAccount.id,
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.ofxImport.confirm({
        bankAccountId: archivedAccount.id,
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Atomic rollback: 1st item valid, 2nd item references nonexistent Pessoa -> ZERO entries committed
    await expect(
      app.ofxImport.confirm({
        bankAccountId: account.id,
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
        classifications: {
          "fitid:20260310001": {
            personId: maria.id,
            categoryId: alimentacao.id,
          },
          "fitid:20260315002": {
            personId: "nonexistent-person",
          },
        },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(await app.entries.list()).toEqual([]);
    expect((await app.bankAccounts.list())[0]?.currentBalanceCents).toBe(
      100_000,
    );

    // Valid partial classification: classify 2 items, leave 3rd unclassified
    const confirmed = await app.ofxImport.confirm({
      bankAccountId: account.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
      classifications: {
        "fitid:20260310001": {
          personId: maria.id,
          categoryId: alimentacao.id,
        },
        "fitid:20260315002": {
          categoryId: salario.id,
        },
      },
    });

    expect(confirmed.importedEntries).toHaveLength(3);
    const byKey = new Map(
      confirmed.importedEntries.map((e) => [e.importKey, e]),
    );
    expect(byKey.get("fitid:20260310001")).toMatchObject({
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    expect(byKey.get("fitid:20260315002")).toMatchObject({
      personId: null,
      categoryId: salario.id,
    });
    expect(byKey.get("fitid:20260318003")).toMatchObject({
      personId: null,
      categoryId: null,
    });

    // Multi-user isolation: another Usuário cannot preview/confirm into Ana's Conta Bancária
    // nor link Ana's Pessoa/Categoria
    app.auth.logout();
    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });
    const brunoAccount = await app.bankAccounts.create({
      name: "Conta Bruno",
      accountType: "checking",
    });

    await expect(
      app.ofxImport.preview({
        bankAccountId: account.id,
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      app.ofxImport.confirm({
        bankAccountId: brunoAccount.id,
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
        classifications: {
          "fitid:20260310001": { personId: maria.id },
        },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      app.ofxImport.confirm({
        bankAccountId: brunoAccount.id,
        bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
        classifications: {
          "fitid:20260310001": { categoryId: alimentacao.id },
        },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(await app.entries.list()).toEqual([]);
  });

  it("rejects empty, non-OFX, corrupted, truncated, malformed XML/fields, and empty-entries files with clear errors without modifying the database", async () => {
    const { app, account } = await createAuthenticatedFixture();

    const invalidCases: readonly {
      readonly label: string;
      readonly bytes: Uint8Array;
      readonly messagePattern: RegExp;
    }[] = [
      {
        label: "empty bytes",
        bytes: new Uint8Array(0),
        messagePattern: /vazio/i,
      },
      {
        label: "plain CSV instead of OFX",
        bytes: encodeUtf8("data,descricao,valor\n2026-03-10,Padaria,-15.00\n"),
        messagePattern: /ofx válido/i,
      },
      {
        label: "binary garbage",
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0x01, 0x02]),
        messagePattern: /ofx válido|corrompido/i,
      },
      {
        label: "truncated OFX without closing </OFX>",
        bytes: encodeUtf8(
          "<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST><STMTTRN><DTPOSTED>20260310<TRNAMT>-10.00<MEMO>Corte</STMTTRN>",
        ),
        messagePattern: /corrompido|incompleto|ofx válido/i,
      },
      {
        label: "unclosed STMTTRN block",
        bytes: encodeUtf8(
          "<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20260310<TRNAMT>-10.00<MEMO>Sem fechamento</BANKTRANLIST></OFX>",
        ),
        messagePattern: /corrompido|incompleto/i,
      },
      {
        label: "out-of-order closing </STMTTRN> masking truncated block",
        bytes: encodeUtf8(
          "<OFX><BANKTRANLIST></STMTTRN><STMTTRN><DTPOSTED>20260310<TRNAMT>-10.00<MEMO>Ok</STMTTRN><STMTTRN><DTPOSTED>20260311<TRNAMT>-5.00<MEMO>Truncado</BANKTRANLIST></OFX>",
        ),
        messagePattern: /corrompido|incompleto/i,
      },
      {
        label: "malformed OFX 2.x XML mismatched closing tag",
        bytes: encodeUtf8(`<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKTRANLIST>
    <STMTTRN>
      <DTPOSTED>20260310</DTPOSTED>
      <TRNAMT>-10.00</ERRADO>
    </STMTTRN>
  </BANKTRANLIST>
</OFX>`),
        messagePattern: /corrompido|incompleto/i,
      },
      {
        label: "valid OFX with zero Lançamentos",
        bytes: OFX_EMPTY_ENTRIES_BYTES,
        messagePattern: /não contém movimentações/i,
      },
      {
        label: "invalid calendar date 20260230",
        bytes: encodeUtf8(
          "<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20260230<TRNAMT>-10.00<MEMO>Data invalida</STMTTRN></BANKTRANLIST></OFX>",
        ),
        messagePattern: /arquivo ofx contém data de lançamento inválida/i,
      },
      {
        label: "non-numeric amount",
        bytes: encodeUtf8(
          "<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20260310<TRNAMT>abc<MEMO>Valor invalido</STMTTRN></BANKTRANLIST></OFX>",
        ),
        messagePattern: /valor/i,
      },
      {
        label: "zero amount",
        bytes: encodeUtf8(
          "<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20260310<TRNAMT>0.00<MEMO>Valor zerado</STMTTRN></BANKTRANLIST></OFX>",
        ),
        messagePattern: /valor/i,
      },
    ];

    for (const testCase of invalidCases) {
      await expect(
        app.ofxImport.preview({
          bankAccountId: account.id,
          bytes: testCase.bytes,
        }),
        `preview should reject ${testCase.label}`,
      ).rejects.toThrow(AppError);

      await expect(
        app.ofxImport.preview({
          bankAccountId: account.id,
          bytes: testCase.bytes,
        }),
        `preview error shape for ${testCase.label}`,
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: expect.stringMatching(testCase.messagePattern),
      });

      await expect(
        app.ofxImport.confirm({
          bankAccountId: account.id,
          bytes: testCase.bytes,
        }),
        `confirm should reject ${testCase.label}`,
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
    }

    // Database remains completely untouched
    expect(await app.entries.list()).toEqual([]);
    expect((await app.bankAccounts.list())[0]?.currentBalanceCents).toBe(
      100_000,
    );
  });
});
