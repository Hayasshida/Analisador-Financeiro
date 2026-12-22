import { runMigrations } from "../db/migrations";
import type { SqlExecutor } from "../db/sql-executor";
import { AppError } from "./errors";
import { hashPassword, verifyPassword } from "./password";
import type {
  App,
  Category,
  LoginInput,
  RegisterUserInput,
  User,
} from "./types";

const DEFAULT_CATEGORIES: readonly string[] = [
  "Alimentação",
  "Moradia",
  "Transporte",
  "Saúde",
  "Lazer",
  "Educação",
  "Assinaturas",
  "Salário",
  "Outros",
];

const MIN_PASSWORD_LENGTH = 6;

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

interface CategoryRow {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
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

function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    createdAt: row.created_at,
  };
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export async function createApp(db: SqlExecutor): Promise<App> {
  await runMigrations(db);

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

  return {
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
          throw new AppError(
            "USERNAME_ALREADY_EXISTS",
            "Já existe um usuário cadastrado com este login.",
          );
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

            for (const categoryName of DEFAULT_CATEGORIES) {
              await tx.execute(
                "INSERT INTO categories (id, user_id, name, created_at) VALUES ($1, $2, $3, $4)",
                [crypto.randomUUID(), userId, categoryName, now],
              );
            }
          });
        } catch (error) {
          if (
            error instanceof Error &&
            /UNIQUE constraint failed: users\.username/i.test(error.message)
          ) {
            throw new AppError(
              "USERNAME_ALREADY_EXISTS",
              "Já existe um usuário cadastrado com este login.",
            );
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
        if (!row) {
          throw new AppError(
            "INVALID_CREDENTIALS",
            "Login ou senha inválidos.",
          );
        }

        const passwordMatches = await verifyPassword(
          password,
          row.password_hash,
          row.password_salt,
        );
        if (!passwordMatches) {
          throw new AppError(
            "INVALID_CREDENTIALS",
            "Login ou senha inválidos.",
          );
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

    categories: {
      async list(): Promise<Category[]> {
        const user = requireCurrentUser();
        const rows = await db.select<CategoryRow>(
          `SELECT id, user_id, name, created_at
           FROM categories
           WHERE user_id = $1`,
          [user.id],
        );
        return rows
          .map(mapCategoryRow)
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      },
    },
  };
}
