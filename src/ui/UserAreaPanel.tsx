import { useState, type FormEvent } from "react";
import {
  getFinancialMonthWindow,
  type App,
  type User,
} from "../packages/finance-app";
import { formatCentsForInput, parseBrlInputToCents } from "./brl";
import { getErrorMessage } from "./error-message";

interface UserAreaPanelProps {
  readonly app: App;
  readonly user: User;
  readonly onUserUpdated: (user: User) => void;
}

function getCurrentReferenceMonth(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatIsoDatePtBr(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

function parseIntegerInput(raw: string): number {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  return Number.parseInt(trimmed, 10);
}

export function UserAreaPanel({
  app,
  user,
  onUserUpdated,
}: UserAreaPanelProps) {
  const [name, setName] = useState(user.name);
  const [incomeInput, setIncomeInput] = useState(() =>
    formatCentsForInput(user.expectedMonthlyIncomeCents),
  );
  const [startDayInput, setStartDayInput] = useState(
    String(user.financialMonthStartDay),
  );
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const parsedPreviewDay = parseIntegerInput(startDayInput);
  const previewWindow =
    Number.isInteger(parsedPreviewDay) &&
    parsedPreviewDay >= 1 &&
    parsedPreviewDay <= 28
      ? getFinancialMonthWindow(getCurrentReferenceMonth(), parsedPreviewDay)
      : null;

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const parsedIncome = parseBrlInputToCents(incomeInput);
    if (!parsedIncome.ok) {
      setProfileError(parsedIncome.error);
      return;
    }

    const startDay = parseIntegerInput(startDayInput);

    setProfileSaving(true);
    try {
      const updated = await app.user.updateProfile({
        name,
        expectedMonthlyIncomeCents: parsedIncome.value,
        financialMonthStartDay: startDay,
      });
      setName(updated.name);
      setIncomeInput(formatCentsForInput(updated.expectedMonthlyIncomeCents));
      setStartDayInput(String(updated.financialMonthStartDay));
      onUserUpdated(updated);
      setProfileSuccess("Dados do usuário atualizados com sucesso.");
    } catch (error) {
      setProfileError(getErrorMessage(error));
    } finally {
      setProfileSaving(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword !== confirmPassword) {
      setPasswordError("A nova senha e a confirmação não coincidem.");
      return;
    }

    setPasswordSaving(true);
    try {
      await app.user.changePassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess("Senha alterada com sucesso.");
    } catch (error) {
      setPasswordError(getErrorMessage(error));
    } finally {
      setPasswordSaving(false);
    }
  }

  return (
    <>
      <section className="panel" aria-labelledby="user-profile-heading">
        <div className="panel-header">
          <h1 id="user-profile-heading">Área do Usuário</h1>
        </div>
        <p className="panel-description">
          Gerencie seus dados cadastrais, renda mensal esperada e o dia de início
          do seu <strong>Mês Financeiro</strong> para o Usuário{" "}
          <strong>@{user.username}</strong>.
        </p>

        <form
          className="settings-form"
          onSubmit={handleProfileSubmit}
          noValidate
        >
          <div className="field">
            <label htmlFor="profile-name">Nome</label>
            <input
              id="profile-name"
              name="name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={profileSaving}
              required
            />
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="profile-income">Renda mensal esperada (R$)</label>
              <input
                id="profile-income"
                name="expectedMonthlyIncome"
                type="text"
                inputMode="decimal"
                placeholder="Ex.: 5.000,00 (opcional)"
                value={incomeInput}
                onChange={(event) => setIncomeInput(event.target.value)}
                disabled={profileSaving}
              />
              <span className="field-hint">
                Deixe em branco para remover a renda mensal esperada.
              </span>
            </div>

            <div className="field">
              <label htmlFor="profile-start-day">
                Dia de início do Mês Financeiro
              </label>
              <input
                id="profile-start-day"
                name="financialMonthStartDay"
                type="number"
                min={1}
                max={28}
                step={1}
                value={startDayInput}
                onChange={(event) => setStartDayInput(event.target.value)}
                disabled={profileSaving}
                required
              />
              <span className="field-hint">
                Escolha um dia entre 1 e 28 (padrão: dia 1).
              </span>
            </div>
          </div>

          {previewWindow && (
            <p className="window-preview">
              Exemplo de <strong>Mês Financeiro</strong> (
              {previewWindow.referenceMonth}):{" "}
              <strong>{formatIsoDatePtBr(previewWindow.startDate)}</strong> até{" "}
              <strong>{formatIsoDatePtBr(previewWindow.endDate)}</strong>.
            </p>
          )}

          {profileError && (
            <p className="error-banner" role="alert">
              {profileError}
            </p>
          )}

          {profileSuccess && (
            <p className="success-banner" role="status">
              {profileSuccess}
            </p>
          )}

          <div className="form-actions">
            <button
              type="submit"
              className="primary-button"
              disabled={profileSaving}
            >
              {profileSaving ? "Salvando..." : "Salvar alterações"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" aria-labelledby="change-password-heading">
        <div className="panel-header">
          <h2 id="change-password-heading">Alterar senha</h2>
        </div>
        <p className="panel-description">
          Informe sua senha atual para definir uma nova senha de acesso local.
        </p>

        <form
          className="settings-form"
          onSubmit={handlePasswordSubmit}
          noValidate
        >
          <div className="field">
            <label htmlFor="password-current">Senha atual</label>
            <input
              id="password-current"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={passwordSaving}
              required
            />
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="password-new">Nova senha</label>
              <input
                id="password-new"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                placeholder="Mínimo de 6 caracteres"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={passwordSaving}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="password-confirm">Confirmar nova senha</label>
              <input
                id="password-confirm"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                placeholder="Repita a nova senha"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={passwordSaving}
                required
              />
            </div>
          </div>

          {passwordError && (
            <p className="error-banner" role="alert">
              {passwordError}
            </p>
          )}

          {passwordSuccess && (
            <p className="success-banner" role="status">
              {passwordSuccess}
            </p>
          )}

          <div className="form-actions">
            <button
              type="submit"
              className="primary-button"
              disabled={passwordSaving}
            >
              {passwordSaving ? "Alterando..." : "Alterar senha"}
            </button>
          </div>
        </form>
      </section>
    </>
  );
}
