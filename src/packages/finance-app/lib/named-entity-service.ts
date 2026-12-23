import { isUniqueConstraintError, type SqlExecutor } from "../../database";
import { AppError } from "./errors";
import type { DeletionImpact, User } from "./types";

export interface NamedEntityRecord {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly createdAt: string;
}

interface NamedEntityRow {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
}

export interface NamedEntityServiceConfig {
  readonly table: "people" | "categories";
  readonly uniqueConstraintTarget: "people.name" | "categories.name";
  readonly entryForeignKeyColumn: "person_id" | "category_id";
  readonly messages: {
    readonly requiredName: string;
    readonly alreadyExists: string;
    readonly notFound: string;
  };
}

export interface NamedEntityService<T extends NamedEntityRecord> {
  list(): Promise<T[]>;
  create(input: { readonly name: string }): Promise<T>;
  update(id: string, input: { readonly name: string }): Promise<T>;
  getDeleteImpact(id: string): Promise<DeletionImpact>;
  delete(id: string): Promise<void>;
}

export function compareByNamePtBr(
  a: { readonly name: string; readonly createdAt: string; readonly id: string },
  b: { readonly name: string; readonly createdAt: string; readonly id: string },
): number {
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

export function normalizePtBrText(value: string): string {
  return value.normalize("NFC").toLocaleLowerCase("pt-BR");
}

function mapNamedEntityRow(row: NamedEntityRow): NamedEntityRecord {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    createdAt: row.created_at,
  };
}

export function createNamedEntityService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
  config: NamedEntityServiceConfig,
): NamedEntityService<NamedEntityRecord> {
  const { table, uniqueConstraintTarget, entryForeignKeyColumn, messages } =
    config;

  function normalizeName(rawName: string): string {
    const name = rawName.trim();
    if (!name) {
      throw new AppError("VALIDATION_ERROR", messages.requiredName);
    }
    return name;
  }

  function alreadyExistsError(): AppError {
    return new AppError("ALREADY_EXISTS", messages.alreadyExists);
  }

  function notFoundError(): AppError {
    return new AppError("NOT_FOUND", messages.notFound);
  }

  async function findByIdForUser(
    executor: SqlExecutor,
    userId: string,
    id: string,
  ): Promise<NamedEntityRecord | null> {
    const rows = await executor.select<NamedEntityRow>(
      `SELECT id, user_id, name, created_at
       FROM ${table}
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = rows[0];
    return row ? mapNamedEntityRow(row) : null;
  }

  async function assertUniqueNameForUser(
    executor: SqlExecutor,
    userId: string,
    name: string,
    excludeId?: string,
  ): Promise<void> {
    const targetKey = normalizePtBrText(name);
    const existing = await executor.select<{ id: string; name: string }>(
      `SELECT id, name
       FROM ${table}
       WHERE user_id = $1`,
      [userId],
    );
    const collision = existing.some(
      (row) =>
        row.id !== excludeId && normalizePtBrText(row.name) === targetKey,
    );
    if (collision) {
      throw alreadyExistsError();
    }
  }

  return {
    async list(): Promise<NamedEntityRecord[]> {
      const user = requireCurrentUser();
      const rows = await db.select<NamedEntityRow>(
        `SELECT id, user_id, name, created_at
         FROM ${table}
         WHERE user_id = $1`,
        [user.id],
      );
      return rows.map(mapNamedEntityRow).sort(compareByNamePtBr);
    },

    async create(input: { readonly name: string }): Promise<NamedEntityRecord> {
      const user = requireCurrentUser();
      const name = normalizeName(input.name);
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      try {
        await db.transaction(async (tx) => {
          await assertUniqueNameForUser(tx, user.id, name);
          await tx.execute(
            `INSERT INTO ${table} (id, user_id, name, created_at)
             VALUES ($1, $2, $3, $4)`,
            [id, user.id, name, createdAt],
          );
        });
      } catch (error) {
        if (isUniqueConstraintError(error, uniqueConstraintTarget)) {
          throw alreadyExistsError();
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

    async update(
      id: string,
      input: { readonly name: string },
    ): Promise<NamedEntityRecord> {
      const user = requireCurrentUser();
      const name = normalizeName(input.name);

      try {
        return await db.transaction(async (tx) => {
          const existing = await findByIdForUser(tx, user.id, id);
          if (!existing) {
            throw notFoundError();
          }

          await assertUniqueNameForUser(tx, user.id, name, id);
          await tx.execute(
            `UPDATE ${table}
             SET name = $1
             WHERE id = $2 AND user_id = $3`,
            [name, id, user.id],
          );

          const updated = await findByIdForUser(tx, user.id, id);
          if (!updated) {
            throw notFoundError();
          }
          return updated;
        });
      } catch (error) {
        if (isUniqueConstraintError(error, uniqueConstraintTarget)) {
          throw alreadyExistsError();
        }
        throw error;
      }
    },

    async getDeleteImpact(id: string): Promise<DeletionImpact> {
      const user = requireCurrentUser();
      const entity = await findByIdForUser(db, user.id, id);
      if (!entity) {
        throw notFoundError();
      }

      const [entryCountRows, goalCountRows] = await Promise.all([
        db.select<{ count: number }>(
          `SELECT COUNT(*) AS count
           FROM entries
           WHERE user_id = $1 AND ${entryForeignKeyColumn} = $2`,
          [user.id, id],
        ),
        db.select<{ count: number }>(
          `SELECT COUNT(*) AS count
           FROM goals
           WHERE user_id = $1 AND ${entryForeignKeyColumn} = $2`,
          [user.id, id],
        ),
      ]);

      return {
        entriesCount: Number(entryCountRows[0]?.count ?? 0),
        goalsCount: Number(goalCountRows[0]?.count ?? 0),
      };
    },

    async delete(id: string): Promise<void> {
      const user = requireCurrentUser();
      const result = await db.execute(
        `DELETE FROM ${table}
         WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      if (result.rowsAffected === 0) {
        throw notFoundError();
      }
    },
  };
}
