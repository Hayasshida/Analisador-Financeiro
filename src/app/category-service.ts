import type { SqlExecutor } from "../db/sql-executor";
import type { Category, User } from "./types";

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
) {
  return {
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
  };
}
