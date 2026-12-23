import { useEffect, useMemo, useState } from "react";
import {
  getFinancialMonthWindow,
  getReferenceMonthForDate,
  shiftReferenceMonth,
  type App,
  type BankAccount,
  type DashboardQuery,
  type DashboardSummary,
  type Person,
  type User,
} from "../packages/finance-app";
import { formatBankAccountLabel } from "./bank-account-label";
import { formatCentsAsBrl } from "./brl";
import {
  CategoryBreakdownChart,
  MonthlyEvolutionChart,
  PersonBreakdownChart,
} from "./DashboardCharts";
import { DashboardGoalsSummarySection } from "./DashboardGoalsSummarySection";
import { formatIsoDatePtBr, getTodayIsoDate } from "./dates";
import { getErrorMessage } from "./error-message";
import {
  decodeTriStateFilter,
  UNASSIGNED_FILTER_VALUE,
} from "./filter-values";
import { formatPercentPtBr } from "./percent";

export interface DashboardPendingNavigationPreset {
  readonly referenceMonth: string;
  readonly bankAccountId: string;
  readonly personFilter: string;
  readonly classification: "pending";
}

interface DashboardPanelProps {
  readonly app: App;
  readonly user: User;
  readonly onOpenPendingEntries: (
    preset: DashboardPendingNavigationPreset,
  ) => void;
  readonly onOpenGoals: (referenceMonth: string) => void;
  readonly onOpenUserArea: () => void;
}

interface DashboardFilterState {
  readonly referenceMonth: string;
  readonly bankAccountId: string;
  readonly personFilter: string;
}

interface ResolvedDashboardState {
  readonly summary: DashboardSummary;
  readonly bankAccountId: string;
}

function buildDashboardQuery(filters: DashboardFilterState): DashboardQuery {
  return {
    referenceMonth: filters.referenceMonth,
    bankAccountId: filters.bankAccountId || undefined,
    personId: decodeTriStateFilter(filters.personFilter),
  };
}

function formatPendingCountPhrase(count: number): string {
  return count === 1 ? "1 pendente" : `${count} pendentes`;
}

function getCommitmentToneClass(percent: number): string {
  if (percent > 100) {
    return "kpi-value--negative";
  }
  if (percent >= 80) {
    return "kpi-value--warning";
  }
  return "kpi-value--positive";
}

export function DashboardPanel({
  app,
  user,
  onOpenPendingEntries,
  onOpenGoals,
  onOpenUserArea,
}: DashboardPanelProps) {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [referenceLoadError, setReferenceLoadError] = useState<string | null>(
    null,
  );

  const [filters, setFilters] = useState<DashboardFilterState>(() => ({
    referenceMonth: getReferenceMonthForDate(
      getTodayIsoDate(),
      user.financialMonthStartDay,
    ),
    bankAccountId: "",
    personFilter: "",
  }));

  const [resolved, setResolved] = useState<ResolvedDashboardState | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const activeWindow = useMemo(() => {
    try {
      return getFinancialMonthWindow(
        filters.referenceMonth,
        user.financialMonthStartDay,
      );
    } catch {
      return null;
    }
  }, [filters.referenceMonth, user.financialMonthStartDay]);

  const resolvedAccountName = useMemo(() => {
    const accountId = resolved?.bankAccountId ?? "";
    if (!accountId) {
      return null;
    }
    const found = accounts.find((account) => account.id === accountId);
    return found ? formatBankAccountLabel(found) : "Conta Bancária selecionada";
  }, [accounts, resolved?.bankAccountId]);

  const summary = resolved?.summary ?? null;

  const hasSecondaryFilters =
    filters.bankAccountId !== "" || filters.personFilter !== "";

  // Load reference lists for global filter dropdowns
  useEffect(() => {
    let active = true;
    setReferenceLoadError(null);

    Promise.all([
      app.bankAccounts.list({ status: "all" }),
      app.people.list(),
    ])
      .then(([loadedAccounts, loadedPeople]) => {
        if (!active) {
          return;
        }
        setAccounts(loadedAccounts);
        setPeople(loadedPeople);
      })
      .catch(() => {
        if (active) {
          setReferenceLoadError(
            "Não foi possível carregar Contas Bancárias e Pessoas para os filtros.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [app]);

  // Single cancellation-safe effect for Dashboard summary
  useEffect(() => {
    let active = true;
    setLoadError(null);
    void user.expectedMonthlyIncomeCents;

    if (!activeWindow) {
      return () => {
        active = false;
      };
    }

    const query = buildDashboardQuery({
      ...filters,
      referenceMonth: activeWindow.referenceMonth,
    });
    const requestedBankAccountId = filters.bankAccountId;

    app.dashboard
      .getSummary(query)
      .then((loaded) => {
        if (active) {
          setResolved({
            summary: loaded,
            bankAccountId: requestedBankAccountId,
          });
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
  }, [app, activeWindow, filters, user.expectedMonthlyIncomeCents]);

  function handleShiftMonth(delta: number) {
    if (!activeWindow) {
      return;
    }
    setFilters((current) => ({
      ...current,
      referenceMonth: shiftReferenceMonth(activeWindow.referenceMonth, delta),
    }));
  }

  function handleClearSecondaryFilters() {
    setFilters((current) => ({
      ...current,
      bankAccountId: "",
      personFilter: "",
    }));
  }

  function handleOpenFilteredPending() {
    onOpenPendingEntries({
      referenceMonth: filters.referenceMonth,
      bankAccountId: filters.bankAccountId,
      personFilter: filters.personFilter,
      classification: "pending",
    });
  }

  function handleOpenAllPending() {
    onOpenPendingEntries({
      referenceMonth: "",
      bankAccountId: "",
      personFilter: "",
      classification: "pending",
    });
  }

  return (
    <>
      <section className="panel" aria-labelledby="dashboard-heading">
        <div className="panel-header panel-header--spread">
          <div>
            <h1 id="dashboard-heading">Olá, {user.name}</h1>
            <p className="panel-description">
              Dashboard analítico do seu <strong>Mês Financeiro</strong>.
            </p>
          </div>

          <div
            className="month-nav"
            role="group"
            aria-label="Navegar Mês Financeiro do Dashboard"
          >
            <button
              type="button"
              className="secondary-button"
              onClick={() => handleShiftMonth(-1)}
              disabled={!activeWindow}
            >
              Mês anterior
            </button>
            <div className="field field--inline">
              <label htmlFor="dashboard-filter-month" className="sr-only">
                Mês Financeiro
              </label>
              <input
                id="dashboard-filter-month"
                type="month"
                value={filters.referenceMonth}
                onChange={(event) => {
                  if (event.target.value) {
                    setFilters((current) => ({
                      ...current,
                      referenceMonth: event.target.value,
                    }));
                  }
                }}
              />
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => handleShiftMonth(1)}
              disabled={!activeWindow}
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

        <div className="dashboard-filters">
          <div className="form-grid entries-filters-row">
            <div className="field">
              <label htmlFor="dashboard-filter-bank-account">
                Filtrar por Conta Bancária
              </label>
              <select
                id="dashboard-filter-bank-account"
                value={filters.bankAccountId}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    bankAccountId: event.target.value,
                  }))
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
              <label htmlFor="dashboard-filter-person">
                Filtrar por Pessoa
              </label>
              <select
                id="dashboard-filter-person"
                value={filters.personFilter}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    personFilter: event.target.value,
                  }))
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

            <div className="field field--align-end">
              <button
                type="button"
                className="secondary-button"
                onClick={handleClearSecondaryFilters}
                disabled={!hasSecondaryFilters}
              >
                Limpar filtros
              </button>
            </div>
          </div>
        </div>

        {referenceLoadError && (
          <p className="error-banner entries-notice" role="alert">
            {referenceLoadError}
          </p>
        )}
      </section>

      {!hasLoaded ? (
        <section className="panel">
          <p className="muted-text">Carregando Dashboard...</p>
        </section>
      ) : loadError ? (
        <section className="panel">
          <p className="error-banner" role="alert">
            {loadError}
          </p>
        </section>
      ) : summary ? (
        <>
          <section
            className={
              summary.pendingEntriesCount > 0
                ? "pending-callout pending-callout--attention"
                : summary.totalPendingEntriesCount > 0
                  ? "pending-callout pending-callout--info"
                  : "pending-callout pending-callout--clear"
            }
            aria-label="Lançamentos pendentes de classificação"
          >
            <div className="pending-callout-body">
              <div className="pending-callout-title-row">
                <strong className="pending-callout-title">
                  {summary.pendingEntriesCount === 1
                    ? "1 Lançamento pendente de classificação"
                    : `${summary.pendingEntriesCount} Lançamentos pendentes de classificação`}
                </strong>
                {summary.pendingEntriesCount > 0 && (
                  <span className="pending-badge">Ação recomendada</span>
                )}
              </div>
              <p className="pending-callout-description">
                {summary.pendingEntriesCount > 0
                  ? summary.totalPendingEntriesCount >
                    summary.pendingEntriesCount
                    ? `Sem Pessoa ou sem Categoria neste recorte (${formatPendingCountPhrase(summary.totalPendingEntriesCount)} no total).`
                    : "Sem Pessoa ou sem Categoria no Mês Financeiro e filtros selecionados."
                  : summary.totalPendingEntriesCount > 0
                    ? `Nenhum pendente neste recorte, mas há ${formatPendingCountPhrase(summary.totalPendingEntriesCount)} em outros períodos ou filtros.`
                    : "Todos os seus Lançamentos possuem Pessoa e Categoria atribuídas."}
              </p>
            </div>

            <div className="pending-callout-actions">
              {summary.pendingEntriesCount > 0 ? (
                <button
                  type="button"
                  className="primary-button"
                  onClick={handleOpenFilteredPending}
                >
                  Classificar pendentes ({summary.pendingEntriesCount})
                </button>
              ) : summary.totalPendingEntriesCount > 0 ? (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleOpenAllPending}
                >
                  Ver todos os pendentes ({summary.totalPendingEntriesCount})
                </button>
              ) : (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleOpenFilteredPending}
                >
                  Ver Lançamentos pendentes
                </button>
              )}
            </div>
          </section>

          <section
            className="kpi-grid"
            aria-label="Indicadores financeiros do Mês Financeiro"
          >
            <article className="kpi-card">
              <span className="kpi-label">Saldo total</span>
              <strong
                className={
                  summary.totalBalanceCents < 0
                    ? "kpi-value kpi-value--negative"
                    : "kpi-value kpi-value--positive"
                }
              >
                {formatCentsAsBrl(summary.totalBalanceCents)}
              </strong>
              <span className="kpi-caption">
                {resolvedAccountName ?? "Contas Bancárias ativas"}
              </span>
            </article>

            <article className="kpi-card">
              <span className="kpi-label">Receitas do mês</span>
              <strong className="kpi-value kpi-value--positive">
                {formatCentsAsBrl(summary.incomeCents)}
              </strong>
              <span className="kpi-caption">
                Entradas em {summary.window.referenceMonth}
              </span>
            </article>

            <article className="kpi-card">
              <span className="kpi-label">Despesas do mês</span>
              <strong
                className={
                  summary.expensesCents > 0
                    ? "kpi-value kpi-value--negative"
                    : "kpi-value"
                }
              >
                {formatCentsAsBrl(summary.expensesCents)}
              </strong>
              <span className="kpi-caption">
                Saídas em {summary.window.referenceMonth}
              </span>
            </article>

            <article className="kpi-card">
              <span className="kpi-label">Resultado do mês</span>
              <strong
                className={
                  summary.netResultCents < 0
                    ? "kpi-value kpi-value--negative"
                    : "kpi-value kpi-value--positive"
                }
              >
                {formatCentsAsBrl(summary.netResultCents)}
              </strong>
              <span className="kpi-caption">Receitas - Despesas</span>
            </article>

            <article className="kpi-card">
              <span className="kpi-label">Renda comprometida</span>
              {summary.incomeCommitmentPercent !== null &&
              summary.expectedMonthlyIncomeCents !== null ? (
                <>
                  <strong
                    className={`kpi-value ${getCommitmentToneClass(summary.incomeCommitmentPercent)}`}
                  >
                    {formatPercentPtBr(summary.incomeCommitmentPercent)}
                  </strong>
                  <span className="kpi-caption">
                    de {formatCentsAsBrl(summary.expectedMonthlyIncomeCents)}
                  </span>
                </>
              ) : (
                <>
                  <strong className="kpi-value kpi-value--muted">
                    {summary.expectedMonthlyIncomeCents === 0
                      ? "Renda zerada"
                      : "Renda não informada"}
                  </strong>
                  <button
                    type="button"
                    className="link-button kpi-action-link"
                    onClick={onOpenUserArea}
                  >
                    {summary.expectedMonthlyIncomeCents === 0
                      ? "Atualizar na Área do Usuário"
                      : "Informar na Área do Usuário"}
                  </button>
                </>
              )}
            </article>
          </section>

          <div className="dashboard-charts-grid">
            <CategoryBreakdownChart
              items={summary.expensesByCategory}
              totalExpensesCents={summary.expensesCents}
            />
            <PersonBreakdownChart items={summary.expensesByPerson} />
          </div>

          <MonthlyEvolutionChart
            points={summary.monthlyEvolution}
            selectedReferenceMonth={summary.window.referenceMonth}
          />

          <DashboardGoalsSummarySection
            goals={summary.goals}
            referenceMonth={
              activeWindow?.referenceMonth ?? summary.window.referenceMonth
            }
            onOpenGoals={onOpenGoals}
          />
        </>
      ) : null}
    </>
  );
}
