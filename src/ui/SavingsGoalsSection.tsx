import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  App,
  GoalContribution,
  SavingsGoalProgress,
} from "../packages/finance-app";
import {
  formatCentsAsBrl,
  formatCentsForInput,
  parseOptionalNonNegativeBrlCents,
} from "./brl";
import { formatIsoDatePtBr, getTodayIsoDate } from "./dates";
import { getErrorMessage } from "./error-message";
import { formatPercentPtBr } from "./MonthlyLimitsSection";

interface SavingsGoalFormValues {
  readonly name: string;
  readonly targetInput: string;
  readonly deadlineOn: string;
}

interface ContributionFormValues {
  readonly amountInput: string;
  readonly contributedOn: string;
  readonly note: string;
}

const INITIAL_GOAL_FORM_VALUES: SavingsGoalFormValues = {
  name: "",
  targetInput: "",
  deadlineOn: "",
};

function createInitialContributionForm(): ContributionFormValues {
  return {
    amountInput: "",
    contributedOn: getTodayIsoDate(),
    note: "",
  };
}

function formatDeadlineDistancePtBr(deadlineIso: string): string {
  const [year = 0, month = 1, day = 1] = deadlineIso
    .split("-")
    .map((part) => Number.parseInt(part, 10));
  const todayIso = getTodayIsoDate();
  const [tYear = 0, tMonth = 1, tDay = 1] = todayIso
    .split("-")
    .map((part) => Number.parseInt(part, 10));

  const deadlineUtc = Date.UTC(year, month - 1, day);
  const todayUtc = Date.UTC(tYear, tMonth - 1, tDay);
  const diffDays = Math.round((deadlineUtc - todayUtc) / 86_400_000);

  if (diffDays === 0) {
    return "vence hoje";
  }
  if (diffDays === 1) {
    return "falta 1 dia";
  }
  if (diffDays > 1) {
    return `faltam ${diffDays} dias`;
  }
  if (diffDays === -1) {
    return "vencido há 1 dia";
  }
  return `vencido há ${Math.abs(diffDays)} dias`;
}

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
  const [contributions, setContributions] = useState<GoalContribution[]>([]);
  const [contributionsLoading, setContributionsLoading] = useState(false);
  const [contributionForm, setContributionForm] =
    useState<ContributionFormValues>(createInitialContributionForm);
  const [confirmingDeleteContributionId, setConfirmingDeleteContributionId] =
    useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const resetGoalForm = useCallback(() => {
    setEditingGoalId(null);
    setGoalForm(INITIAL_GOAL_FORM_VALUES);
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

  // Load Aportes for the expanded Objetivo de Economia
  useEffect(() => {
    if (!expandedGoalId) {
      setContributions([]);
      setContributionsLoading(false);
      return;
    }

    let active = true;
    setContributionsLoading(true);
    void reloadTick;

    app.goals
      .listContributions(expandedGoalId)
      .then((loaded) => {
        if (active) {
          setContributions(loaded);
        }
      })
      .catch((error) => {
        if (active) {
          setErrorMessage(getErrorMessage(error));
          setContributions([]);
        }
      })
      .finally(() => {
        if (active) {
          setContributionsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [app, expandedGoalId, reloadTick]);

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
    setConfirmingDeleteContributionId(null);
    setErrorMessage(null);
    setSuccessMessage(null);
    setExpandedGoalId((current) => {
      const next = current === goalId ? null : goalId;
      if (next !== null) {
        setContributionForm(createInitialContributionForm());
      }
      return next;
    });
  }

  async function runMutation(action: () => Promise<void>, message: string) {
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

  async function handleGoalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedTarget = parseOptionalNonNegativeBrlCents(goalForm.targetInput);
    if (
      !parsedTarget.ok ||
      parsedTarget.value === null ||
      parsedTarget.value <= 0
    ) {
      setErrorMessage(
        "Informe um valor-alvo válido maior que R$ 0,00 (ex.: 5.000,00).",
      );
      return;
    }

    const payload = {
      name: goalForm.name,
      targetCents: parsedTarget.value,
      deadlineOn: goalForm.deadlineOn.trim() || null,
    };

    const isEditing = editingGoalId !== null;
    await runMutation(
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
    setConfirmingDeleteGoalId(null);
    await runMutation(async () => {
      await app.goals.delete(goal.id);
      if (editingGoalId === goal.id) {
        resetGoalForm();
      }
      if (expandedGoalId === goal.id) {
        setExpandedGoalId(null);
      }
    }, "Meta excluída com sucesso.");
  }

  async function handleAddContribution(
    event: FormEvent<HTMLFormElement>,
    goalId: string,
  ) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedAmount = parseOptionalNonNegativeBrlCents(
      contributionForm.amountInput,
    );
    if (
      !parsedAmount.ok ||
      parsedAmount.value === null ||
      parsedAmount.value <= 0
    ) {
      setErrorMessage(
        "Informe um valor de Aporte válido maior que R$ 0,00 (ex.: 250,00).",
      );
      return;
    }

    const payload = {
      amountCents: parsedAmount.value,
      contributedOn: contributionForm.contributedOn,
      note: contributionForm.note.trim() || null,
    };

    await runMutation(async () => {
      await app.goals.addContribution(goalId, payload);
      setContributionForm(createInitialContributionForm());
    }, "Aporte registrado com sucesso.");
  }

  async function handleConfirmDeleteContribution(contributionId: string) {
    setConfirmingDeleteContributionId(null);
    await runMutation(async () => {
      await app.goals.deleteContribution(contributionId);
    }, "Aporte excluído com sucesso.");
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
              disabled={busy}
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
              disabled={busy}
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
              disabled={busy}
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
          <button type="submit" className="primary-button" disabled={busy}>
            {busy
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
              disabled={busy}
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
              const barWidth = Math.min(100, Math.max(0, goal.progressPercent));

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
                        disabled={busy}
                      >
                        Aportes ({goal.contributionsCount})
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => startEditingGoal(goal)}
                        disabled={busy}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="danger-button"
                        onClick={() => setConfirmingDeleteGoalId(goal.id)}
                        disabled={busy}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>

                  <div
                    className="goal-progress-track"
                    role="progressbar"
                    aria-label={`Progresso de ${goal.name}`}
                    aria-valuenow={Math.round(goal.progressPercent)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="goal-progress-bar goal-progress-bar--ok"
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>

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
                          disabled={busy}
                        >
                          Confirmar exclusão
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setConfirmingDeleteGoalId(null)}
                          disabled={busy}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  {isExpanded && (
                    <div className="contributions-panel">
                      <p className="field-hint">
                        Aportes são registros manuais e não alteram o saldo das
                        suas Contas Bancárias.
                      </p>

                      <form
                        className="contribution-form"
                        onSubmit={(event) =>
                          handleAddContribution(event, goal.id)
                        }
                        noValidate
                      >
                        <div className="form-grid">
                          <div className="field">
                            <label htmlFor={`contrib-amount-${goal.id}`}>
                              Valor do Aporte (R$)
                            </label>
                            <input
                              id={`contrib-amount-${goal.id}`}
                              type="text"
                              inputMode="decimal"
                              placeholder="Ex.: 500,00"
                              value={contributionForm.amountInput}
                              onChange={(event) =>
                                setContributionForm((current) => ({
                                  ...current,
                                  amountInput: event.target.value,
                                }))
                              }
                              disabled={busy}
                              required
                            />
                          </div>

                          <div className="field">
                            <label htmlFor={`contrib-date-${goal.id}`}>
                              Data do Aporte
                            </label>
                            <input
                              id={`contrib-date-${goal.id}`}
                              type="date"
                              value={contributionForm.contributedOn}
                              onChange={(event) =>
                                setContributionForm((current) => ({
                                  ...current,
                                  contributedOn: event.target.value,
                                }))
                              }
                              disabled={busy}
                              required
                            />
                          </div>

                          <div className="field">
                            <label htmlFor={`contrib-note-${goal.id}`}>
                              Observação (opcional)
                            </label>
                            <input
                              id={`contrib-note-${goal.id}`}
                              type="text"
                              placeholder="Ex.: 13º salário, bônus"
                              value={contributionForm.note}
                              onChange={(event) =>
                                setContributionForm((current) => ({
                                  ...current,
                                  note: event.target.value,
                                }))
                              }
                              disabled={busy}
                            />
                          </div>
                        </div>

                        <div className="form-actions">
                          <button
                            type="submit"
                            className="primary-button"
                            disabled={busy}
                          >
                            {busy ? "Registrando..." : "Registrar Aporte"}
                          </button>
                        </div>
                      </form>

                      {contributionsLoading ? (
                        <p className="muted-text">Carregando Aportes...</p>
                      ) : contributions.length === 0 ? (
                        <p className="muted-text">
                          Nenhum Aporte registrado neste Objetivo de Economia.
                        </p>
                      ) : (
                        <ul
                          className="contribution-list"
                          aria-label={`Aportes de ${goal.name}`}
                        >
                          {contributions.map((contribution) => (
                            <li
                              key={contribution.id}
                              className="contribution-card"
                            >
                              <div className="contribution-main">
                                <strong className="contribution-amount">
                                  {formatCentsAsBrl(contribution.amountCents)}
                                </strong>
                                <span className="contribution-meta">
                                  {formatIsoDatePtBr(contribution.contributedOn)}
                                  {contribution.note
                                    ? ` · ${contribution.note}`
                                    : ""}
                                </span>
                              </div>

                              <div className="entity-actions">
                                <button
                                  type="button"
                                  className="danger-button"
                                  onClick={() =>
                                    setConfirmingDeleteContributionId(
                                      contribution.id,
                                    )
                                  }
                                  disabled={busy}
                                >
                                  Excluir
                                </button>
                              </div>

                              {confirmingDeleteContributionId ===
                                contribution.id && (
                                <div className="confirm-delete-bar">
                                  <span>
                                    Excluir este Aporte de{" "}
                                    <strong>
                                      {formatCentsAsBrl(
                                        contribution.amountCents,
                                      )}
                                    </strong>
                                    ?
                                  </span>
                                  <div className="entity-actions">
                                    <button
                                      type="button"
                                      className="danger-button"
                                      onClick={() =>
                                        handleConfirmDeleteContribution(
                                          contribution.id,
                                        )
                                      }
                                      disabled={busy}
                                    >
                                      Confirmar exclusão
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      onClick={() =>
                                        setConfirmingDeleteContributionId(null)
                                      }
                                      disabled={busy}
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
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
