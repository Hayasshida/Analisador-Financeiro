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

const ACCOUNT_TYPE_LABELS: Readonly<Record<BankAccountType, string>> = {
  checking: "Corrente",
  savings: "Poupança",
  credit_card: "Cartão de crédito",
  wallet: "Carteira",
};

export function BankAccountsPanel({ app, user }: BankAccountsPanelProps) {
  const [activeAccounts, setActiveAccounts] = useState<BankAccount[]>([]);
  const [archivedAccounts, setArchivedAccounts] = useState<BankAccount[]>([]);
  const [view, setView] = useState<AccountView>("active");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [institution, setInstitution] = useState("");
  const [accountType, setAccountType] = useState<BankAccountType>("checking");
  const [initialBalanceInput, setInitialBalanceInput] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setName("");
    setInstitution("");
    setAccountType("checking");
    setInitialBalanceInput("");
  }, []);

  const loadAccounts = useCallback(async () => {
    setLoadError(null);
    const [activeItems, archivedItems] = await Promise.all([
      app.bankAccounts.list({ status: "active" }),
      app.bankAccounts.list({ status: "archived" }),
    ]);
    setActiveAccounts(activeItems);
    setArchivedAccounts(archivedItems);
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

    Promise.all([
      app.bankAccounts.list({ status: "active" }),
      app.bankAccounts.list({ status: "archived" }),
    ])
      .then(([activeItems, archivedItems]) => {
        if (active) {
          setActiveAccounts(activeItems);
          setArchivedAccounts(archivedItems);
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

  function startEditing(account: BankAccount) {
    setEditingId(account.id);
    setName(account.name);
    setInstitution(account.institution ?? "");
    setAccountType(account.accountType);
    setInitialBalanceInput(formatCentsForInput(account.initialBalanceCents));
    setConfirmingDeleteId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleCancelEdit() {
    resetForm();
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedBalance = parseOptionalSignedBrlCents(initialBalanceInput);
    if (!parsedBalance.ok) {
      setErrorMessage(
        "Informe um saldo inicial válido em R$ (ex.: 1.500,00 ou -250,00) ou deixe em branco para R$ 0,00.",
      );
      return;
    }

    const initialBalanceCents = parsedBalance.value ?? 0;

    setSaving(true);
    try {
      if (editingId !== null) {
        await app.bankAccounts.update(editingId, {
          name,
          institution,
          accountType,
          initialBalanceCents,
        });
        await loadAccounts();
        resetForm();
        setSuccessMessage("Conta Bancária atualizada com sucesso.");
      } else {
        await app.bankAccounts.create({
          name,
          institution,
          accountType,
          initialBalanceCents,
        });
        await loadAccounts();
        resetForm();
        setSuccessMessage("Conta Bancária cadastrada com sucesso.");
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(account: BankAccount) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setConfirmingDeleteId(null);
    setSaving(true);
    try {
      await app.bankAccounts.archive(account.id);
      if (editingId === account.id) {
        resetForm();
      }
      await loadAccounts();
      setSuccessMessage("Conta Bancária arquivada com sucesso.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleReactivate(account: BankAccount) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setConfirmingDeleteId(null);
    setSaving(true);
    try {
      await app.bankAccounts.reactivate(account.id);
      await loadAccounts();
      setSuccessMessage("Conta Bancária reativada com sucesso.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete(account: BankAccount) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSaving(true);
    try {
      await app.bankAccounts.delete(account.id);
      if (editingId === account.id) {
        resetForm();
      }
      setConfirmingDeleteId(null);
      await loadAccounts();
      setSuccessMessage("Conta Bancária excluída definitivamente.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className="panel" aria-labelledby="bank-accounts-heading">
        <div className="panel-header">
          <h1 id="bank-accounts-heading">Contas Bancárias</h1>
          <span className="count-pill">{activeAccounts.length}</span>
        </div>
        <p className="panel-description">
          Cadastre e gerencie suas <strong>Contas Bancárias</strong> locais. O
          saldo atual é calculado dinamicamente a partir do saldo inicial e dos{" "}
          <strong>Lançamentos</strong> vinculados.
        </p>

        <form className="settings-form" onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="bank-account-name">Nome</label>
              <input
                id="bank-account-name"
                name="name"
                type="text"
                placeholder="Ex.: Conta Principal, Cartão Nubank"
                value={name}
                onChange={(event) => setName(event.target.value)}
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
                value={institution}
                onChange={(event) => setInstitution(event.target.value)}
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
                value={accountType}
                onChange={(event) =>
                  setAccountType(event.target.value as BankAccountType)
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
                value={initialBalanceInput}
                onChange={(event) => setInitialBalanceInput(event.target.value)}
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
                onClick={handleCancelEdit}
                disabled={saving}
              >
                Cancelar edição
              </button>
            )}
          </div>
        </form>
      </section>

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
            {visibleAccounts.map((account) => {
              const isConfirmingDelete = confirmingDeleteId === account.id;
              return (
                <li key={account.id} className="bank-account-card">
                  <div className="bank-account-main">
                    <div className="bank-account-title-row">
                      <strong className="bank-account-name">
                        {account.name}
                      </strong>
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
                    <span className="bank-account-balance-label">
                      Saldo atual
                    </span>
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
                      onClick={() => startEditing(account)}
                      disabled={saving}
                    >
                      Editar
                    </button>
                    {view === "active" ? (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => handleArchive(account)}
                        disabled={saving}
                      >
                        Arquivar
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => handleReactivate(account)}
                        disabled={saving}
                      >
                        Reativar
                      </button>
                    )}
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() => setConfirmingDeleteId(account.id)}
                      disabled={saving}
                    >
                      Excluir
                    </button>
                  </div>

                  {isConfirmingDelete && (
                    <div className="confirm-delete-bar">
                      <span>
                        Excluir definitivamente{" "}
                        <strong>{account.name}</strong>? Esta ação não pode ser
                        desfeita.
                      </span>
                      <div className="bank-account-actions">
                        <button
                          type="button"
                          className="danger-button"
                          onClick={() => handleConfirmDelete(account)}
                          disabled={saving}
                        >
                          Confirmar exclusão
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setConfirmingDeleteId(null)}
                          disabled={saving}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
