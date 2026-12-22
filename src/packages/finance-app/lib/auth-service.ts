import { isUniqueConstraintError, type SqlExecutor } from "../../database";
import { seedDefaultCategories } from "./category-service";
import { AppError } from "./errors";
import {
  hashPassword,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from "./password";
import type { App, LoginInput, RegisterUserInput, User } from "./types";

interface UserRow {
  id: string;
  username: string;
  name: string;
  password_hash: string;
  password_salt: string;
  expected_monthly_income_cents: number | null;
  financial_month_start_day: number;
  created_at: string;
  updated_at: string;
}

function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    expectedMonthlyIncomeCents: row.expected_monthly_income_cents,
    financialMonthStartDay: row.financial_month_start_day,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function usernameAlreadyExistsError(): AppError {
  return new AppError(
    "USERNAME_ALREADY_EXISTS",
    "Já existe um usuário cadastrado com este login.",
  );
}

function invalidCredentialsError(): AppError {
  return new AppError("INVALID_CREDENTIALS", "Login ou senha inválidos.");
}

export interface AuthServiceWithSession {
  readonly auth: App["auth"];
  requireCurrentUser(): User;
  syncCurrentUser(user: User): void;
}

export function createAuthService(db: SqlExecutor): AuthServiceWithSession {
  let currentUser: User | null = null;

  function requireCurrentUser(): User {
    if (!currentUser) {
      throw new AppError(
        "UNAUTHENTICATED",
        "É necessário fazer login para acessar este recurso.",
      );
    }
    return currentUser;
  }

  function syncCurrentUser(user: User): void {
    if (currentUser?.id === user.id) {
      currentUser = { ...user };
    }
  }

  return {
    requireCurrentUser,
    syncCurrentUser,
    auth: {
      async register(input: RegisterUserInput): Promise<User> {
        const name = input.name.trim();
        const username = normalizeUsername(input.username);
        const password = input.password;

        if (!name) {
          throw new AppError("VALIDATION_ERROR", "Informe o nome do usuário.");
        }
        if (!username) {
          throw new AppError("VALIDATION_ERROR", "Informe um login válido.");
        }
        if (password.length < MIN_PASSWORD_LENGTH) {
          throw new AppError(
            "VALIDATION_ERROR",
            `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
          );
        }

        const existing = await db.select<{ id: string }>(
          "SELECT id FROM users WHERE username = $1",
          [username],
        );
        if (existing.length > 0) {
          throw usernameAlreadyExistsError();
        }

        const { hash, salt } = await hashPassword(password);
        const userId = crypto.randomUUID();
        const now = new Date().toISOString();

        try {
          await db.transaction(async (tx) => {
            await tx.execute(
              `INSERT INTO users (
                id, username, name, password_hash, password_salt,
                expected_monthly_income_cents, financial_month_start_day,
                created_at, updated_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
              [userId, username, name, hash, salt, null, 1, now, now],
            );

            await seedDefaultCategories(tx, userId, now);
          });
        } catch (error) {
          if (isUniqueConstraintError(error, "users.username")) {
            throw usernameAlreadyExistsError();
          }
          throw error;
        }

        return {
          id: userId,
          username,
          name,
          expectedMonthlyIncomeCents: null,
          financialMonthStartDay: 1,
          createdAt: now,
          updatedAt: now,
        };
      },

      async login(input: LoginInput): Promise<User> {
        const username = normalizeUsername(input.username);
        const password = input.password;

        if (!username || !password) {
          throw new AppError(
            "INVALID_CREDENTIALS",
            "Informe login e senha válidos.",
          );
        }

        const rows = await db.select<UserRow>(
          `SELECT id, username, name, password_hash, password_salt,
                  expected_monthly_income_cents, financial_month_start_day,
                  created_at, updated_at
           FROM users
           WHERE username = $1`,
          [username],
        );
        const row = rows[0];
        const passwordMatches =
          row !== undefined &&
          (await verifyPassword(password, row.password_hash, row.password_salt));

        if (!row || !passwordMatches) {
          throw invalidCredentialsError();
        }

        currentUser = mapUserRow(row);
        return { ...currentUser };
      },

      logout(): void {
        currentUser = null;
      },

      getCurrentUser(): User | null {
        return currentUser ? { ...currentUser } : null;
      },
    },
  };
}
