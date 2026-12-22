import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  BANK_ACCOUNT_TYPES,
  type App,
  type BankAccount,
  type BankAccountType,
  type User,
} from "../packages/finance-app";
import {
  formatCentsAsBrl,
  formatCentsForInput,
  parseOptionalSignedBrlCents,
} from "./brl";
import { getErrorMessage } from "./error-message";

type AccountView = "active" | "archived";

interface BankAccountsPanelProps {
  readonly app: App;
  readonly user: User;
}

interface BankAccountFormValues {
  readonly name: string;
  readonly institution: string;
  readonly accountType: BankAccountType;
  readonly initialBalanceInput: string;
}

const INITIAL_FORM_VALUES: BankAccountFormValues = {
  name: "",
  institution: "",
  accountType: "checking",
  initialBalanceInput: "",
};

const ACCOUNT_TYPE_LABELS: Readonly<Record<BankAccountType, string>> = {
  checking: "Corrente",
  savings: "Poupança",
  credit_card: "Cartão de crédito",
  wallet: "Carteira",
};

async function fetchAccountLists(app: App): Promise<{
  readonly activeAccounts: BankAccount[];
  readonly archivedAccounts: BankAccount[];
}> {
  const [activeAccounts, archivedAccounts] = await Promise.all([
    app.bankAccounts.list({ status: "active" }),
    app.bankAccounts.list({ status: "archived" }),
  ]);
  return { activeAccounts, archivedAccounts };
}

interface BankAccountFormProps {
  readonly activeCount: number;
  readonly editingId: string | null;
  readonly values: BankAccountFormValues;
  readonly saving: boolean;
  readonly errorMessage: string | null;
  readonly successMessage: string | null;
  readonly onChange: (patch: Partial<BankAccountFormValues>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onCancelEdit: () => void;
}

function BankAccountForm({
  activeCount,
  editingId,
  values,
  saving,
  errorMessage,
  successMessage,
  onChange,
  onSubmit,
  onCancelEdit,
}: BankAccountFormProps) {
  return (
    <section className="panel" aria-labelledby="bank-accounts-heading">
      <div className="panel-header">
        <h1 id="bank-accounts-heading">Contas Bancárias</h1>
        <span className="count-pill">{activeCount}</span>
      </div>
      <p className="panel-description">
        Cadastre e gerencie suas <strong>Contas Bancárias</strong> locais. O
        saldo atual é calculado dinamicamente a partir do saldo inicial e dos{" "}
        <strong>Lançamentos</strong> vinculados.
      </p>

      <form className="settings-form" onSubmit={onSubmit} noValidate>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="bank-account-name">Nome</label>
            <input
              id="bank-account-name"
              name="name"
              type="text"
              placeholder="Ex.: Conta Principal, Cartão Nubank"
              value={values.name}
              onChange={(event) => onChange({ name: event.target.value })}
              disabled={saving}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="bank-account-institution">
              Instituição (opcional)
            </label>
            <input
              id="bank-account-institution"
              name="institution"
              type="text"
              placeholder="Ex.: Itaú, Nubank, Caixa"
              value={values.institution}
              onChange={(event) =>
                onChange({ institution: event.target.value })
              }
              disabled={saving}
            />
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="bank-account-type">Tipo</label>
            <select
              id="bank-account-type"
              name="accountType"
              value={values.accountType}
              onChange={(event) =>
                onChange({
                  accountType: event.target.value as BankAccountType,
                })
              }
              disabled={saving}
            >
              {BANK_ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ACCOUNT_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="bank-account-initial-balance">
              Saldo inicial (R$)
            </label>
            <input
              id="bank-account-initial-balance"
              name="initialBalance"
              type="text"
              inputMode="decimal"
              placeholder="0,00 (padrão R$ 0,00)"
              value={values.initialBalanceInput}
              onChange={(event) =>
                onChange({ initialBalanceInput: event.target.value })
              }
              disabled={saving}
            />
            <span className="field-hint">
              Deixe em branco para iniciar com R$ 0,00. Valores negativos são
              aceitos (ex.: -250,00).
            </span>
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
          <button type="submit" className="primary-button" disabled={saving}>
            {saving
              ? "Salvando..."
              : editingId !== null
                ? "Salvar alterações"
                : "Cadastrar Conta Bancária"}
          </button>
          {editingId !== null && (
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

interface BankAccountCardProps {
  readonly account: BankAccount;
  readonly view: AccountView;
  readonly saving: boolean;
  readonly isConfirmingDelete: boolean;
  readonly onEdit: (account: BankAccount) => void;
  readonly onArchive: (account: BankAccount) => void;
  readonly onReactivate: (account: BankAccount) => void;
  readonly onRequestDelete: (id: string) => void;
  readonly onConfirmDelete: (account: BankAccount) => void;
  readonly onCancelDelete: () => void;
}

function BankAccountCard({
  account,
  view,
  saving,
  isConfirmingDelete,
  onEdit,
  onArchive,
  onReactivate,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: BankAccountCardProps) {
  return (
    <li className="bank-account-card">
      <div className="bank-account-main">
        <div className="bank-account-title-row">
          <strong className="bank-account-name">{account.name}</strong>
          <span className="type-badge">
            {ACCOUNT_TYPE_LABELS[account.accountType]}
          </span>
        </div>
        {account.institution && (
          <span className="bank-account-institution">
            {account.institution}
          </span>
        )}
      </div>

      <div className="bank-account-balance">
        <span className="bank-account-balance-label">Saldo atual</span>
        <strong
          className={
            account.currentBalanceCents < 0
              ? "bank-account-balance-value bank-account-balance-value--negative"
              : "bank-account-balance-value"
          }
        >
          {formatCentsAsBrl(account.currentBalanceCents)}
        </strong>
      </div>

      <div className="bank-account-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={() => onEdit(account)}
          disabled={saving}
        >
          Editar
        </button>
        {view === "active" ? (
          <button
            type="button"
            className="secondary-button"
            onClick={() => onArchive(account)}
            disabled={saving}
          >
            Arquivar
          </button>
        ) : (
          <button
            type="button"
            className="secondary-button"
            onClick={() => onReactivate(account)}
            disabled={saving}
          >
            Reativar
          </button>
        )}
        <button
          type="button"
          className="danger-button"
          onClick={() => onRequestDelete(account.id)}
          disabled={saving}
        >
          Excluir
        </button>
      </div>

      {isConfirmingDelete && (
        <div className="confirm-delete-bar">
          <span>
            Excluir definitivamente <strong>{account.name}</strong>? Esta ação
            não pode ser desfeita.
          </span>
          <div className="bank-account-actions">
            <button
              type="button"
              className="danger-button"
              onClick={() => onConfirmDelete(account)}
              disabled={saving}
            >
              Confirmar exclusão
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={onCancelDelete}
              disabled={saving}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

export function BankAccountsPanel({ app, user }: BankAccountsPanelProps) {
  const [activeAccounts, setActiveAccounts] = useState<BankAccount[]>([]);
  const [archivedAccounts, setArchivedAccounts] = useState<BankAccount[]>([]);
  const [view, setView] = useState<AccountView>("active");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formValues, setFormValues] =
    useState<BankAccountFormValues>(INITIAL_FORM_VALUES);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setFormValues(INITIAL_FORM_VALUES);
  }, []);

  const loadAccounts = useCallback(async () => {
    setLoadError(null);
    const lists = await fetchAccountLists(app);
    setActiveAccounts(lists.activeAccounts);
    setArchivedAccounts(lists.archivedAccounts);
  }, [app]);

  useEffect(() => {
    let active = true;
    setActiveAccounts([]);
    setArchivedAccounts([]);
    setView("active");
    setLoading(true);
    setLoadError(null);
    resetForm();
    setConfirmingDeleteId(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    fetchAccountLists(app)
      .then((lists) => {
        if (active) {
          setActiveAccounts(lists.activeAccounts);
          setArchivedAccounts(lists.archivedAccounts);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(
            "Não foi possível carregar as Contas Bancárias do usuário.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [app, user.id, resetForm]);

  const visibleAccounts =
    view === "active" ? activeAccounts : archivedAccounts;

  function handleFormChange(patch: Partial<BankAccountFormValues>) {
    setFormValues((current) => ({ ...current, ...patch }));
  }

  function startEditing(account: BankAccount) {
    setEditingId(account.id);
    setFormValues({
      name: account.name,
      institution: account.institution ?? "",
      accountType: account.accountType,
      initialBalanceInput: formatCentsForInput(account.initialBalanceCents),
    });
    setConfirmingDeleteId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleCancelEdit() {
    resetForm();
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function runAccountMutation(
    action: () => Promise<void>,
    message: string,
    onSuccess?: () => void,
  ) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSaving(true);
    try {
      await action();
      await loadAccounts();
      onSuccess?.();
      setSuccessMessage(message);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedBalance = parseOptionalSignedBrlCents(
      formValues.initialBalanceInput,
    );
    if (!parsedBalance.ok) {
      setErrorMessage(
        "Informe um saldo inicial válido em R$ (ex.: 1.500,00 ou -250,00) ou deixe em branco para R$ 0,00.",
      );
      return;
    }

    const payload = {
      name: formValues.name,
      institution: formValues.institution,
      accountType: formValues.accountType,
      initialBalanceCents: parsedBalance.value ?? 0,
    };

    const isEditing = editingId !== null;
    await runAccountMutation(
      async () => {
        if (isEditing) {
          await app.bankAccounts.update(editingId, payload);
        } else {
          await app.bankAccounts.create(payload);
        }
      },
      isEditing
        ? "Conta Bancária atualizada com sucesso."
        : "Conta Bancária cadastrada com sucesso.",
      () => {
        resetForm();
        if (!isEditing) {
          setView("active");
        }
      },
    );
  }

  async function handleArchive(account: BankAccount) {
    setConfirmingDeleteId(null);
    await runAccountMutation(
      async () => {
        await app.bankAccounts.archive(account.id);
      },
      "Conta Bancária arquivada com sucesso.",
      () => {
        if (editingId === account.id) {
          resetForm();
        }
      },
    );
  }

  async function handleReactivate(account: BankAccount) {
    setConfirmingDeleteId(null);
    await runAccountMutation(
      async () => {
        await app.bankAccounts.reactivate(account.id);
      },
      "Conta Bancária reativada com sucesso.",
      () => {
        if (editingId === account.id) {
          resetForm();
        }
      },
    );
  }

  async function handleConfirmDelete(account: BankAccount) {
    await runAccountMutation(
      async () => {
        await app.bankAccounts.delete(account.id);
      },
      "Conta Bancária excluída definitivamente.",
      () => {
        setConfirmingDeleteId(null);
        if (editingId === account.id) {
          resetForm();
        }
      },
    );
  }

  return (
    <>
      <BankAccountForm
        activeCount={activeAccounts.length}
        editingId={editingId}
        values={formValues}
        saving={saving}
        errorMessage={errorMessage}
        successMessage={successMessage}
        onChange={handleFormChange}
        onSubmit={handleSubmit}
        onCancelEdit={handleCancelEdit}
      />

      <section className="panel" aria-labelledby="bank-accounts-list-heading">
        <div className="panel-header panel-header--spread">
          <div className="panel-header-title">
            <h2 id="bank-accounts-list-heading">
              {view === "active"
                ? "Contas Bancárias ativas"
                : "Contas Bancárias arquivadas"}
            </h2>
            <span className="count-pill">{visibleAccounts.length}</span>
          </div>

          <div
            className="view-tabs"
            role="group"
            aria-label="Filtrar Contas Bancárias"
          >
            <button
              type="button"
              className={
                view === "active" ? "view-tab view-tab--active" : "view-tab"
              }
              aria-pressed={view === "active"}
              onClick={() => {
                setView("active");
                setConfirmingDeleteId(null);
              }}
            >
              Ativas ({activeAccounts.length})
            </button>
            <button
              type="button"
              className={
                view === "archived" ? "view-tab view-tab--active" : "view-tab"
              }
              aria-pressed={view === "archived"}
              onClick={() => {
                setView("archived");
                setConfirmingDeleteId(null);
              }}
            >
              Arquivadas ({archivedAccounts.length})
            </button>
          </div>
        </div>

        {loading ? (
          <p className="muted-text">Carregando Contas Bancárias...</p>
        ) : loadError ? (
          <p className="error-banner" role="alert">
            {loadError}
          </p>
        ) : visibleAccounts.length === 0 ? (
          <p className="muted-text">
            {view === "active"
              ? "Nenhuma Conta Bancária ativa cadastrada."
              : "Nenhuma Conta Bancária arquivada."}
          </p>
        ) : (
          <ul
            className="bank-account-list"
            aria-label="Lista de Contas Bancárias"
          >
            {visibleAccounts.map((account) => (
              <BankAccountCard
                key={account.id}
                account={account}
                view={view}
                saving={saving}
                isConfirmingDelete={confirmingDeleteId === account.id}
                onEdit={startEditing}
                onArchive={handleArchive}
                onReactivate={handleReactivate}
                onRequestDelete={setConfirmingDeleteId}
                onConfirmDelete={handleConfirmDelete}
                onCancelDelete={() => setConfirmingDeleteId(null)}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
