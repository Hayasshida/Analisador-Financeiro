import { isUniqueConstraintError, type SqlExecutor } from "../../database";
import { AppError } from "./errors";
import type {
  App,
  Category,
  CreateCategoryInput,
  DeletionImpact,
  UpdateCategoryInput,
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

interface CategoryRow {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
}

function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    createdAt: row.created_at,
  };
}

function compareCategories(a: Category, b: Category): number {
  const byName = a.name.localeCompare(b.name, "pt-BR");
  if (byName !== 0) {
    return byName;
  }
  const byCreatedAt = a.createdAt.localeCompare(b.createdAt);
  if (byCreatedAt !== 0) {
    return byCreatedAt;
  }
  return a.id.localeCompare(b.id);
}

function normalizeCategoryName(rawName: string): string {
  const name = rawName.trim();
  if (!name) {
    throw new AppError("VALIDATION_ERROR", "Informe o nome da Categoria.");
  }
  return name;
}

function categoryAlreadyExistsError(): AppError {
  return new AppError(
    "ALREADY_EXISTS",
    "Já existe uma Categoria cadastrada com este nome.",
  );
}

function categoryNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Categoria não encontrada.");
}

export async function seedDefaultCategories(
  tx: SqlExecutor,
  userId: string,
  createdAt: string,
): Promise<void> {
  for (const categoryName of DEFAULT_CATEGORIES) {
    await tx.execute(
      "INSERT INTO categories (id, user_id, name, created_at) VALUES ($1, $2, $3, $4)",
      [crypto.randomUUID(), userId, categoryName, createdAt],
    );
  }
}

export function createCategoryService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["categories"] {
  async function findByIdForUser(
    userId: string,
    id: string,
  ): Promise<Category | null> {
    const rows = await db.select<CategoryRow>(
      `SELECT id, user_id, name, created_at
       FROM categories
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = rows[0];
    return row ? mapCategoryRow(row) : null;
  }

  return {
    async list(): Promise<Category[]> {
      const user = requireCurrentUser();
      const rows = await db.select<CategoryRow>(
        `SELECT id, user_id, name, created_at
         FROM categories
         WHERE user_id = $1`,
        [user.id],
      );
      return rows.map(mapCategoryRow).sort(compareCategories);
    },

    async create(input: CreateCategoryInput): Promise<Category> {
      const user = requireCurrentUser();
      const name = normalizeCategoryName(input.name);
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      try {
        await db.execute(
          `INSERT INTO categories (id, user_id, name, created_at)
           VALUES ($1, $2, $3, $4)`,
          [id, user.id, name, createdAt],
        );
      } catch (error) {
        if (isUniqueConstraintError(error, "categories.name")) {
          throw categoryAlreadyExistsError();
        }
        throw error;
      }

      return {
        id,
        userId: user.id,
        name,
        createdAt,
      };
    },

    async update(id: string, input: UpdateCategoryInput): Promise<Category> {
      const user = requireCurrentUser();
      const name = normalizeCategoryName(input.name);

      let rowsAffected = 0;
      try {
        const result = await db.execute(
          `UPDATE categories
           SET name = $1
           WHERE id = $2 AND user_id = $3`,
          [name, id, user.id],
        );
        rowsAffected = result.rowsAffected;
      } catch (error) {
        if (isUniqueConstraintError(error, "categories.name")) {
          throw categoryAlreadyExistsError();
        }
        throw error;
      }

      if (rowsAffected === 0) {
        throw categoryNotFoundError();
      }

      const updated = await findByIdForUser(user.id, id);
      if (!updated) {
        throw categoryNotFoundError();
      }
      return updated;
    },

    async getDeleteImpact(id: string): Promise<DeletionImpact> {
      const user = requireCurrentUser();
      const category = await findByIdForUser(user.id, id);
      if (!category) {
        throw categoryNotFoundError();
      }

      // Entries and goals tables are added in tickets #6 and #8 respectively.
      return {
        entriesCount: 0,
        goalsCount: 0,
      };
    },

    async delete(id: string): Promise<void> {
      const user = requireCurrentUser();
      const result = await db.execute(
        `DELETE FROM categories
         WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      if (result.rowsAffected === 0) {
        throw categoryNotFoundError();
      }
    },
  };
}
