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
  type ClassifyEntryInput,
  type Entry,
  type EntryClassificationFilter,
  type ListEntriesFilter,
  type Person,
  type User,
} from "../packages/finance-app";
import { formatBankAccountLabel } from "./bank-account-label";
import {
  formatCentsForInput,
  parseOptionalNonNegativeBrlCents,
} from "./brl";
import { formatIsoDatePtBr, getTodayIsoDate } from "./dates";
import { EntryForm, type EntryFormValues } from "./EntryForm";
import { EntryRowCard } from "./EntryRowCard";
import { getErrorMessage } from "./error-message";
import {
  decodeTriStateFilter,
  UNASSIGNED_FILTER_VALUE,
} from "./filter-values";

export interface EntriesInitialFilter {
  readonly referenceMonth?: string;
  readonly bankAccountId?: string;
  readonly personFilter?: string;
  readonly classification?: EntryClassificationFilter;
}

interface EntriesPanelProps {
  readonly app: App;
  readonly user: User;
  readonly initialFilter?: EntriesInitialFilter | null;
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
    personId: decodeTriStateFilter(filters.personFilter),
    categoryId: decodeTriStateFilter(filters.categoryFilter),
    classification: filters.classification,
    search: filters.search.trim() || undefined,
  };
}

export function EntriesPanel({
  app,
  user,
  initialFilter,
}: EntriesPanelProps) {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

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
    referenceMonth:
      initialFilter?.referenceMonth !== undefined
        ? initialFilter.referenceMonth
        : getReferenceMonthForDate(
            getTodayIsoDate(),
            user.financialMonthStartDay,
          ),
    bankAccountId: initialFilter?.bankAccountId ?? "",
    personFilter: initialFilter?.personFilter ?? "",
    categoryFilter: "",
    classification: initialFilter?.classification ?? "all",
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
        accounts.map((account) => [account.id, formatBankAccountLabel(account)]),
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

  // Single cancellation-safe source of truth for filtered Lançamentos
  useEffect(() => {
    let active = true;
    setLoadError(null);
    void reloadTick;

    app.entries
      .list(buildListFilter(filters))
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
  }, [app, filters, reloadTick]);

  function handleFormChange(patch: Partial<EntryFormValues>) {
    setFormValues((current) => ({ ...current, ...patch }));
  }

  function handleFilterChange(patch: Partial<EntryFilterState>) {
    setFilters((current) => ({ ...current, ...patch }));
  }

  function handleShiftMonth(delta: number) {
    if (!activeWindow) {
      return;
    }
    setFilters((current) => ({
      ...current,
      referenceMonth: shiftReferenceMonth(activeWindow.referenceMonth, delta),
    }));
  }

  function handleClearFilters() {
    setFilters((current) => ({
      ...current,
      referenceMonth:
        current.referenceMonth ||
        getReferenceMonthForDate(
          getTodayIsoDate(),
          user.financialMonthStartDay,
        ),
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

  async function runEntryMutation(
    action: () => Promise<void>,
    message: string,
  ) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setBusy(true);
    try {
      await action();
      setReloadTick((current) => current + 1);
      setSuccessMessage(message);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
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
    await runEntryMutation(
      async () => {
        const saved = isEditing
          ? await app.entries.update(editingEntry.id, payload)
          : await app.entries.create(payload);

        const savedMonth = getReferenceMonthForDate(
          saved.occurredOn,
          user.financialMonthStartDay,
        );
        if (
          filters.referenceMonth !== "" &&
          savedMonth !== filters.referenceMonth
        ) {
          setFilters((current) => ({ ...current, referenceMonth: savedMonth }));
        }
        resetForm(defaultBankAccountId);
      },
      isEditing
        ? "Lançamento atualizado com sucesso."
        : "Lançamento registrado com sucesso.",
    );
  }

  async function handleQuickClassify(entry: Entry, patch: ClassifyEntryInput) {
    await runEntryMutation(async () => {
      const updated = await app.entries.classify(entry.id, patch);
      if (editingEntry?.id === entry.id) {
        setEditingEntry(updated);
        setFormValues((current) => ({
          ...current,
          personId: updated.personId ?? "",
          categoryId: updated.categoryId ?? "",
        }));
      }
    }, "Classificação atualizada com sucesso.");
  }

  async function handleConfirmDelete(entry: Entry) {
    setConfirmingDeleteId(null);
    await runEntryMutation(async () => {
      await app.entries.delete(entry.id);
      if (editingEntry?.id === entry.id) {
        resetForm(defaultBankAccountId);
      }
    }, "Lançamento excluído definitivamente.");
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

          <div
            className="month-nav"
            role="group"
            aria-label="Navegar Mês Financeiro"
          >
            <button
              type="button"
              className="secondary-button"
              onClick={() => handleShiftMonth(-1)}
              disabled={busy || !activeWindow}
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
              disabled={busy || !activeWindow}
            >
              Próximo mês
            </button>
          </div>
        </div>

        {activeWindow ? (
          <p className="window-preview">
            <strong>Mês Financeiro</strong> ({activeWindow.referenceMonth},
            início dia {activeWindow.startDay}):{" "}
            <strong>
              {formatIsoDatePtBr(activeWindow.startDate)} até{" "}
              {formatIsoDatePtBr(activeWindow.endDate)}
            </strong>
            .
          </p>
        ) : (
          <p className="window-preview">
            Exibindo <strong>Lançamentos</strong> de todos os{" "}
            <strong>Meses Financeiros</strong>. Selecione um mês ou clique em{" "}
            <strong>Limpar filtros</strong> para voltar ao mês atual.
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
                <option value="">Todas as Contas Bancárias</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {formatBankAccountLabel(account)}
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
                <option value={UNASSIGNED_FILTER_VALUE}>Sem Categoria</option>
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
              <label htmlFor="entries-filter-classification">
                Classificação
              </label>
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
