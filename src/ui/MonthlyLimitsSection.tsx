import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  getReferenceMonthForDate,
  type App,
  type Category,
  type MonthlyLimitProgress,
  type Person,
  type User,
} from "../packages/finance-app";
import {
  formatCentsAsBrl,
  formatCentsForInput,
  parsePositiveBrlCents,
} from "./brl";
import { getTodayIsoDate, tryGetFinancialMonthWindow } from "./dates";
import { getErrorMessage } from "./error-message";
import { FinancialMonthNavigator } from "./FinancialMonthNavigator";
import { MONTHLY_LIMIT_STATUS_LABELS } from "./goal-labels";
import { GoalProgressBar } from "./GoalProgressBar";
import { formatPercentPtBr } from "./percent";

type PendingAction = "idle" | "saving-form" | "deleting";

interface MonthlyLimitFormValues {
  readonly name: string;
  readonly targetInput: string;
  readonly categoryId: string;
  readonly personId: string;
}

const INITIAL_FORM_VALUES: MonthlyLimitFormValues = {
  name: "",
  targetInput: "",
  categoryId: "",
  personId: "",
};

interface MonthlyLimitsSectionProps {
  readonly app: App;
  readonly user: User;
  readonly people: readonly Person[];
  readonly categories: readonly Category[];
  readonly initialReferenceMonth?: string;
}

export function MonthlyLimitsSection({
  app,
  user,
  people,
  categories,
  initialReferenceMonth,
}: MonthlyLimitsSectionProps) {
  const [referenceMonth, setReferenceMonth] = useState(
    () =>
      initialReferenceMonth ??
      getReferenceMonthForDate(getTodayIsoDate(), user.financialMonthStartDay),
  );
  const [limits, setLimits] = useState<MonthlyLimitProgress[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [formValues, setFormValues] =
    useState<MonthlyLimitFormValues>(INITIAL_FORM_VALUES);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [pendingAction, setPendingAction] = useState<PendingAction>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isBusy = pendingAction !== "idle";

  const categoryNameById = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  );
  const personNameById = useMemo(
    () => new Map(people.map((person) => [person.id, person.name])),
    [people],
  );

  const activeWindow = useMemo(
    () => tryGetFinancialMonthWindow(referenceMonth, user.financialMonthStartDay),
    [referenceMonth, user.financialMonthStartDay],
  );

  const resetForm = useCallback(() => {
    setEditingGoalId(null);
    setFormValues(INITIAL_FORM_VALUES);
  }, []);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    void reloadTick;

    if (!activeWindow) {
      return () => {
        active = false;
      };
    }

    app.goals
      .listMonthlyLimits({ referenceMonth: activeWindow.referenceMonth })
      .then((loaded) => {
        if (active) {
          setLimits(loaded);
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
  }, [app, activeWindow, reloadTick]);

  function startEditing(goal: MonthlyLimitProgress) {
    setEditingGoalId(goal.id);
    setFormValues({
      name: goal.name,
      targetInput: formatCentsForInput(goal.targetCents),
      categoryId: goal.categoryId ?? "",
      personId: goal.personId ?? "",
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

  async function runMutation(
    actionKind: Exclude<PendingAction, "idle">,
    action: () => Promise<void>,
    message: string,
  ) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setPendingAction(actionKind);
    try {
      await action();
      setReloadTick((current) => current + 1);
      setSuccessMessage(message);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setPendingAction("idle");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const targetCents = parsePositiveBrlCents(formValues.targetInput);
    if (targetCents === null) {
      setErrorMessage(
        "Informe um valor limite válido maior que R$ 0,00 (ex.: 600,00).",
      );
      return;
    }

    const payload = {
      name: formValues.name,
      targetCents,
      categoryId: formValues.categoryId || null,
      personId: formValues.personId || null,
    };

    const isEditing = editingGoalId !== null;
    await runMutation(
      "saving-form",
      async () => {
        if (isEditing) {
          await app.goals.updateMonthlyLimit(editingGoalId, payload);
        } else {
          await app.goals.createMonthlyLimit(payload);
        }
        resetForm();
      },
      isEditing
        ? "Limite de Gasto Mensal atualizado com sucesso."
        : "Limite de Gasto Mensal criado com sucesso.",
    );
  }

  async function handleConfirmDelete(goal: MonthlyLimitProgress) {
    await runMutation(
      "deleting",
      async () => {
        try {
          await app.goals.delete(goal.id);
          if (editingGoalId === goal.id) {
            resetForm();
          }
        } finally {
          setConfirmingDeleteId(null);
        }
      },
      "Meta excluída com sucesso.",
    );
  }

  return (
    <section className="panel" aria-labelledby="monthly-limits-heading">
      <FinancialMonthNavigator
        header={
          <div className="panel-header-title">
            <h2 id="monthly-limits-heading">Limites de Gasto Mensal</h2>
            <span className="count-pill">{limits.length}</span>
          </div>
        }
        description={
          <p className="panel-description">
            Defina limites de gasto para o <strong>Mês Financeiro</strong> —
            gerais ou filtrados por <strong>Categoria</strong> e/ou{" "}
            <strong>Pessoa</strong> — apurados automaticamente a partir dos seus{" "}
            <strong>Lançamentos</strong>.
          </p>
        }
        referenceMonth={referenceMonth}
        financialMonthStartDay={user.financialMonthStartDay}
        onChangeReferenceMonth={setReferenceMonth}
        disabled={isBusy}
        navAriaLabel="Navegar Mês Financeiro dos Limites"
        inputId="goals-filter-month"
        previewClassName="goals-window-preview"
      />

      <form className="settings-form" onSubmit={handleSubmit} noValidate>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="monthly-limit-name">Nome do limite</label>
            <input
              id="monthly-limit-name"
              type="text"
              placeholder="Ex.: Limite Alimentação, Limite Geral"
              value={formValues.name}
              onChange={(event) =>
                setFormValues((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
              disabled={isBusy}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="monthly-limit-target">Valor limite (R$)</label>
            <input
              id="monthly-limit-target"
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 600,00"
              value={formValues.targetInput}
              onChange={(event) =>
                setFormValues((current) => ({
                  ...current,
                  targetInput: event.target.value,
                }))
              }
              disabled={isBusy}
              required
            />
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="monthly-limit-category">Categoria (opcional)</label>
            <select
              id="monthly-limit-category"
              value={formValues.categoryId}
              onChange={(event) =>
                setFormValues((current) => ({
                  ...current,
                  categoryId: event.target.value,
                }))
              }
              disabled={isBusy}
            >
              <option value="">Todas as Categorias</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="monthly-limit-person">Pessoa (opcional)</label>
            <select
              id="monthly-limit-person"
              value={formValues.personId}
              onChange={(event) =>
                setFormValues((current) => ({
                  ...current,
                  personId: event.target.value,
                }))
              }
              disabled={isBusy}
            >
              <option value="">Todas as Pessoas</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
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
          <button type="submit" className="primary-button" disabled={isBusy}>
            {pendingAction === "saving-form"
              ? "Salvando..."
              : editingGoalId !== null
                ? "Salvar alterações"
                : "Criar Limite"}
          </button>
          {editingGoalId !== null && (
            <button
              type="button"
              className="secondary-button"
              onClick={handleCancelEdit}
              disabled={isBusy}
            >
              Cancelar edição
            </button>
          )}
        </div>
      </form>

      <div className="entity-list-section">
        {!hasLoaded ? (
          <p className="muted-text">Carregando Limites de Gasto Mensal...</p>
        ) : loadError ? (
          <p className="error-banner" role="alert">
            {loadError}
          </p>
        ) : limits.length === 0 ? (
          <p className="muted-text">
            Nenhum Limite de Gasto Mensal cadastrado.
          </p>
        ) : (
          <ul
            className="goal-list"
            aria-label="Lista de Limites de Gasto Mensal"
          >
            {limits.map((goal) => {
              const categoryName = goal.categoryId
                ? (categoryNameById.get(goal.categoryId) ?? "Categoria")
                : null;
              const personName = goal.personId
                ? (personNameById.get(goal.personId) ?? "Pessoa")
                : null;

              return (
                <li
                  key={goal.id}
                  className={`goal-card goal-card--${goal.status}`}
                >
                  <div className="goal-card-header">
                    <div className="goal-title-group">
                      <strong className="goal-name">{goal.name}</strong>
                      <span
                        className={`goal-status-badge goal-status-badge--${goal.status}`}
                      >
                        {MONTHLY_LIMIT_STATUS_LABELS[goal.status]}
                      </span>
                    </div>

                    <div className="entity-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => startEditing(goal)}
                        disabled={isBusy}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="danger-button"
                        onClick={() => setConfirmingDeleteId(goal.id)}
                        disabled={isBusy}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>

                  <div className="goal-filter-badges">
                    {categoryName === null && personName === null ? (
                      <span className="type-badge">Escopo: Geral</span>
                    ) : (
                      <>
                        {categoryName && (
                          <span className="type-badge">
                            Categoria: {categoryName}
                          </span>
                        )}
                        {personName && (
                          <span className="type-badge">
                            Pessoa: {personName}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  <GoalProgressBar
                    label={goal.name}
                    percent={goal.utilizationPercent}
                    tone={goal.status}
                  />

                  <dl className="goal-metrics">
                    <div>
                      <dt>Consumido</dt>
                      <dd>{formatCentsAsBrl(goal.spentCents)}</dd>
                    </div>
                    <div>
                      <dt>Limite</dt>
                      <dd>{formatCentsAsBrl(goal.targetCents)}</dd>
                    </div>
                    <div>
                      <dt>Saldo restante</dt>
                      <dd
                        className={
                          goal.remainingCents < 0
                            ? "goal-metric-value--exceeded"
                            : undefined
                        }
                      >
                        {formatCentsAsBrl(goal.remainingCents)}
                      </dd>
                    </div>
                    <div>
                      <dt>Utilizado</dt>
                      <dd>{formatPercentPtBr(goal.utilizationPercent)}</dd>
                    </div>
                  </dl>

                  {confirmingDeleteId === goal.id && (
                    <div className="confirm-delete-bar">
                      <span>
                        Excluir o <strong>Limite de Gasto Mensal</strong>{" "}
                        <strong>{goal.name}</strong>? Seus Lançamentos não serão
                        afetados.
                      </span>
                      <div className="entity-actions">
                        <button
                          type="button"
                          className="danger-button"
                          onClick={() => handleConfirmDelete(goal)}
                          disabled={isBusy}
                        >
                          {pendingAction === "deleting"
                            ? "Excluindo..."
                            : "Confirmar exclusão"}
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setConfirmingDeleteId(null)}
                          disabled={isBusy}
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
      </div>
    </section>
  );
}
