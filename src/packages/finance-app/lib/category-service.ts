import type { SqlExecutor } from "../../database";
import { createNamedEntityService } from "./named-entity-service";
import type { App, User } from "./types";

export const DEFAULT_CATEGORIES: readonly string[] = [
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
  return createNamedEntityService(db, requireCurrentUser, {
    table: "categories",
    uniqueConstraintTarget: "categories.name",
    foreignKeyColumn: "category_id",
    messages: {
      requiredName: "Informe o nome da Categoria.",
      alreadyExists: "Já existe uma Categoria cadastrada com este nome.",
      notFound: "Categoria não encontrada.",
    },
  });
}
