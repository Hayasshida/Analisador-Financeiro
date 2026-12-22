import { isUniqueConstraintError, type SqlExecutor } from "../../database";
import { AppError } from "./errors";
import type {
  App,
  CreatePersonInput,
  DeletionImpact,
  Person,
  UpdatePersonInput,
  User,
} from "./types";

interface PersonRow {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
}

function mapPersonRow(row: PersonRow): Person {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    createdAt: row.created_at,
  };
}

function comparePeople(a: Person, b: Person): number {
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

function normalizePersonName(rawName: string): string {
  const name = rawName.trim();
  if (!name) {
    throw new AppError("VALIDATION_ERROR", "Informe o nome da Pessoa.");
  }
  return name;
}

function personAlreadyExistsError(): AppError {
  return new AppError(
    "ALREADY_EXISTS",
    "Já existe uma Pessoa cadastrada com este nome.",
  );
}

function personNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Pessoa não encontrada.");
}

export function createPersonService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["people"] {
  async function findByIdForUser(
    userId: string,
    id: string,
  ): Promise<Person | null> {
    const rows = await db.select<PersonRow>(
      `SELECT id, user_id, name, created_at
       FROM people
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = rows[0];
    return row ? mapPersonRow(row) : null;
  }

  return {
    async list(): Promise<Person[]> {
      const user = requireCurrentUser();
      const rows = await db.select<PersonRow>(
        `SELECT id, user_id, name, created_at
         FROM people
         WHERE user_id = $1`,
        [user.id],
      );
      return rows.map(mapPersonRow).sort(comparePeople);
    },

    async create(input: CreatePersonInput): Promise<Person> {
      const user = requireCurrentUser();
      const name = normalizePersonName(input.name);
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      try {
        await db.execute(
          `INSERT INTO people (id, user_id, name, created_at)
           VALUES ($1, $2, $3, $4)`,
          [id, user.id, name, createdAt],
        );
      } catch (error) {
        if (isUniqueConstraintError(error, "people.name")) {
          throw personAlreadyExistsError();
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

    async update(id: string, input: UpdatePersonInput): Promise<Person> {
      const user = requireCurrentUser();
      const name = normalizePersonName(input.name);

      let rowsAffected = 0;
      try {
        const result = await db.execute(
          `UPDATE people
           SET name = $1
           WHERE id = $2 AND user_id = $3`,
          [name, id, user.id],
        );
        rowsAffected = result.rowsAffected;
      } catch (error) {
        if (isUniqueConstraintError(error, "people.name")) {
          throw personAlreadyExistsError();
        }
        throw error;
      }

      if (rowsAffected === 0) {
        throw personNotFoundError();
      }

      const updated = await findByIdForUser(user.id, id);
      if (!updated) {
        throw personNotFoundError();
      }
      return updated;
    },

    async getDeleteImpact(id: string): Promise<DeletionImpact> {
      const user = requireCurrentUser();
      const person = await findByIdForUser(user.id, id);
      if (!person) {
        throw personNotFoundError();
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
        `DELETE FROM people
         WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      if (result.rowsAffected === 0) {
        throw personNotFoundError();
      }
    },
  };
}
