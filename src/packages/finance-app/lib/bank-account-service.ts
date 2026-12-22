import {
  isForeignKeyConstraintError,
  type SqlExecutor,
} from "../../database";
import { AppError } from "./errors";
import { compareByNamePtBr } from "./named-entity-service";
import {
  BANK_ACCOUNT_TYPES,
  type App,
  type BankAccount,
  type BankAccountType,
  type CreateBankAccountInput,
  type ListBankAccountsOptions,
  type UpdateBankAccountInput,
  type User,
} from "./types";

const VALID_BANK_ACCOUNT_TYPES = new Set<string>(BANK_ACCOUNT_TYPES);

interface BankAccountRow {
  id: string;
  user_id: string;
  name: string;
  institution: string | null;
  account_type: BankAccountType;
  initial_balance_cents: number;
  entries_total_cents: number;
  archived_at: string | null;
  created_at: string;
}

const BANK_ACCOUNT_SELECT_COLUMNS = `
  id,
  user_id,
  name,
  institution,
  account_type,
  initial_balance_cents,
  COALESCE(
    (SELECT SUM(entries.amount_cents)
     FROM entries
     WHERE entries.bank_account_id = bank_accounts.id
       AND entries.user_id = bank_accounts.user_id),
    0
  ) AS entries_total_cents,
  archived_at,
  created_at
`;

function computeCurrentBalanceCents(
  initialBalanceCents: number,
  entriesTotalCents: number,
): number {
  return initialBalanceCents + entriesTotalCents;
}

function mapBankAccountRow(row: BankAccountRow): BankAccount {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    institution: row.institution,
    accountType: row.account_type,
    initialBalanceCents: row.initial_balance_cents,
    currentBalanceCents: computeCurrentBalanceCents(
      row.initial_balance_cents,
      row.entries_total_cents,
    ),
    archivedAt: row.archived_at,
    createdAt: row.created_at,
  };
}

function normalizeOptionalInstitution(
  institution: string | null | undefined,
): string | null {
  if (institution === undefined || institution === null) {
    return null;
  }
  const trimmed = institution.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function validateBankAccountFields(input: {
  readonly name: string;
  readonly institution?: string | null;
  readonly accountType: BankAccountType;
  readonly initialBalanceCents: number;
}): {
  readonly name: string;
  readonly institution: string | null;
  readonly accountType: BankAccountType;
  readonly initialBalanceCents: number;
} {
  const name = input.name.trim();
  if (!name) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe o nome da Conta Bancária.",
    );
  }

  if (!VALID_BANK_ACCOUNT_TYPES.has(input.accountType)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Selecione um tipo de Conta Bancária válido.",
    );
  }

  if (!Number.isSafeInteger(input.initialBalanceCents)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um saldo inicial válido em R$.",
    );
  }

  return {
    name,
    institution: normalizeOptionalInstitution(input.institution),
    accountType: input.accountType,
    initialBalanceCents:
      input.initialBalanceCents === 0 ? 0 : input.initialBalanceCents,
  };
}

function bankAccountNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Conta Bancária não encontrada.");
}

export function createBankAccountService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["bankAccounts"] {
  async function findByIdForUser(
    userId: string,
    id: string,
  ): Promise<BankAccount | null> {
    const rows = await db.select<BankAccountRow>(
      `SELECT ${BANK_ACCOUNT_SELECT_COLUMNS}
       FROM bank_accounts
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = rows[0];
    return row ? mapBankAccountRow(row) : null;
  }

  async function assertAffectedAndReload(
    rowsAffected: number,
    userId: string,
    id: string,
  ): Promise<BankAccount> {
    if (rowsAffected === 0) {
      throw bankAccountNotFoundError();
    }

    const account = await findByIdForUser(userId, id);
    if (!account) {
      throw bankAccountNotFoundError();
    }
    return account;
  }

  return {
    async list(options?: ListBankAccountsOptions): Promise<BankAccount[]> {
      const user = requireCurrentUser();
      const status = options?.status ?? "active";

      const archiveCondition =
        status === "active"
          ? "AND archived_at IS NULL"
          : status === "archived"
            ? "AND archived_at IS NOT NULL"
            : "";

      const rows = await db.select<BankAccountRow>(
        `SELECT ${BANK_ACCOUNT_SELECT_COLUMNS}
         FROM bank_accounts
         WHERE user_id = $1 ${archiveCondition}`,
        [user.id],
      );

      return rows.map(mapBankAccountRow).sort(compareByNamePtBr);
    },

    async create(input: CreateBankAccountInput): Promise<BankAccount> {
      const user = requireCurrentUser();
      const validated = validateBankAccountFields({
        name: input.name,
        institution: input.institution,
        accountType: input.accountType,
        initialBalanceCents: input.initialBalanceCents ?? 0,
      });

      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      await db.execute(
        `INSERT INTO bank_accounts (
          id, user_id, name, institution, account_type,
          initial_balance_cents, archived_at, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          user.id,
          validated.name,
          validated.institution,
          validated.accountType,
          validated.initialBalanceCents,
          null,
          createdAt,
        ],
      );

      const created = await findByIdForUser(user.id, id);
      if (!created) {
        throw new Error("Failed to read created bank account.");
      }
      return created;
    },

    async update(
      id: string,
      input: UpdateBankAccountInput,
    ): Promise<BankAccount> {
      const user = requireCurrentUser();
      const validated = validateBankAccountFields({
        name: input.name,
        institution: input.institution,
        accountType: input.accountType,
        initialBalanceCents: input.initialBalanceCents,
      });

      const result = await db.execute(
        `UPDATE bank_accounts
         SET name = $1,
             institution = $2,
             account_type = $3,
             initial_balance_cents = $4
         WHERE id = $5 AND user_id = $6`,
        [
          validated.name,
          validated.institution,
          validated.accountType,
          validated.initialBalanceCents,
          id,
          user.id,
        ],
      );

      return assertAffectedAndReload(result.rowsAffected, user.id, id);
    },

    async archive(id: string): Promise<BankAccount> {
      const user = requireCurrentUser();
      const now = new Date().toISOString();

      const result = await db.execute(
        `UPDATE bank_accounts
         SET archived_at = COALESCE(archived_at, $1)
         WHERE id = $2 AND user_id = $3`,
        [now, id, user.id],
      );

      return assertAffectedAndReload(result.rowsAffected, user.id, id);
    },

    async reactivate(id: string): Promise<BankAccount> {
      const user = requireCurrentUser();

      const result = await db.execute(
        `UPDATE bank_accounts
         SET archived_at = NULL
         WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );

      return assertAffectedAndReload(result.rowsAffected, user.id, id);
    },

    async delete(id: string): Promise<void> {
      const user = requireCurrentUser();

      try {
        const result = await db.execute(
          `DELETE FROM bank_accounts
           WHERE id = $1 AND user_id = $2`,
          [id, user.id],
        );

        if (result.rowsAffected === 0) {
          throw bankAccountNotFoundError();
        }
      } catch (error) {
        if (isForeignKeyConstraintError(error)) {
          throw new AppError(
            "CONFLICT",
            "Esta Conta Bancária possui Lançamentos vinculados e não pode ser excluída definitivamente. Arquive a Conta Bancária para tirá-la do uso diário preservando o histórico.",
          );
        }
        throw error;
      }
    },
  };
}
