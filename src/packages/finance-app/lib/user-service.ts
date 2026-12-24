import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";
import { assertValidFinancialMonthStartDay } from "./financial-month";
import {
  hashPassword,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from "./password";
import type {
  App,
  ChangePasswordInput,
  UpdateUserProfileInput,
  User,
} from "./types";
import { mapUserRow, type UserProfileRow } from "./user-row";

interface UserPasswordRow {
  password_hash: string;
  password_salt: string;
}

export function assertValidExpectedMonthlyIncomeCents(value: number | null): void {
  if (value === null) {
    return;
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe uma renda mensal esperada válida (maior ou igual a R$ 0,00).",
    );
  }
}

export function createUserService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
  syncCurrentUser: (user: User) => void,
): App["user"] {
  async function refreshCurrentUser(userId: string): Promise<User> {
    const rows = await db.select<UserProfileRow>(
      `SELECT id, username, name, expected_monthly_income_cents,
              financial_month_start_day, created_at, updated_at
       FROM users
       WHERE id = $1`,
      [userId],
    );
    const row = rows[0];
    if (!row) {
      throw new AppError(
        "UNAUTHENTICATED",
        "Sessão inválida. Faça login novamente.",
      );
    }
    const user = mapUserRow(row);
    syncCurrentUser(user);
    return { ...user };
  }

  return {
    async get(): Promise<User> {
      const current = requireCurrentUser();
      return refreshCurrentUser(current.id);
    },

    async updateProfile(input: UpdateUserProfileInput): Promise<User> {
      const current = requireCurrentUser();
      const name = input.name.trim();

      if (!name) {
        throw new AppError("VALIDATION_ERROR", "Informe o nome do Usuário.");
      }

      assertValidExpectedMonthlyIncomeCents(input.expectedMonthlyIncomeCents);
      assertValidFinancialMonthStartDay(input.financialMonthStartDay);

      const now = new Date().toISOString();
      await db.execute(
        `UPDATE users
         SET name = $1,
             expected_monthly_income_cents = $2,
             financial_month_start_day = $3,
             updated_at = $4
         WHERE id = $5`,
        [
          name,
          input.expectedMonthlyIncomeCents,
          input.financialMonthStartDay,
          now,
          current.id,
        ],
      );

      return refreshCurrentUser(current.id);
    },

    async changePassword(input: ChangePasswordInput): Promise<void> {
      const current = requireCurrentUser();

      if (!input.currentPassword) {
        throw new AppError("VALIDATION_ERROR", "Informe a senha atual.");
      }

      if (input.newPassword.length < MIN_PASSWORD_LENGTH) {
        throw new AppError(
          "VALIDATION_ERROR",
          `A nova senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
        );
      }

      const rows = await db.select<UserPasswordRow>(
        `SELECT password_hash, password_salt
         FROM users
         WHERE id = $1`,
        [current.id],
      );
      const row = rows[0];
      if (!row) {
        throw new AppError(
          "UNAUTHENTICATED",
          "Sessão inválida. Faça login novamente.",
        );
      }

      const matches = await verifyPassword(
        input.currentPassword,
        row.password_hash,
        row.password_salt,
      );
      if (!matches) {
        throw new AppError("INVALID_CREDENTIALS", "Senha atual incorreta.");
      }

      const { hash, salt } = await hashPassword(input.newPassword);
      const now = new Date().toISOString();

      await db.execute(
        `UPDATE users
         SET password_hash = $1,
             password_salt = $2,
             updated_at = $3
         WHERE id = $4`,
        [hash, salt, now, current.id],
      );

      await refreshCurrentUser(current.id);
    },
  };
}
