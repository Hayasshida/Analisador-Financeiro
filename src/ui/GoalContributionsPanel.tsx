import { useEffect, useState, type FormEvent } from "react";
import type { App, GoalContribution } from "../packages/finance-app";
import { formatCentsAsBrl, parsePositiveBrlCents } from "./brl";
import { formatIsoDatePtBr, getTodayIsoDate } from "./dates";
import { getErrorMessage } from "./error-message";

interface ContributionFormValues {
  readonly amountInput: string;
  readonly contributedOn: string;
  readonly note: string;
}

type PendingAction = "idle" | "saving-form" | "deleting";

function createInitialContributionForm(): ContributionFormValues {
  return {
    amountInput: "",
    contributedOn: getTodayIsoDate(),
    note: "",
  };
}

interface GoalContributionsPanelProps {
  readonly app: App;
  readonly goalId: string;
  readonly goalName: string;
  readonly parentBusy: boolean;
  readonly onChanged: () => void;
}

export function GoalContributionsPanel({
  app,
  goalId,
  goalName,
  parentBusy,
  onChanged,
}: GoalContributionsPanelProps) {
  const [contributions, setContributions] = useState<GoalContribution[]>([]);
  const [loadedGoalId, setLoadedGoalId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [form, setForm] = useState<ContributionFormValues>(
    createInitialContributionForm,
  );
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [pendingAction, setPendingAction] = useState<PendingAction>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isBusy = pendingAction !== "idle";
  const isDisabled = isBusy || parentBusy;
  const hasLoadedCurrentGoal = loadedGoalId === goalId;

  useEffect(() => {
    let active = true;
    setLoadError(null);
    void reloadTick;

    app.goals
      .listContributions(goalId)
      .then((loaded) => {
        if (active) {
          setContributions(loaded);
          setLoadedGoalId(goalId);
        }
      })
      .catch((error) => {
        if (active) {
          setLoadError(getErrorMessage(error));
          setLoadedGoalId(goalId);
        }
      });

    return () => {
      active = false;
    };
  }, [app, goalId, reloadTick]);

  async function runContributionMutation(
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
      onChanged();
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

    const amountCents = parsePositiveBrlCents(form.amountInput);
    if (amountCents === null) {
      setErrorMessage(
        "Informe um valor de Aporte válido maior que R$ 0,00 (ex.: 250,00).",
      );
      return;
    }

    const payload = {
      amountCents,
      contributedOn: form.contributedOn,
      note: form.note.trim() || null,
    };

    await runContributionMutation(
      "saving-form",
      async () => {
        await app.goals.addContribution(goalId, payload);
        setForm(createInitialContributionForm());
      },
      "Aporte registrado com sucesso.",
    );
  }

  async function handleConfirmDelete(contributionId: string) {
    await runContributionMutation(
      "deleting",
      async () => {
        try {
          await app.goals.deleteContribution(contributionId);
        } finally {
          setConfirmingDeleteId(null);
        }
      },
      "Aporte excluído com sucesso.",
    );
  }

  return (
    <div className="contributions-panel">
      <p className="field-hint">
        Aportes são registros manuais e não alteram o saldo das suas Contas
        Bancárias.
      </p>

      <form className="contribution-form" onSubmit={handleSubmit} noValidate>
        <div className="form-grid">
          <div className="field">
            <label htmlFor={`contrib-amount-${goalId}`}>
              Valor do Aporte (R$)
            </label>
            <input
              id={`contrib-amount-${goalId}`}
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 500,00"
              value={form.amountInput}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  amountInput: event.target.value,
                }))
              }
              disabled={isDisabled}
              required
            />
          </div>

          <div className="field">
            <label htmlFor={`contrib-date-${goalId}`}>Data do Aporte</label>
            <input
              id={`contrib-date-${goalId}`}
              type="date"
              value={form.contributedOn}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  contributedOn: event.target.value,
                }))
              }
              disabled={isDisabled}
              required
            />
          </div>

          <div className="field">
            <label htmlFor={`contrib-note-${goalId}`}>
              Observação (opcional)
            </label>
            <input
              id={`contrib-note-${goalId}`}
              type="text"
              placeholder="Ex.: 13º salário, bônus"
              value={form.note}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  note: event.target.value,
                }))
              }
              disabled={isDisabled}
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
          <button
            type="submit"
            className="primary-button"
            disabled={isDisabled}
          >
            {pendingAction === "saving-form"
              ? "Registrando..."
              : "Registrar Aporte"}
          </button>
        </div>
      </form>

      {!hasLoadedCurrentGoal ? (
        <p className="muted-text">Carregando Aportes...</p>
      ) : loadError ? (
        <p className="error-banner" role="alert">
          {loadError}
        </p>
      ) : contributions.length === 0 ? (
        <p className="muted-text">
          Nenhum Aporte registrado neste Objetivo de Economia.
        </p>
      ) : (
        <ul className="contribution-list" aria-label={`Aportes de ${goalName}`}>
          {contributions.map((contribution) => (
            <li key={contribution.id} className="contribution-card">
              <div className="contribution-main">
                <strong className="contribution-amount">
                  {formatCentsAsBrl(contribution.amountCents)}
                </strong>
                <span className="contribution-meta">
                  {formatIsoDatePtBr(contribution.contributedOn)}
                  {contribution.note ? ` · ${contribution.note}` : ""}
                </span>
              </div>

              <div className="entity-actions">
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => setConfirmingDeleteId(contribution.id)}
                  disabled={isDisabled}
                >
                  Excluir
                </button>
              </div>

              {confirmingDeleteId === contribution.id && (
                <div className="confirm-delete-bar">
                  <span>
                    Excluir este Aporte de{" "}
                    <strong>{formatCentsAsBrl(contribution.amountCents)}</strong>
                    ?
                  </span>
                  <div className="entity-actions">
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() => handleConfirmDelete(contribution.id)}
                      disabled={isDisabled}
                    >
                      {pendingAction === "deleting"
                        ? "Excluindo..."
                        : "Confirmar exclusão"}
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setConfirmingDeleteId(null)}
                      disabled={isDisabled}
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
  );
}
