// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  encodeUtf8,
  OFX_1X_ITAU_WINDOWS1252_BYTES,
  OFX_1X_OVERLAPPING_WINDOWS1252_BYTES,
  OFX_2X_NUBANK_UTF8_BYTES,
  OFX_EMPTY_ENTRIES_BYTES,
} from "../test/ofx-fixtures";
import { useTestDatabase } from "../test/test-db";
import { loginViaUi, setupUiTest } from "../test/ui-helpers";

const createTestDb = useTestDatabase();

async function loginAndSeedBase(
  createDb: ReturnType<typeof useTestDatabase>,
) {
  const { app, db, user, filePicker } = await setupUiTest(createDb);
  await app.auth.register({
    name: "Ana Silva",
    username: "ana",
    password: "senha-forte-123",
  });
  await loginViaUi(user, "ana", "senha-forte-123");
  await screen.findByRole("heading", { name: /olá, ana silva/i });

  const itau = await app.bankAccounts.create({
    name: "Conta Itaú",
    institution: "Itaú",
    accountType: "checking",
    initialBalanceCents: 100_000,
  });
  const nubank = await app.bankAccounts.create({
    name: "Cartão Nubank",
    institution: "Nubank",
    accountType: "credit_card",
    initialBalanceCents: 0,
  });
  const maria = await app.people.create({ name: "Maria" });
  const categories = await app.categories.list();
  const alimentacao = categories.find((c) => c.name === "Alimentação")!;
  const salario = categories.find((c) => c.name === "Salário")!;

  return {
    app,
    db,
    user,
    filePicker,
    itau,
    nubank,
    maria,
    alimentacao,
    salario,
  };
}

describe("Importação OFX UI", () => {
  it("previews OFX 1.x (Windows-1252), classifies Pessoa and Categoria before confirming, persists entries, and updates Conta Bancária balance", async () => {
    const { user, filePicker, itau, maria, alimentacao, salario } =
      await loginAndSeedBase(createTestDb);

    filePicker.enqueue({
      name: "extrato-itau-marco.ofx",
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });

    await user.click(screen.getByRole("button", { name: /^importação ofx$/i }));
    expect(
      await screen.findByRole("heading", { name: /^importação ofx$/i }),
    ).toBeInTheDocument();

    const accountSelect = screen.getByLabelText(/^conta bancária$/i);
    await within(accountSelect).findByRole("option", { name: /conta itaú/i });
    await user.selectOptions(accountSelect, itau.id);

    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );
    expect(filePicker.calls[0]?.filters).toEqual([
      { name: "Extratos OFX", extensions: ["ofx", "OFX"] },
    ]);

    // Preview displays filename, OFX 1.x metadata, and 3 new items preserving pt-BR accents
    expect(await screen.findByText(/extrato-itau-marco\.ofx/i)).toBeInTheDocument();
    const newList = screen.getByRole("list", {
      name: /novos lançamentos para importar/i,
    });
    expect(within(newList).getByText("COMPRA PÃO DE AÇÚCAR")).toBeInTheDocument();
    expect(within(newList).getByText("-R$ 150,50")).toBeInTheDocument();
    expect(within(newList).getByText("SALÁRIO EMPRESA LTDA")).toBeInTheDocument();
    expect(within(newList).getByText("R$ 4.500,00")).toBeInTheDocument();
    expect(
      within(newList).getByText("FARMÁCIA SÃO JOSÉ – FILIAL"),
    ).toBeInTheDocument();

    // Classify 2 items in preview, leave 3rd unclassified
    await user.selectOptions(
      within(newList).getByLabelText(/pessoa de compra pão de açúcar/i),
      maria.id,
    );
    await user.selectOptions(
      within(newList).getByLabelText(/categoria de compra pão de açúcar/i),
      alimentacao.id,
    );
    await user.selectOptions(
      within(newList).getByLabelText(/categoria de salário empresa ltda/i),
      salario.id,
    );

    // Confirm import
    await user.click(
      screen.getByRole("button", { name: /confirmar importação/i }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /3 novos lançamentos gravados/i,
    );

    // Verify dynamic balance in Contas Bancárias: 1000.00 - 150.50 + 4500.00 - 89.90 = 5259.60
    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    const accountsList = await screen.findByRole("list", {
      name: /lista de contas bancárias/i,
    });
    const itauCard = within(accountsList)
      .getByText("Conta Itaú")
      .closest("li")!;
    expect(within(itauCard).getByText("R$ 5.259,60")).toBeInTheDocument();

    // Verify imported Lançamentos and classifications appear in Lançamentos screen
    await user.click(screen.getByRole("button", { name: /^lançamentos$/i }));
    const monthFilter = await screen.findByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthFilter, { target: { value: "2026-03" } });

    const entriesList = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    expect(
      await within(entriesList).findByText("COMPRA PÃO DE AÇÚCAR"),
    ).toBeInTheDocument();
    expect(
      within(entriesList).getByLabelText(/pessoa de compra pão de açúcar/i),
    ).toHaveValue(maria.id);
    expect(
      within(entriesList).getByLabelText(/categoria de compra pão de açúcar/i),
    ).toHaveValue(alimentacao.id);
    expect(
      within(entriesList).getByLabelText(/pessoa de farmácia são josé/i),
    ).toHaveValue("");
  });

  it("separates new items from ignored duplicates on overlapping reimport, preserves manual edits, and recalculates preview when switching Conta Bancária", async () => {
    const { app, user, filePicker, itau, nubank, maria, alimentacao } =
      await loginAndSeedBase(createTestDb);

    // Seed initial import on Itaú and edit 1 item + physically delete 1 item
    const initial = await app.ofxImport.confirm({
      bankAccountId: itau.id,
      bytes: OFX_1X_ITAU_WINDOWS1252_BYTES,
    });
    const mercado = initial.importedEntries.find(
      (e) => e.importKey === "fitid:20260310001",
    )!;
    const farmacia = initial.importedEntries.find(
      (e) => e.importKey === "fitid:20260318003",
    )!;
    await app.entries.update(mercado.id, {
      bankAccountId: itau.id,
      amountCents: mercado.amountCents,
      occurredOn: mercado.occurredOn,
      description: "Mercado Editado Manualmente",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    await app.entries.delete(farmacia.id);

    filePicker.enqueue({
      name: "extrato-itau-sobreposto.ofx",
      bytes: OFX_1X_OVERLAPPING_WINDOWS1252_BYTES,
    });
    filePicker.enqueue({
      name: "fatura-nubank-ofx2.ofx",
      bytes: OFX_2X_NUBANK_UTF8_BYTES,
    });

    await user.click(screen.getByRole("button", { name: /^importação ofx$/i }));
    const accountSelect = await screen.findByLabelText(/^conta bancária$/i);
    await within(accountSelect).findByRole("option", { name: /conta itaú/i });
    await user.selectOptions(accountSelect, itau.id);

    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );

    const newList = await screen.findByRole("list", {
      name: /novos lançamentos para importar/i,
    });
    const dupList = screen.getByRole("list", {
      name: /duplicados ignorados/i,
    });

    // Deleted farmacia and brand new estacionamento appear as new; edited mercado is ignored as duplicate
    expect(
      within(newList).getByText("FARMÁCIA SÃO JOSÉ – FILIAL"),
    ).toBeInTheDocument();
    expect(
      within(newList).getByText("ESTACIONAMENTO AÇOUGUE CENTRAL"),
    ).toBeInTheDocument();
    expect(within(dupList).getByText("COMPRA PÃO DE AÇÚCAR")).toBeInTheDocument();

    // Switching Conta Bancária to Nubank recalculates preview: all 3 items become new there
    await user.selectOptions(accountSelect, nubank.id);
    const nubankNewList = await screen.findByRole("list", {
      name: /novos lançamentos para importar/i,
    });
    expect(
      await within(nubankNewList).findByText("COMPRA PÃO DE AÇÚCAR"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: /duplicados ignorados/i }),
    ).not.toBeInTheDocument();

    // Switch back to Itaú and confirm the overlapping import
    await user.selectOptions(accountSelect, itau.id);
    expect(
      await screen.findByRole("list", { name: /duplicados ignorados/i }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /confirmar importação/i }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /2 novos lançamentos gravados e 1 duplicado ignorado/i,
    );

    // Manual edit on mercado was preserved
    const itauEntries = await app.entries.list({ bankAccountId: itau.id });
    expect(itauEntries.find((e) => e.id === mercado.id)).toMatchObject({
      description: "Mercado Editado Manualmente",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    // Also import OFX 2.x UTF-8 file into Cartão Nubank
    await user.selectOptions(accountSelect, nubank.id);
    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );
    const ofx2List = await screen.findByRole("list", {
      name: /novos lançamentos para importar/i,
    });
    expect(
      within(ofx2List).getByText("Café & Companhia - Parcela 1/1"),
    ).toBeInTheDocument();
    expect(within(ofx2List).getByText("Estorno Assinatura")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /confirmar importação/i }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /2 novos lançamentos gravados/i,
    );

    // Reimporting the same OFX 2.x file shows 0 new items, disables confirm, and allows cancel
    filePicker.enqueue({
      name: "fatura-nubank-repetida.ofx",
      bytes: OFX_2X_NUBANK_UTF8_BYTES,
    });
    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );
    expect(
      await screen.findByText(/todos os itens deste arquivo já foram importados/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /confirmar importação/i }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /^cancelar$/i }));
    expect(
      screen.queryByRole("heading", { name: /pré-visualização/i }),
    ).not.toBeInTheDocument();
  });

  it("shows clear errors for invalid, empty-entries, or unreadable files without altering DB and ignores cancelled file dialogs", async () => {
    const { app, user, filePicker, itau } =
      await loginAndSeedBase(createTestDb);

    filePicker.enqueue(null); // User cancels OS dialog
    filePicker.enqueue({
      name: "extrato-invalido.ofx",
      bytes: encodeUtf8("isso nao e ofx"),
    });
    filePicker.enqueue({
      name: "extrato-sem-movimentos.ofx",
      bytes: OFX_EMPTY_ENTRIES_BYTES,
    });
    filePicker.enqueue(new Error("Permissão negada ao ler o arquivo."));

    await user.click(screen.getByRole("button", { name: /^importação ofx$/i }));
    const accountSelect = await screen.findByLabelText(/^conta bancária$/i);
    await within(accountSelect).findByRole("option", { name: /conta itaú/i });
    await user.selectOptions(accountSelect, itau.id);

    // 1. Cancelled dialog: no error, no preview
    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // 2. Invalid file content
    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /extrato ofx válido/i,
    );

    // 3. Valid OFX without Lançamentos
    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /não contém movimentações/i,
    );

    // 4. File read error from FilePicker
    await user.click(
      screen.getByRole("button", { name: /selecionar arquivo ofx/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /permissão negada/i,
    );

    // Database untouched
    expect(await app.entries.list()).toEqual([]);
  });
});
