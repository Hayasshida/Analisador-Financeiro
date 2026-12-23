import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { App, SavingsGoalProgress } from "../packages/finance-app";
import {
  formatCentsAsBrl,
  formatCentsForInput,
  parsePositiveBrlCents,
} from "./brl";
import { formatDeadlineDistancePtBr, formatIsoDatePtBr } from "./dates";
import { getErrorMessage } from "./error-message";
import { GoalContributionsPanel } from "./GoalContributionsPanel";
import { GoalProgressBar } from "./GoalProgressBar";
import { formatPercentPtBr } from "./percent";

type PendingAction = "idle" | "saving-form" | "deleting";

interface SavingsGoalFormValues {
  readonly name: string;
  readonly targetInput: string;
  readonly deadlineOn: string;
}

const INITIAL_GOAL_FORM_VALUES: SavingsGoalFormValues = {
  name: "",
  targetInput: "",
  deadlineOn: "",
};

interface SavingsGoalsSectionProps {
  readonly app: App;
}

export function SavingsGoalsSection({ app }: SavingsGoalsSectionProps) {
  const [goals, setGoals] = useState<SavingsGoalProgress[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalForm, setGoalForm] = useState<SavingsGoalFormValues>(
    INITIAL_GOAL_FORM_VALUES,
  );
  const [confirmingDeleteGoalId, setConfirmingDeleteGoalId] = useState<
    string | null
  >(null);
  const [expandedGoalId, setExpandedGoalId] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingAction>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isBusy = pendingAction !== "idle";

  const resetGoalForm = useCallback(() => {
    setEditingGoalId(null);
    setGoalForm(INITIAL_GOAL_FORM_VALUES);
  }, []);

  const triggerReload = useCallback(() => {
    setReloadTick((current) => current + 1);
  }, []);

  // Load Objetivos de Economia (single cancellation-safe source of truth)
  useEffect(() => {
    let active = true;
    setLoadError(null);
    void reloadTick;

    app.goals
      .listSavingsGoals()
      .then((loaded) => {
        if (active) {
          setGoals(loaded);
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
  }, [app, reloadTick]);

  function startEditingGoal(goal: SavingsGoalProgress) {
    setEditingGoalId(goal.id);
    setGoalForm({
      name: goal.name,
      targetInput: formatCentsForInput(goal.targetCents),
      deadlineOn: goal.deadlineOn ?? "",
    });
    setConfirmingDeleteGoalId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleCancelEdit() {
    resetGoalForm();
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleToggleContributions(goalId: string) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setExpandedGoalId((current) => (current === goalId ? null : goalId));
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
      triggerReload();
      setSuccessMessage(message);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setPendingAction("idle");
    }
  }

  async function handleGoalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const targetCents = parsePositiveBrlCents(goalForm.targetInput);
    if (targetCents === null) {
      setErrorMessage(
        "Informe um valor-alvo válido maior que R$ 0,00 (ex.: 5.000,00).",
      );
      return;
    }

    const payload = {
      name: goalForm.name,
      targetCents,
      deadlineOn: goalForm.deadlineOn.trim() || null,
    };

    const isEditing = editingGoalId !== null;
    await runMutation(
      "saving-form",
      async () => {
        if (isEditing) {
          await app.goals.updateSavingsGoal(editingGoalId, payload);
        } else {
          await app.goals.createSavingsGoal(payload);
        }
        resetGoalForm();
      },
      isEditing
        ? "Objetivo de Economia atualizado com sucesso."
        : "Objetivo de Economia criado com sucesso.",
    );
  }

  async function handleConfirmDeleteGoal(goal: SavingsGoalProgress) {
    await runMutation(
      "deleting",
      async () => {
        try {
          await app.goals.delete(goal.id);
          if (editingGoalId === goal.id) {
            resetGoalForm();
          }
          if (expandedGoalId === goal.id) {
            setExpandedGoalId(null);
          }
        } finally {
          setConfirmingDeleteGoalId(null);
        }
      },
      "Meta excluída com sucesso.",
    );
  }

  return (
    <section className="panel" aria-labelledby="savings-goals-heading">
      <div className="panel-header">
        <h2 id="savings-goals-heading">Objetivos de Economia</h2>
        <span className="count-pill">{goals.length}</span>
      </div>
      <p className="panel-description">
        Acompanhe metas de médio e longo prazo com <strong>Aportes</strong>{" "}
        manuais independentes do saldo das suas <strong>Contas Bancárias</strong>
        .
      </p>

      <form className="settings-form" onSubmit={handleGoalSubmit} noValidate>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="savings-goal-name">Nome do objetivo</label>
            <input
              id="savings-goal-name"
              type="text"
              placeholder="Ex.: Reserva de Emergência, Viagem"
              value={goalForm.name}
              onChange={(event) =>
                setGoalForm((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
              disabled={isBusy}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="savings-goal-target">Valor-alvo (R$)</label>
            <input
              id="savings-goal-target"
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 10.000,00"
              value={goalForm.targetInput}
              onChange={(event) =>
                setGoalForm((current) => ({
                  ...current,
                  targetInput: event.target.value,
                }))
              }
              disabled={isBusy}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="savings-goal-deadline">Prazo (opcional)</label>
            <input
              id="savings-goal-deadline"
              type="date"
              value={goalForm.deadlineOn}
              onChange={(event) =>
                setGoalForm((current) => ({
                  ...current,
                  deadlineOn: event.target.value,
                }))
              }
              disabled={isBusy}
            />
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
                : "Criar Objetivo"}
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
          <p className="muted-text">Carregando Objetivos de Economia...</p>
        ) : loadError ? (
          <p className="error-banner" role="alert">
            {loadError}
          </p>
        ) : goals.length === 0 ? (
          <p className="muted-text">Nenhum Objetivo de Economia cadastrado.</p>
        ) : (
          <ul
            className="goal-list"
            aria-label="Lista de Objetivos de Economia"
          >
            {goals.map((goal) => {
              const isExpanded = expandedGoalId === goal.id;
              const isCompleted = goal.accumulatedCents >= goal.targetCents;

              return (
                <li
                  key={goal.id}
                  className={
                    isCompleted ? "goal-card goal-card--completed" : "goal-card"
                  }
                >
                  <div className="goal-card-header">
                    <div className="goal-title-group">
                      <strong className="goal-name">{goal.name}</strong>
                      {isCompleted && (
                        <span className="goal-status-badge goal-status-badge--ok">
                          Concluído
                        </span>
                      )}
                      {goal.deadlineOn && (
                        <span className="type-badge">
                          Prazo: {formatIsoDatePtBr(goal.deadlineOn)} (
                          {formatDeadlineDistancePtBr(goal.deadlineOn)})
                        </span>
                      )}
                    </div>

                    <div className="entity-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        aria-expanded={isExpanded}
                        onClick={() => handleToggleContributions(goal.id)}
                        disabled={isBusy}
                      >
                        Aportes ({goal.contributionsCount})
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => startEditingGoal(goal)}
                        disabled={isBusy}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="danger-button"
                        onClick={() => setConfirmingDeleteGoalId(goal.id)}
                        disabled={isBusy}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>

                  <GoalProgressBar
                    label={goal.name}
                    percent={goal.progressPercent}
                  />

                  <dl className="goal-metrics">
                    <div>
                      <dt>Acumulado</dt>
                      <dd>{formatCentsAsBrl(goal.accumulatedCents)}</dd>
                    </div>
                    <div>
                      <dt>Valor-alvo</dt>
                      <dd>{formatCentsAsBrl(goal.targetCents)}</dd>
                    </div>
                    <div>
                      <dt>Restante</dt>
                      <dd>{formatCentsAsBrl(goal.remainingCents)}</dd>
                    </div>
                    <div>
                      <dt>Concluído</dt>
                      <dd>{formatPercentPtBr(goal.progressPercent)}</dd>
                    </div>
                  </dl>

                  {confirmingDeleteGoalId === goal.id && (
                    <div className="confirm-delete-bar">
                      <span>
                        Excluir o <strong>Objetivo de Economia</strong>{" "}
                        <strong>{goal.name}</strong>?{" "}
                        {goal.contributionsCount > 0
                          ? `Os ${goal.contributionsCount} Aportes registrados neste objetivo também serão removidos.`
                          : "Nenhum Aporte registrado."}
                      </span>
                      <div className="entity-actions">
                        <button
                          type="button"
                          className="danger-button"
                          onClick={() => handleConfirmDeleteGoal(goal)}
                          disabled={isBusy}
                        >
                          {pendingAction === "deleting"
                            ? "Excluindo..."
                            : "Confirmar exclusão"}
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setConfirmingDeleteGoalId(null)}
                          disabled={isBusy}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  {isExpanded && (
                    <GoalContributionsPanel
                      app={app}
                      goalId={goal.id}
                      goalName={goal.name}
                      parentBusy={isBusy}
                      onChanged={triggerReload}
                    />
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
