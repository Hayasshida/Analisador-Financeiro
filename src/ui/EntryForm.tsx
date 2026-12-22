import type { FormEvent } from "react";
import type {
  BankAccount,
  Category,
  Entry,
  Person,
} from "../packages/finance-app";

export type EntryDirection = "expense" | "income";

export interface EntryFormValues {
  readonly direction: EntryDirection;
  readonly amountInput: string;
  readonly occurredOn: string;
  readonly description: string;
  readonly bankAccountId: string;
  readonly personId: string;
  readonly categoryId: string;
}

export function formatBankAccountLabel(account: BankAccount): string {
  return account.archivedAt ? `${account.name} (Arquivada)` : account.name;
}

interface EntryFormProps {
  readonly entriesCount: number;
  readonly editingEntry: Entry | null;
  readonly values: EntryFormValues;
  readonly selectableAccounts: readonly BankAccount[];
  readonly hasActiveAccounts: boolean;
  readonly people: readonly Person[];
  readonly categories: readonly Category[];
  readonly saving: boolean;
  readonly errorMessage: string | null;
  readonly successMessage: string | null;
  readonly onChange: (patch: Partial<EntryFormValues>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onCancelEdit: () => void;
}

export function EntryForm({
  entriesCount,
  editingEntry,
  values,
  selectableAccounts,
  hasActiveAccounts,
  people,
  categories,
  saving,
  errorMessage,
  successMessage,
  onChange,
  onSubmit,
  onCancelEdit,
}: EntryFormProps) {
  const isEditing = editingEntry !== null;
  const formDisabled = saving || (!isEditing && !hasActiveAccounts);

  return (
    <section className="panel" aria-labelledby="entries-heading">
      <div className="panel-header">
        <h1 id="entries-heading">Lançamentos</h1>
        <span className="count-pill">{entriesCount}</span>
      </div>
      <p className="panel-description">
        Registre <strong>Lançamentos</strong> manuais em BRL, filtre pelo seu{" "}
        <strong>Mês Financeiro</strong> e classifique <strong>Pessoas</strong> e{" "}
        <strong>Categorias</strong> rapidamente.
      </p>

      {!hasActiveAccounts && !isEditing && (
        <p className="offline-notice entries-notice">
          Cadastre ao menos uma <strong>Conta Bancária</strong> ativa antes de
          registrar novos <strong>Lançamentos</strong> manuais.
        </p>
      )}

      {editingEntry?.source === "ofx" && (
        <p className="window-preview entries-notice">
          Lançamento importado (OFX) — a chave original de importação será
          preservada.
        </p>
      )}

      <form className="settings-form" onSubmit={onSubmit} noValidate>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="entry-direction">Tipo</label>
            <select
              id="entry-direction"
              name="direction"
              value={values.direction}
              onChange={(event) =>
                onChange({ direction: event.target.value as EntryDirection })
              }
              disabled={formDisabled}
            >
              <option value="expense">Saída</option>
              <option value="income">Entrada</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="entry-amount">Valor (R$)</label>
            <input
              id="entry-amount"
              name="amount"
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 120,50"
              value={values.amountInput}
              onChange={(event) =>
                onChange({ amountInput: event.target.value })
              }
              disabled={formDisabled}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="entry-date">Data</label>
            <input
              id="entry-date"
              name="occurredOn"
              type="date"
              value={values.occurredOn}
              onChange={(event) => onChange({ occurredOn: event.target.value })}
              disabled={formDisabled}
              required
            />
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="entry-description">Descrição</label>
            <input
              id="entry-description"
              name="description"
              type="text"
              placeholder="Ex.: Supermercado, Salário, Farmácia"
              value={values.description}
              onChange={(event) =>
                onChange({ description: event.target.value })
              }
              disabled={formDisabled}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="entry-bank-account">Conta Bancária</label>
            <select
              id="entry-bank-account"
              name="bankAccountId"
              value={values.bankAccountId}
              onChange={(event) =>
                onChange({ bankAccountId: event.target.value })
              }
              disabled={formDisabled}
              required
            >
              {selectableAccounts.length === 0 ? (
                <option value="">Nenhuma Conta Bancária ativa</option>
              ) : (
                selectableAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {formatBankAccountLabel(account)}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="entry-person">Pessoa (opcional)</label>
            <select
              id="entry-person"
              name="personId"
              value={values.personId}
              onChange={(event) => onChange({ personId: event.target.value })}
              disabled={formDisabled}
            >
              <option value="">Não atribuído</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="entry-category">Categoria (opcional)</label>
            <select
              id="entry-category"
              name="categoryId"
              value={values.categoryId}
              onChange={(event) => onChange({ categoryId: event.target.value })}
              disabled={formDisabled}
            >
              <option value="">Sem Categoria</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {errorMessage && (
          <p className="error-banner" role="alert">
            {errorMessage}
          </p>
        )}

        {successMessage && (
          <p className="success-banner" role="status">
            {successMessage}
          </p>
        )}

        <div className="form-actions">
          <button
            type="submit"
            className="primary-button"
            disabled={formDisabled}
          >
            {saving
              ? "Salvando..."
              : isEditing
                ? "Salvar alterações"
                : "Registrar Lançamento"}
          </button>
          {isEditing && (
            <button
              type="button"
              className="secondary-button"
              onClick={onCancelEdit}
              disabled={saving}
            >
              Cancelar edição
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
