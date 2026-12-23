import type { DashboardGoalsSummary } from "../packages/finance-app";
import { formatCentsAsBrl } from "./brl";
import { formatIsoDatePtBr } from "./dates";
import { MONTHLY_LIMIT_STATUS_LABELS } from "./goal-labels";
import { GoalProgressBar } from "./GoalProgressBar";
import { formatPercentPtBr } from "./percent";

interface DashboardGoalsSummarySectionProps {
  readonly goals: DashboardGoalsSummary;
  readonly referenceMonth: string;
  readonly onOpenGoals: (referenceMonth: string) => void;
}

export function DashboardGoalsSummarySection({
  goals,
  referenceMonth,
  onOpenGoals,
}: DashboardGoalsSummarySectionProps) {
  const totalGoalsCount =
    goals.monthlyLimits.length + goals.savingsGoals.length;

  return (
    <section className="panel" aria-labelledby="dashboard-goals-heading">
      <div className="panel-header panel-header--spread">
        <div className="panel-header-title">
          <h2 id="dashboard-goals-heading">Metas ativas</h2>
          <span className="count-pill">{totalGoalsCount}</span>
        </div>

        <button
          type="button"
          className="secondary-button"
          onClick={() => onOpenGoals(referenceMonth)}
        >
          Gerenciar Metas
        </button>
      </div>

      <div className="dashboard-goals-grid">
        <div className="dashboard-goals-column">
          <h3>Limites de Gasto Mensal</h3>
          {goals.monthlyLimits.length === 0 ? (
            <p className="muted-text">
              Nenhum Limite de Gasto Mensal cadastrado.
            </p>
          ) : (
            <ul
              className="dashboard-goal-list"
              aria-label="Resumo de Limites de Gasto Mensal"
            >
              {goals.monthlyLimits.map((goal) => (
                <li
                  key={goal.id}
                  className={`dashboard-goal-item dashboard-goal-item--${goal.status}`}
                >
                  <div className="dashboard-goal-item-header">
                    <strong>{goal.name}</strong>
                    <span
                      className={`goal-status-badge goal-status-badge--${goal.status}`}
                    >
                      {MONTHLY_LIMIT_STATUS_LABELS[goal.status]}
                    </span>
                  </div>
                  <GoalProgressBar
                    label={goal.name}
                    percent={goal.utilizationPercent}
                    tone={goal.status}
                  />
                  <div className="dashboard-goal-item-meta">
                    <span>
                      {formatCentsAsBrl(goal.spentCents)} de{" "}
                      {formatCentsAsBrl(goal.targetCents)}
                    </span>
                    <strong>
                      {formatPercentPtBr(goal.utilizationPercent)}
                    </strong>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="dashboard-goals-column">
          <h3>Objetivos de Economia</h3>
          {goals.savingsGoals.length === 0 ? (
            <p className="muted-text">
              Nenhum Objetivo de Economia cadastrado.
            </p>
          ) : (
            <ul
              className="dashboard-goal-list"
              aria-label="Resumo de Objetivos de Economia"
            >
              {goals.savingsGoals.map((goal) => {
                const isCompleted = goal.accumulatedCents >= goal.targetCents;
                return (
                  <li
                    key={goal.id}
                    className={
                      isCompleted
                        ? "dashboard-goal-item dashboard-goal-item--completed"
                        : "dashboard-goal-item"
                    }
                  >
                    <div className="dashboard-goal-item-header">
                      <strong>{goal.name}</strong>
                      {isCompleted ? (
                        <span className="goal-status-badge goal-status-badge--ok">
                          Concluído
                        </span>
                      ) : goal.deadlineOn ? (
                        <span className="type-badge">
                          Prazo: {formatIsoDatePtBr(goal.deadlineOn)}
                        </span>
                      ) : null}
                    </div>
                    <GoalProgressBar
                      label={goal.name}
                      percent={goal.progressPercent}
                    />
                    <div className="dashboard-goal-item-meta">
                      <span>
                        {formatCentsAsBrl(goal.accumulatedCents)} de{" "}
                        {formatCentsAsBrl(goal.targetCents)}
                      </span>
                      <strong>
                        {formatPercentPtBr(goal.progressPercent)}
                      </strong>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
