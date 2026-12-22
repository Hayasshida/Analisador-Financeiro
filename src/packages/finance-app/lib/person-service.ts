import type { SqlExecutor } from "../../database";
import { createNamedEntityService } from "./named-entity-service";
import type { App, User } from "./types";

export function createPersonService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["people"] {
  return createNamedEntityService(db, requireCurrentUser, {
    table: "people",
    uniqueConstraintTarget: "people.name",
    entryForeignKeyColumn: "person_id",
    messages: {
      requiredName: "Informe o nome da Pessoa.",
      alreadyExists: "Já existe uma Pessoa cadastrada com este nome.",
      notFound: "Pessoa não encontrada.",
    },
  });
}
