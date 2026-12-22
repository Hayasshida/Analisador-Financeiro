import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  getFinancialMonthWindow,
  getReferenceMonthForDate,
  shiftReferenceMonth,
  type App,
  type BankAccount,
  type Category,
  type Entry,
  type EntryClassificationFilter,
  type ListEntriesFilter,
  type Person,
  type User,
} from "../packages/finance-app";
import {
  formatCentsAsBrl,
  formatCentsForInput,
  parseOptionalNonNegativeBrlCents,
} from "./brl";
import { formatIsoDatePtBr, getTodayIsoDate } from "./dates";
import { getErrorMessage } from "./error-message";

type EntryDirection = "expense" | "income";

const UNASSIGNED_FILTER_VALUE = "__unassigned__";

interface EntriesPanelProps {
  readonly app: App;
  readonly user: User;
}

interface EntryFormValues {
  readonly direction: EntryDirection;
  readonly amountInput: string;
  readonly occurredOn: string;
  readonly description: string;
  readonly bankAccountId: string;
  readonly personId: string;
  readonly categoryId: string;
}

interface EntryFilterState {
  readonly referenceMonth: string;
  readonly bankAccountId: string;
  readonly personFilter: string;
  readonly categoryFilter: string;
  readonly classification: EntryClassificationFilter;
  readonly search: string;
}

function createInitialFormValues(defaultBankAccountId: string): EntryFormValues {
  return {
    direction: "expense",
    amountInput: "",
    occurredOn: getTodayIsoDate(),
    description: "",
    bankAccountId: defaultBankAccountId,
    personId: "",
    categoryId: "",
  };
}

function buildListFilter(filters: EntryFilterState): ListEntriesFilter {
  return {
    referenceMonth: filters.referenceMonth || undefined,
    bankAccountId: filters.bankAccountId || undefined,
    personId:
      filters.personFilter === ""
        ? undefined
        : filters.personFilter === UNASSIGNED_FILTER_VALUE
          ? null
          : filters.personFilter,
    categoryId:
      filters.categoryFilter === ""
        ? undefined
        : filters.categoryFilter === UNASSIGNED_FILTER_VALUE
          ? null
          : filters.categoryFilter,
    classification: filters.classification,
    search: filters.search.trim() || undefined,
  };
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

function EntryForm({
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
                    {account.archivedAt
                      ? `${account.name} (Arquivada)`
                      : account.name}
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
              <option value="">Sem categoria</option>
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

interface EntryRowCardProps {
  readonly entry: Entry;
  readonly bankAccountName: string;
  readonly people: readonly Person[];
  readonly categories: readonly Category[];
  readonly busy: boolean;
  readonly isConfirmingDelete: boolean;
  readonly onQuickClassify: (
    entry: Entry,
    patch: { readonly personId?: string | null; readonly categoryId?: string | null },
  ) => void;
  readonly onEdit: (entry: Entry) => void;
  readonly onRequestDelete: (id: string) => void;
  readonly onConfirmDelete: (entry: Entry) => void;
  readonly onCancelDelete: () => void;
}

function EntryRowCard({
  entry,
  bankAccountName,
  people,
  categories,
  busy,
  isConfirmingDelete,
  onQuickClassify,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: EntryRowCardProps) {
  const isPending = entry.personId === null || entry.categoryId === null;

  return (
    <li className="entry-card">
      <div className="entry-card-top">
        <div className="entry-main">
          <div className="entry-title-row">
            <strong className="entry-description">{entry.description}</strong>
            <span className="type-badge">
              {entry.source === "ofx" ? "OFX" : "Manual"}
            </span>
            {isPending && (
              <span className="pending-badge">Pendente</span>
            )}
          </div>
          <span className="entry-meta">
            {formatIsoDatePtBr(entry.occurredOn)} · {bankAccountName}
          </span>
        </div>

        <strong
          className={
            entry.amountCents < 0
              ? "entry-amount entry-amount--expense"
              : "entry-amount entry-amount--income"
          }
        >
          {formatCentsAsBrl(entry.amountCents)}
        </strong>
      </div>

      <div className="entry-card-controls">
        <div className="entry-inline-classify">
          <select
            className="inline-select"
            aria-label={`Pessoa de ${entry.description}`}
            value={entry.personId ?? ""}
            onChange={(event) =>
              onQuickClassify(entry, {
                personId: event.target.value || null,
              })
            }
            disabled={busy}
          >
            <option value="">Não atribuído</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>

          <select
            className="inline-select"
            aria-label={`Categoria de ${entry.description}`}
            value={entry.categoryId ?? ""}
            onChange={(event) =>
              onQuickClassify(entry, {
                categoryId: event.target.value || null,
              })
            }
            disabled={busy}
          >
            <option value="">Sem categoria</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>

        <div className="entity-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => onEdit(entry)}
            disabled={busy}
          >
            Editar
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={() => onRequestDelete(entry.id)}
            disabled={busy}
          >
            Excluir
          </button>
        </div>
      </div>

      {isConfirmingDelete && (
        <div className="confirm-delete-bar">
          <span>
            Excluir definitivamente <strong>{entry.description}</strong>? O
            saldo da Conta Bancária será recalculado imediatamente.
            {entry.source === "ofx"
              ? " Lançamentos importados excluídos poderão retornar em futuras importações OFX."
              : ""}
          </span>
          <div className="entity-actions">
            <button
              type="button"
              className="danger-button"
              onClick={() => onConfirmDelete(entry)}
              disabled={busy}
            >
              Confirmar exclusão
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={onCancelDelete}
              disabled={busy}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

export function EntriesPanel({ app, user }: EntriesPanelProps) {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [formValues, setFormValues] = useState<EntryFormValues>(() =>
    createInitialFormValues(""),
  );
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [filters, setFilters] = useState<EntryFilterState>(() => ({
    referenceMonth: getReferenceMonthForDate(
      getTodayIsoDate(),
      user.financialMonthStartDay,
    ),
    bankAccountId: "",
    personFilter: "",
    categoryFilter: "",
    classification: "all",
    search: "",
  }));

  const activeAccounts = useMemo(
    () => accounts.filter((account) => account.archivedAt === null),
    [accounts],
  );

  const defaultBankAccountId = activeAccounts[0]?.id ?? "";

  const accountNameById = useMemo(
    () =>
      new Map(
        accounts.map((account) => [
          account.id,
          account.archivedAt ? `${account.name} (Arquivada)` : account.name,
        ]),
      ),
    [accounts],
  );

  const selectableAccounts = useMemo(() => {
    if (!editingEntry) {
      return activeAccounts;
    }
    const hasCurrentAccount = activeAccounts.some(
      (account) => account.id === editingEntry.bankAccountId,
    );
    if (hasCurrentAccount) {
      return activeAccounts;
    }
    const archivedCurrent = accounts.find(
      (account) => account.id === editingEntry.bankAccountId,
    );
    return archivedCurrent ? [archivedCurrent, ...activeAccounts] : activeAccounts;
  }, [accounts, activeAccounts, editingEntry]);

  const activeWindow = useMemo(() => {
    if (!filters.referenceMonth) {
      return null;
    }
    try {
      return getFinancialMonthWindow(
        filters.referenceMonth,
        user.financialMonthStartDay,
      );
    } catch {
      return null;
    }
  }, [filters.referenceMonth, user.financialMonthStartDay]);

  const periodSummary = useMemo(() => {
    let incomeCents = 0;
    let expenseCents = 0;
    for (const entry of entries) {
      if (entry.amountCents > 0) {
        incomeCents += entry.amountCents;
      } else {
        expenseCents += entry.amountCents;
      }
    }
    return {
      incomeCents,
      expenseCents,
      netCents: incomeCents + expenseCents,
    };
  }, [entries]);

  const resetForm = useCallback((accountId: string) => {
    setEditingEntry(null);
    setFormValues(createInitialFormValues(accountId));
  }, []);

  // Load reference lists (Contas Bancárias, Pessoas, Categorias)
  useEffect(() => {
    let active = true;
    setEditingEntry(null);
    setConfirmingDeleteId(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    Promise.all([
      app.bankAccounts.list({ status: "all" }),
      app.people.list(),
      app.categories.list(),
    ])
      .then(([loadedAccounts, loadedPeople, loadedCategories]) => {
        if (!active) {
          return;
        }
        setAccounts(loadedAccounts);
        setPeople(loadedPeople);
        setCategories(loadedCategories);
        const firstActiveId =
          loadedAccounts.find((account) => account.archivedAt === null)?.id ??
          "";
        setFormValues((current) =>
          current.bankAccountId
            ? current
            : { ...current, bankAccountId: firstActiveId },
        );
      })
      .catch(() => {
        if (active) {
          setLoadError(
            "Não foi possível carregar os cadastros auxiliares de Lançamentos.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [app]);

  const fetchFilteredEntries = useCallback(
    async (currentFilters: EntryFilterState): Promise<Entry[]> => {
      return app.entries.list(buildListFilter(currentFilters));
    },
    [app],
  );

  // Load filtered Lançamentos whenever filters change
  useEffect(() => {
    let active = true;
    setLoadError(null);

    fetchFilteredEntries(filters)
      .then((loaded) => {
        if (active) {
          setEntries(loaded);
          setHasLoaded(true);
        }
      })
      .catch((error) => {
        if (active) {
          setLoadError(getErrorMessage(error));
          setHasLoaded(true);
        }
      });

    return () => {
      active = false;
    };
  }, [fetchFilteredEntries, filters]);

  function handleFormChange(patch: Partial<EntryFormValues>) {
    setFormValues((current) => ({ ...current, ...patch }));
  }

  function handleFilterChange(patch: Partial<EntryFilterState>) {
    setFilters((current) => ({ ...current, ...patch }));
  }

  function handleShiftMonth(delta: number) {
    if (!filters.referenceMonth) {
      return;
    }
    setFilters((current) => ({
      ...current,
      referenceMonth: shiftReferenceMonth(current.referenceMonth, delta),
    }));
  }

  function handleClearFilters() {
    setFilters((current) => ({
      ...current,
      bankAccountId: "",
      personFilter: "",
      categoryFilter: "",
      classification: "all",
      search: "",
    }));
  }

  function startEditing(entry: Entry) {
    setEditingEntry(entry);
    setFormValues({
      direction: entry.amountCents < 0 ? "expense" : "income",
      amountInput: formatCentsForInput(Math.abs(entry.amountCents)),
      occurredOn: entry.occurredOn,
      description: entry.description,
      bankAccountId: entry.bankAccountId,
      personId: entry.personId ?? "",
      categoryId: entry.categoryId ?? "",
    });
    setConfirmingDeleteId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleCancelEdit() {
    resetForm(defaultBankAccountId);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedAmount = parseOptionalNonNegativeBrlCents(
      formValues.amountInput,
    );
    if (!parsedAmount.ok || parsedAmount.value === null || parsedAmount.value <= 0) {
      setErrorMessage(
        "Informe um valor válido maior que R$ 0,00 (ex.: 120,50).",
      );
      return;
    }

    const signedAmountCents =
      formValues.direction === "expense"
        ? -parsedAmount.value
        : parsedAmount.value;

    const payload = {
      bankAccountId: formValues.bankAccountId,
      amountCents: signedAmountCents,
      occurredOn: formValues.occurredOn,
      description: formValues.description,
      personId: formValues.personId || null,
      categoryId: formValues.categoryId || null,
    };

    const isEditing = editingEntry !== null;
    setBusy(true);
    try {
      const saved = isEditing
        ? await app.entries.update(editingEntry.id, payload)
        : await app.entries.create(payload);

      const savedMonth = getReferenceMonthForDate(
        saved.occurredOn,
        user.financialMonthStartDay,
      );
      if (savedMonth !== filters.referenceMonth) {
        setFilters((current) => ({ ...current, referenceMonth: savedMonth }));
      } else {
        const refreshed = await fetchFilteredEntries(filters);
        setEntries(refreshed);
      }

      resetForm(defaultBankAccountId);
      setSuccessMessage(
        isEditing
          ? "Lançamento atualizado com sucesso."
          : "Lançamento registrado com sucesso.",
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickClassify(
    entry: Entry,
    patch: {
      readonly personId?: string | null;
      readonly categoryId?: string | null;
    },
  ) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setBusy(true);
    try {
      await app.entries.classify(entry.id, patch);
      const refreshed = await fetchFilteredEntries(filters);
      setEntries(refreshed);
      setSuccessMessage("Classificação atualizada com sucesso.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete(entry: Entry) {
    setConfirmingDeleteId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
    setBusy(true);
    try {
      await app.entries.delete(entry.id);
      const refreshed = await fetchFilteredEntries(filters);
      setEntries(refreshed);
      if (editingEntry?.id === entry.id) {
        resetForm(defaultBankAccountId);
      }
      setSuccessMessage("Lançamento excluído definitivamente.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <EntryForm
        entriesCount={entries.length}
        editingEntry={editingEntry}
        values={formValues}
        selectableAccounts={selectableAccounts}
        hasActiveAccounts={activeAccounts.length > 0}
        people={people}
        categories={categories}
        saving={busy}
        errorMessage={errorMessage}
        successMessage={successMessage}
        onChange={handleFormChange}
        onSubmit={handleSubmit}
        onCancelEdit={handleCancelEdit}
      />

      <section className="panel" aria-labelledby="entries-list-heading">
        <div className="panel-header panel-header--spread">
          <div className="panel-header-title">
            <h2 id="entries-list-heading">Lançamentos do período</h2>
            <span className="count-pill">{entries.length}</span>
          </div>

          <div className="month-nav" role="group" aria-label="Navegar Mês Financeiro">
            <button
              type="button"
              className="secondary-button"
              onClick={() => handleShiftMonth(-1)}
              disabled={busy}
            >
              Mês anterior
            </button>
            <div className="field field--inline">
              <label htmlFor="entries-filter-month" className="sr-only">
                Mês Financeiro
              </label>
              <input
                id="entries-filter-month"
                type="month"
                value={filters.referenceMonth}
                onChange={(event) =>
                  handleFilterChange({ referenceMonth: event.target.value })
                }
                disabled={busy}
              />
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => handleShiftMonth(1)}
              disabled={busy}
            >
              Próximo mês
            </button>
          </div>
        </div>

        {activeWindow && (
          <p className="window-preview">
            <strong>Mês Financeiro</strong> ({activeWindow.referenceMonth},
            início dia {activeWindow.startDay}):{" "}
            <strong>
              {formatIsoDatePtBr(activeWindow.startDate)} até{" "}
              {formatIsoDatePtBr(activeWindow.endDate)}
            </strong>
            .
          </p>
        )}

        <div className="entries-filters">
          <div className="form-grid">
            <div className="field">
              <label htmlFor="entries-filter-bank-account">
                Filtrar por Conta Bancária
              </label>
              <select
                id="entries-filter-bank-account"
                value={filters.bankAccountId}
                onChange={(event) =>
                  handleFilterChange({ bankAccountId: event.target.value })
                }
              >
                <option value="">Todas as contas</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.archivedAt
                      ? `${account.name} (Arquivada)`
                      : account.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="entries-filter-person">Filtrar por Pessoa</label>
              <select
                id="entries-filter-person"
                value={filters.personFilter}
                onChange={(event) =>
                  handleFilterChange({ personFilter: event.target.value })
                }
              >
                <option value="">Todas as Pessoas</option>
                <option value={UNASSIGNED_FILTER_VALUE}>Não atribuído</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="entries-filter-category">
                Filtrar por Categoria
              </label>
              <select
                id="entries-filter-category"
                value={filters.categoryFilter}
                onChange={(event) =>
                  handleFilterChange({ categoryFilter: event.target.value })
                }
              >
                <option value="">Todas as Categorias</option>
                <option value={UNASSIGNED_FILTER_VALUE}>Sem categoria</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-grid entries-filters-row">
            <div className="field">
              <label htmlFor="entries-filter-classification">Classificação</label>
              <select
                id="entries-filter-classification"
                value={filters.classification}
                onChange={(event) =>
                  handleFilterChange({
                    classification: event.target
                      .value as EntryClassificationFilter,
                  })
                }
              >
                <option value="all">Todos</option>
                <option value="pending">
                  Pendentes (sem Pessoa ou Categoria)
                </option>
                <option value="missing_person">Sem Pessoa</option>
                <option value="missing_category">Sem Categoria</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="entries-filter-search">Buscar descrição</label>
              <input
                id="entries-filter-search"
                type="search"
                placeholder="Digite parte da descrição..."
                value={filters.search}
                onChange={(event) =>
                  handleFilterChange({ search: event.target.value })
                }
              />
            </div>

            <div className="field field--align-end">
              <button
                type="button"
                className="secondary-button"
                onClick={handleClearFilters}
              >
                Limpar filtros
              </button>
            </div>
          </div>
        </div>

        <dl className="entries-summary">
          <div>
            <dt>Entradas</dt>
            <dd className="entry-amount--income">
              {formatCentsAsBrl(periodSummary.incomeCents)}
            </dd>
          </div>
          <div>
            <dt>Saídas</dt>
            <dd className="entry-amount--expense">
              {formatCentsAsBrl(periodSummary.expenseCents)}
            </dd>
          </div>
          <div>
            <dt>Resultado</dt>
            <dd
              className={
                periodSummary.netCents < 0
                  ? "entry-amount--expense"
                  : "entry-amount--income"
              }
            >
              {formatCentsAsBrl(periodSummary.netCents)}
            </dd>
          </div>
        </dl>

        <div className="entity-list-section">
          {!hasLoaded ? (
            <p className="muted-text">Carregando Lançamentos...</p>
          ) : loadError ? (
            <p className="error-banner" role="alert">
              {loadError}
            </p>
          ) : entries.length === 0 ? (
            <p className="muted-text">
              Nenhum Lançamento encontrado para os filtros selecionados.
            </p>
          ) : (
            <ul className="entry-list" aria-label="Lista de Lançamentos">
              {entries.map((entry) => (
                <EntryRowCard
                  key={entry.id}
                  entry={entry}
                  bankAccountName={
                    accountNameById.get(entry.bankAccountId) ?? "Conta Bancária"
                  }
                  people={people}
                  categories={categories}
                  busy={busy}
                  isConfirmingDelete={confirmingDeleteId === entry.id}
                  onQuickClassify={handleQuickClassify}
                  onEdit={startEditing}
                  onRequestDelete={setConfirmingDeleteId}
                  onConfirmDelete={handleConfirmDelete}
                  onCancelDelete={() => setConfirmingDeleteId(null)}
                />
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
