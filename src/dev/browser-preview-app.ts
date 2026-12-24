import {
  AppError,
  getFinancialMonthWindow,
  shiftReferenceMonth,
  type App,
  type BankAccount,
  type Category,
  type DashboardSummary,
  type Entry,
  type GoalContribution,
  type MonthlyLimitGoal,
  type Person,
  type SavingsGoal,
  type User,
} from "../packages/finance-app";
import {
  ARCHIVED_ENTRY_ACCOUNT_MESSAGE,
  assertValidExpectedMonthlyIncomeCents,
  assertValidFinancialMonthStartDay,
  compareByNamePtBr,
  DEFAULT_CATEGORIES,
  MIN_PASSWORD_LENGTH,
  normalizePtBrText,
  roundPercentOneDecimal,
  validateBankAccountFields,
  validateContributionFields,
  validateEntryFields,
  validateMonthlyLimitFields,
  validateSavingsGoalFields,
} from "../packages/finance-app/domain-rules";
import {
  createBrowserPreviewSeed,
  type PreviewAccountRecord,
  type PreviewUserRecord,
} from "./browser-preview-seed";

function compareDatedRecordsDesc<
  T extends { readonly createdAt: string; readonly id: string },
>(getDate: (item: T) => string): (a: T, b: T) => number {
  return (a, b) => {
    const byDate = getDate(b).localeCompare(getDate(a));
    if (byDate !== 0) {
      return byDate;
    }
    const byCreatedAt = b.createdAt.localeCompare(a.createdAt);
    if (byCreatedAt !== 0) {
      return byCreatedAt;
    }
    return b.id.localeCompare(a.id);
  };
}

const compareEntriesDesc = compareDatedRecordsDesc<Entry>(
  (entry) => entry.occurredOn,
);
const compareContributionsDesc = compareDatedRecordsDesc<GoalContribution>(
  (contribution) => contribution.contributedOn,
);

function compareBreakdownDesc(
  a: { readonly totalCents: number; readonly label: string },
  b: { readonly totalCents: number; readonly label: string },
): number {
  if (b.totalCents !== a.totalCents) {
    return b.totalCents - a.totalCents;
  }
  return a.label.localeCompare(b.label, "pt-BR");
}

export function createBrowserPreviewApp(): App {
  const seed = createBrowserPreviewSeed();
  const users: PreviewUserRecord[] = seed.users;
  let currentUserId: string | null = seed.demoUser.id;
  let categories: Category[] = seed.categories;
  let people: Person[] = seed.people;
  let accounts: PreviewAccountRecord[] = seed.accounts;
  let entries: Entry[] = seed.entries;
  let monthlyLimits: MonthlyLimitGoal[] = seed.monthlyLimits;
  let savingsGoals: SavingsGoal[] = seed.savingsGoals;
  let contributions: GoalContribution[] = seed.contributions;

  function getCurrentUserRecord(): PreviewUserRecord | null {
    if (!currentUserId) {
      return null;
    }
    return users.find((record) => record.user.id === currentUserId) ?? null;
  }

  function requireCurrentUserRecord(): PreviewUserRecord {
    const record = getCurrentUserRecord();
    if (!record) {
      throw new AppError(
        "UNAUTHENTICATED",
        "É necessário fazer login para acessar este recurso.",
      );
    }
    return record;
  }

  function requireUser(): User {
    return { ...requireCurrentUserRecord().user };
  }

  function assertAccountOwnedByUser(
    accountId: string,
    userId: string,
  ): PreviewAccountRecord {
    const account = accounts.find(
      (candidate) => candidate.id === accountId && candidate.userId === userId,
    );
    if (!account) {
      throw new AppError("NOT_FOUND", "Conta Bancária não encontrada.");
    }
    return account;
  }

  function assertOptionalPersonOwnedByUser(
    personId: string | null | undefined,
    userId: string,
  ): void {
    if (personId === undefined || personId === null) {
      return;
    }
    if (
      !people.some(
        (candidate) => candidate.id === personId && candidate.userId === userId,
      )
    ) {
      throw new AppError("NOT_FOUND", "Pessoa não encontrada.");
    }
  }

  function assertOptionalCategoryOwnedByUser(
    categoryId: string | null | undefined,
    userId: string,
  ): void {
    if (categoryId === undefined || categoryId === null) {
      return;
    }
    if (
      !categories.some(
        (candidate) =>
          candidate.id === categoryId && candidate.userId === userId,
      )
    ) {
      throw new AppError("NOT_FOUND", "Categoria não encontrada.");
    }
  }

  function requireGoalOwnedByUser<
    TGoal extends MonthlyLimitGoal | SavingsGoal,
  >(
    expectedGoals: readonly TGoal[],
    otherGoals: readonly (MonthlyLimitGoal | SavingsGoal)[],
    goalId: string,
    userId: string,
    mismatchMessage: string,
  ): TGoal {
    const goal = expectedGoals.find(
      (candidate) => candidate.id === goalId && candidate.userId === userId,
    );
    if (goal) {
      return goal;
    }
    if (
      otherGoals.some(
        (candidate) => candidate.id === goalId && candidate.userId === userId,
      )
    ) {
      throw new AppError("VALIDATION_ERROR", mismatchMessage);
    }
    throw new AppError("NOT_FOUND", "Meta não encontrada.");
  }

  function createPreviewNamedEntityApi<
    T extends {
      readonly id: string;
      readonly userId: string;
      readonly name: string;
      readonly createdAt: string;
    },
  >(config: {
    readonly getItems: () => T[];
    readonly setItems: (next: T[]) => void;
    readonly foreignKey: "personId" | "categoryId";
    readonly messages: {
      readonly requiredName: string;
      readonly alreadyExists: string;
      readonly notFound: string;
    };
  }) {
    const { getItems, setItems, foreignKey, messages } = config;

    return {
      async list(): Promise<T[]> {
        const current = requireUser();
        return getItems()
          .filter((item) => item.userId === current.id)
          .sort(compareByNamePtBr);
      },
      async create(input: { readonly name: string }): Promise<T> {
        const current = requireUser();
        const name = input.name.trim();
        if (!name) {
          throw new AppError("VALIDATION_ERROR", messages.requiredName);
        }
        const key = normalizePtBrText(name);
        if (
          getItems().some(
            (item) =>
              item.userId === current.id &&
              normalizePtBrText(item.name) === key,
          )
        ) {
          throw new AppError("ALREADY_EXISTS", messages.alreadyExists);
        }
        const created = {
          id: crypto.randomUUID(),
          userId: current.id,
          name,
          createdAt: new Date().toISOString(),
        } as T;
        setItems([...getItems(), created]);
        return created;
      },
      async update(id: string, input: { readonly name: string }): Promise<T> {
        const current = requireUser();
        const name = input.name.trim();
        if (!name) {
          throw new AppError("VALIDATION_ERROR", messages.requiredName);
        }
        const items = getItems();
        const target = items.find(
          (item) => item.id === id && item.userId === current.id,
        );
        if (!target) {
          throw new AppError("NOT_FOUND", messages.notFound);
        }
        const key = normalizePtBrText(name);
        if (
          items.some(
            (item) =>
              item.userId === current.id &&
              item.id !== id &&
              normalizePtBrText(item.name) === key,
          )
        ) {
          throw new AppError("ALREADY_EXISTS", messages.alreadyExists);
        }
        const next: T = { ...target, name };
        setItems(
          items.map((item) =>
            item.id === id && item.userId === current.id ? next : item,
          ),
        );
        return next;
      },
      async getDeleteImpact(id: string) {
        const current = requireUser();
        const exists = getItems().some(
          (item) => item.id === id && item.userId === current.id,
        );
        if (!exists) {
          throw new AppError("NOT_FOUND", messages.notFound);
        }
        return {
          entriesCount: entries.filter(
            (entry) =>
              entry.userId === current.id && entry[foreignKey] === id,
          ).length,
          goalsCount: monthlyLimits.filter(
            (goal) => goal.userId === current.id && goal[foreignKey] === id,
          ).length,
        };
      },
      async delete(id: string): Promise<void> {
        const current = requireUser();
        const items = getItems();
        const exists = items.some(
          (item) => item.id === id && item.userId === current.id,
        );
        if (!exists) {
          throw new AppError("NOT_FOUND", messages.notFound);
        }
        setItems(
          items.filter(
            (item) => !(item.id === id && item.userId === current.id),
          ),
        );
        entries = entries.map((entry) =>
          entry.userId === current.id && entry[foreignKey] === id
            ? { ...entry, [foreignKey]: null }
            : entry,
        );
        monthlyLimits = monthlyLimits.map((goal) =>
          goal.userId === current.id && goal[foreignKey] === id
            ? { ...goal, [foreignKey]: null }
            : goal,
        );
      },
    };
  }

  function withBalance(account: PreviewAccountRecord): BankAccount {
    const delta = entries
      .filter(
        (entry) =>
          entry.userId === account.userId && entry.bankAccountId === account.id,
      )
      .reduce((sum, entry) => sum + entry.amountCents, 0);
    return { ...account, currentBalanceCents: account.initialBalanceCents + delta };
  }

  const goalsApi: App["goals"] = {
    async listMonthlyLimits({ referenceMonth }) {
      const current = requireUser();
      const window = getFinancialMonthWindow(
        referenceMonth,
        current.financialMonthStartDay,
      );
      return monthlyLimits
        .filter((goal) => goal.userId === current.id)
        .sort(compareByNamePtBr)
        .map((goal) => {
          const spentCents = entries
            .filter(
              (e) =>
                e.userId === current.id &&
                e.amountCents < 0 &&
                e.occurredOn >= window.startDate &&
                e.occurredOn <= window.endDate &&
                (goal.categoryId === null || e.categoryId === goal.categoryId) &&
                (goal.personId === null || e.personId === goal.personId),
            )
            .reduce((sum, e) => sum + -e.amountCents, 0);
          const utilizationPercent = roundPercentOneDecimal(
            spentCents,
            goal.targetCents,
          );
          const status =
            spentCents > goal.targetCents
              ? "exceeded"
              : spentCents * 100 >= goal.targetCents * 80
                ? "near_limit"
                : "ok";
          return {
            ...goal,
            referenceMonth: window.referenceMonth,
            spentCents,
            remainingCents: goal.targetCents - spentCents,
            utilizationPercent,
            status,
          };
        });
    },
    async createMonthlyLimit(input) {
      const current = requireUser();
      const validated = validateMonthlyLimitFields(input);
      assertOptionalCategoryOwnedByUser(validated.categoryId, current.id);
      assertOptionalPersonOwnedByUser(validated.personId, current.id);
      const now = new Date().toISOString();
      const goal: MonthlyLimitGoal = {
        id: crypto.randomUUID(),
        userId: current.id,
        type: "monthly_limit",
        name: validated.name,
        targetCents: validated.targetCents,
        categoryId: validated.categoryId,
        personId: validated.personId,
        createdAt: now,
        updatedAt: now,
      };
      monthlyLimits = [...monthlyLimits, goal];
      return goal;
    },
    async updateMonthlyLimit(id, input) {
      const current = requireUser();
      const validated = validateMonthlyLimitFields(input);
      const updated = requireGoalOwnedByUser(
        monthlyLimits,
        savingsGoals,
        id,
        current.id,
        "A Meta informada não é um Limite de Gasto Mensal.",
      );
      assertOptionalCategoryOwnedByUser(validated.categoryId, current.id);
      assertOptionalPersonOwnedByUser(validated.personId, current.id);
      const next: MonthlyLimitGoal = {
        ...updated,
        name: validated.name,
        targetCents: validated.targetCents,
        categoryId: validated.categoryId,
        personId: validated.personId,
        updatedAt: new Date().toISOString(),
      };
      monthlyLimits = monthlyLimits.map((g) =>
        g.id === id && g.userId === current.id ? next : g,
      );
      return next;
    },
    async listSavingsGoals() {
      const current = requireUser();
      return savingsGoals
        .filter((goal) => goal.userId === current.id)
        .sort(compareByNamePtBr)
        .map((goal) => {
          const items = contributions.filter(
            (c) => c.userId === current.id && c.goalId === goal.id,
          );
          const accumulatedCents = items.reduce((s, c) => s + c.amountCents, 0);
          return {
            ...goal,
            accumulatedCents,
            remainingCents: Math.max(0, goal.targetCents - accumulatedCents),
            progressPercent: roundPercentOneDecimal(
              accumulatedCents,
              goal.targetCents,
            ),
            contributionsCount: items.length,
          };
        });
    },
    async createSavingsGoal(input) {
      const current = requireUser();
      const validated = validateSavingsGoalFields(input);
      const now = new Date().toISOString();
      const goal: SavingsGoal = {
        id: crypto.randomUUID(),
        userId: current.id,
        type: "savings_goal",
        name: validated.name,
        targetCents: validated.targetCents,
        deadlineOn: validated.deadlineOn,
        createdAt: now,
        updatedAt: now,
      };
      savingsGoals = [...savingsGoals, goal];
      return goal;
    },
    async updateSavingsGoal(id, input) {
      const current = requireUser();
      const validated = validateSavingsGoalFields(input);
      const updated = requireGoalOwnedByUser(
        savingsGoals,
        monthlyLimits,
        id,
        current.id,
        "A Meta informada não é um Objetivo de Economia.",
      );
      const next: SavingsGoal = {
        ...updated,
        name: validated.name,
        targetCents: validated.targetCents,
        deadlineOn: validated.deadlineOn,
        updatedAt: new Date().toISOString(),
      };
      savingsGoals = savingsGoals.map((g) =>
        g.id === id && g.userId === current.id ? next : g,
      );
      return next;
    },
    async delete(id) {
      const current = requireUser();
      const exists =
        monthlyLimits.some((g) => g.id === id && g.userId === current.id) ||
        savingsGoals.some((g) => g.id === id && g.userId === current.id);
      if (!exists) {
        throw new AppError("NOT_FOUND", "Meta não encontrada.");
      }
      monthlyLimits = monthlyLimits.filter(
        (g) => !(g.id === id && g.userId === current.id),
      );
      savingsGoals = savingsGoals.filter(
        (g) => !(g.id === id && g.userId === current.id),
      );
      contributions = contributions.filter(
        (c) => !(c.goalId === id && c.userId === current.id),
      );
    },
    async listContributions(goalId) {
      const current = requireUser();
      requireGoalOwnedByUser(
        savingsGoals,
        monthlyLimits,
        goalId,
        current.id,
        "Aportes existem apenas para Objetivos de Economia.",
      );
      return contributions
        .filter((c) => c.userId === current.id && c.goalId === goalId)
        .sort(compareContributionsDesc);
    },
    async addContribution(goalId, input) {
      const current = requireUser();
      const validated = validateContributionFields(input);
      requireGoalOwnedByUser(
        savingsGoals,
        monthlyLimits,
        goalId,
        current.id,
        "Aportes só podem ser registrados em Objetivos de Economia.",
      );
      const created: GoalContribution = {
        id: crypto.randomUUID(),
        userId: current.id,
        goalId,
        amountCents: validated.amountCents,
        contributedOn: validated.contributedOn,
        note: validated.note,
        createdAt: new Date().toISOString(),
      };
      contributions = [created, ...contributions];
      return created;
    },
    async deleteContribution(contributionId) {
      const current = requireUser();
      const exists = contributions.some(
        (c) => c.id === contributionId && c.userId === current.id,
      );
      if (!exists) {
        throw new AppError("NOT_FOUND", "Aporte não encontrado.");
      }
      contributions = contributions.filter(
        (c) => !(c.id === contributionId && c.userId === current.id),
      );
    },
  };

  return {
    auth: {
      async register(input) {
        const name = input.name.trim();
        const username = normalizePtBrText(input.username.trim());
        const password = input.password;

        if (!name) {
          throw new AppError("VALIDATION_ERROR", "Informe o nome do Usuário.");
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
        if (
          users.some(
            (record) => normalizePtBrText(record.user.username) === username,
          )
        ) {
          throw new AppError(
            "USERNAME_ALREADY_EXISTS",
            "Já existe um Usuário cadastrado com este login.",
          );
        }

        const now = new Date().toISOString();
        const created: User = {
          id: crypto.randomUUID(),
          username,
          name,
          expectedMonthlyIncomeCents: null,
          financialMonthStartDay: 1,
          createdAt: now,
          updatedAt: now,
        };
        users.push({ user: created, password });
        categories = [
          ...categories,
          ...DEFAULT_CATEGORIES.map((categoryName) => ({
            id: crypto.randomUUID(),
            userId: created.id,
            name: categoryName,
            createdAt: now,
          })),
        ];
        return { ...created };
      },
      async login(input) {
        const username = normalizePtBrText(input.username.trim());
        const password = input.password;
        if (!username || !password) {
          throw new AppError(
            "INVALID_CREDENTIALS",
            "Informe login e senha válidos.",
          );
        }
        const record = users.find(
          (candidate) => normalizePtBrText(candidate.user.username) === username,
        );
        if (
          !record ||
          (record.password !== null && record.password !== password)
        ) {
          throw new AppError("INVALID_CREDENTIALS", "Login ou senha inválidos.");
        }
        currentUserId = record.user.id;
        return { ...record.user };
      },
      logout() {
        currentUserId = null;
      },
      getCurrentUser() {
        const record = getCurrentUserRecord();
        return record ? { ...record.user } : null;
      },
    },
    user: {
      async get() {
        return requireUser();
      },
      async updateProfile(input) {
        const record = requireCurrentUserRecord();
        const name = input.name.trim();
        if (!name) {
          throw new AppError("VALIDATION_ERROR", "Informe o nome do Usuário.");
        }
        assertValidExpectedMonthlyIncomeCents(input.expectedMonthlyIncomeCents);
        assertValidFinancialMonthStartDay(input.financialMonthStartDay);
        const normalizedIncome =
          input.expectedMonthlyIncomeCents === 0
            ? 0
            : input.expectedMonthlyIncomeCents;
        const updated: User = {
          ...record.user,
          name,
          expectedMonthlyIncomeCents: normalizedIncome,
          financialMonthStartDay: input.financialMonthStartDay,
          updatedAt: new Date().toISOString(),
        };
        record.user = updated;
        return { ...updated };
      },
      async changePassword(input) {
        const record = requireCurrentUserRecord();
        if (!input.currentPassword) {
          throw new AppError("VALIDATION_ERROR", "Informe a senha atual.");
        }
        if (input.newPassword.length < MIN_PASSWORD_LENGTH) {
          throw new AppError(
            "VALIDATION_ERROR",
            `A nova senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
          );
        }
        if (
          record.password !== null &&
          record.password !== input.currentPassword
        ) {
          throw new AppError("INVALID_CREDENTIALS", "Senha atual incorreta.");
        }
        record.password = input.newPassword;
        record.user = {
          ...record.user,
          updatedAt: new Date().toISOString(),
        };
      },
    },
    people: createPreviewNamedEntityApi<Person>({
      getItems: () => people,
      setItems: (next) => {
        people = next;
      },
      foreignKey: "personId",
      messages: {
        requiredName: "Informe o nome da Pessoa.",
        alreadyExists: "Já existe uma Pessoa cadastrada com este nome.",
        notFound: "Pessoa não encontrada.",
      },
    }),
    categories: createPreviewNamedEntityApi<Category>({
      getItems: () => categories,
      setItems: (next) => {
        categories = next;
      },
      foreignKey: "categoryId",
      messages: {
        requiredName: "Informe o nome da Categoria.",
        alreadyExists: "Já existe uma Categoria cadastrada com este nome.",
        notFound: "Categoria não encontrada.",
      },
    }),
    bankAccounts: {
      async list(options) {
        const current = requireUser();
        const status = options?.status ?? "active";
        return accounts
          .filter(
            (a) =>
              a.userId === current.id &&
              (status === "active"
                ? a.archivedAt === null
                : status === "archived"
                  ? a.archivedAt !== null
                  : true),
          )
          .map(withBalance)
          .sort(compareByNamePtBr);
      },
      async create(input) {
        const current = requireUser();
        const validated = validateBankAccountFields({
          name: input.name,
          institution: input.institution,
          accountType: input.accountType,
          initialBalanceCents: input.initialBalanceCents ?? 0,
        });
        const created = {
          id: crypto.randomUUID(),
          userId: current.id,
          name: validated.name,
          institution: validated.institution,
          accountType: validated.accountType,
          initialBalanceCents: validated.initialBalanceCents,
          archivedAt: null,
          createdAt: new Date().toISOString(),
        };
        accounts = [...accounts, created];
        return withBalance(created);
      },
      async update(id, input) {
        const current = requireUser();
        const validated = validateBankAccountFields({
          name: input.name,
          institution: input.institution,
          accountType: input.accountType,
          initialBalanceCents: input.initialBalanceCents,
        });
        const target = assertAccountOwnedByUser(id, current.id);
        const next = {
          ...target,
          name: validated.name,
          institution: validated.institution,
          accountType: validated.accountType,
          initialBalanceCents: validated.initialBalanceCents,
        };
        accounts = accounts.map((a) =>
          a.id === id && a.userId === current.id ? next : a,
        );
        return withBalance(next);
      },
      async archive(id) {
        const current = requireUser();
        const target = assertAccountOwnedByUser(id, current.id);
        const next = {
          ...target,
          archivedAt: target.archivedAt ?? new Date().toISOString(),
        };
        accounts = accounts.map((a) =>
          a.id === id && a.userId === current.id ? next : a,
        );
        return withBalance(next);
      },
      async reactivate(id) {
        const current = requireUser();
        const target = assertAccountOwnedByUser(id, current.id);
        const next = { ...target, archivedAt: null };
        accounts = accounts.map((a) =>
          a.id === id && a.userId === current.id ? next : a,
        );
        return withBalance(next);
      },
      async delete(id) {
        const current = requireUser();
        assertAccountOwnedByUser(id, current.id);
        if (
          entries.some(
            (e) => e.userId === current.id && e.bankAccountId === id,
          )
        ) {
          throw new AppError(
            "CONFLICT",
            "Esta Conta Bancária possui Lançamentos vinculados e não pode ser excluída definitivamente. Arquive a Conta Bancária para tirá-la do uso diário preservando o histórico.",
          );
        }
        accounts = accounts.filter(
          (a) => !(a.id === id && a.userId === current.id),
        );
      },
    },
    entries: {
      async list(filter) {
        const current = requireUser();
        const monthWindow =
          filter?.referenceMonth !== undefined
            ? getFinancialMonthWindow(
                filter.referenceMonth,
                current.financialMonthStartDay,
              )
            : null;
        return entries
          .filter((entry) => {
            if (entry.userId !== current.id) {
              return false;
            }
            if (
              monthWindow !== null &&
              (entry.occurredOn < monthWindow.startDate ||
                entry.occurredOn > monthWindow.endDate)
            ) {
              return false;
            }
            if (
              filter?.bankAccountId !== undefined &&
              entry.bankAccountId !== filter.bankAccountId
            ) {
              return false;
            }
            if (filter?.personId === null && entry.personId !== null) {
              return false;
            }
            if (
              filter?.personId !== undefined &&
              filter.personId !== null &&
              entry.personId !== filter.personId
            ) {
              return false;
            }
            if (filter?.categoryId === null && entry.categoryId !== null) {
              return false;
            }
            if (
              filter?.categoryId !== undefined &&
              filter.categoryId !== null &&
              entry.categoryId !== filter.categoryId
            ) {
              return false;
            }
            if (
              filter?.classification === "pending" &&
              entry.personId !== null &&
              entry.categoryId !== null
            ) {
              return false;
            }
            if (
              filter?.classification === "missing_person" &&
              entry.personId !== null
            ) {
              return false;
            }
            if (
              filter?.classification === "missing_category" &&
              entry.categoryId !== null
            ) {
              return false;
            }
            if (
              filter?.search &&
              !normalizePtBrText(entry.description).includes(
                normalizePtBrText(filter.search.trim()),
              )
            ) {
              return false;
            }
            return true;
          })
          .sort(compareEntriesDesc);
      },
      async create(input) {
        const current = requireUser();
        const validated = validateEntryFields(input);
        const account = assertAccountOwnedByUser(
          validated.bankAccountId,
          current.id,
        );
        if (account.archivedAt !== null) {
          throw new AppError(
            "VALIDATION_ERROR",
            ARCHIVED_ENTRY_ACCOUNT_MESSAGE,
          );
        }
        assertOptionalPersonOwnedByUser(validated.personId, current.id);
        assertOptionalCategoryOwnedByUser(validated.categoryId, current.id);
        const now = new Date().toISOString();
        const created: Entry = {
          id: crypto.randomUUID(),
          userId: current.id,
          bankAccountId: validated.bankAccountId,
          personId: validated.personId,
          categoryId: validated.categoryId,
          amountCents: validated.amountCents,
          occurredOn: validated.occurredOn,
          description: validated.description,
          source: "manual",
          importKey: null,
          createdAt: now,
          updatedAt: now,
        };
        entries = [created, ...entries];
        return created;
      },
      async update(id, input) {
        const current = requireUser();
        const validated = validateEntryFields(input);
        const target = entries.find(
          (e) => e.id === id && e.userId === current.id,
        );
        if (!target) {
          throw new AppError("NOT_FOUND", "Lançamento não encontrado.");
        }
        const destAccount = assertAccountOwnedByUser(
          validated.bankAccountId,
          current.id,
        );
        if (
          validated.bankAccountId !== target.bankAccountId &&
          destAccount.archivedAt !== null
        ) {
          throw new AppError(
            "VALIDATION_ERROR",
            ARCHIVED_ENTRY_ACCOUNT_MESSAGE,
          );
        }
        assertOptionalPersonOwnedByUser(validated.personId, current.id);
        assertOptionalCategoryOwnedByUser(validated.categoryId, current.id);
        const next: Entry = {
          ...target,
          bankAccountId: validated.bankAccountId,
          personId: validated.personId,
          categoryId: validated.categoryId,
          amountCents: validated.amountCents,
          occurredOn: validated.occurredOn,
          description: validated.description,
          updatedAt: new Date().toISOString(),
        };
        entries = entries.map((e) =>
          e.id === id && e.userId === current.id ? next : e,
        );
        return next;
      },
      async classify(id, input) {
        const current = requireUser();
        const target = entries.find(
          (e) => e.id === id && e.userId === current.id,
        );
        if (!target) {
          throw new AppError("NOT_FOUND", "Lançamento não encontrado.");
        }
        if (input.personId !== undefined) {
          assertOptionalPersonOwnedByUser(input.personId, current.id);
        }
        if (input.categoryId !== undefined) {
          assertOptionalCategoryOwnedByUser(input.categoryId, current.id);
        }
        const next: Entry = {
          ...target,
          personId: input.personId !== undefined ? input.personId : target.personId,
          categoryId:
            input.categoryId !== undefined ? input.categoryId : target.categoryId,
          updatedAt: new Date().toISOString(),
        };
        entries = entries.map((e) =>
          e.id === id && e.userId === current.id ? next : e,
        );
        return next;
      },
      async delete(id) {
        const current = requireUser();
        const exists = entries.some(
          (e) => e.id === id && e.userId === current.id,
        );
        if (!exists) {
          throw new AppError("NOT_FOUND", "Lançamento não encontrado.");
        }
        entries = entries.filter(
          (e) => !(e.id === id && e.userId === current.id),
        );
      },
    },
    goals: goalsApi,
    ofxImport: {
      async preview() {
        throw new AppError(
          "VALIDATION_ERROR",
          "Importação OFX disponível no runtime desktop Tauri.",
        );
      },
      async confirm() {
        throw new AppError(
          "VALIDATION_ERROR",
          "Importação OFX disponível no runtime desktop Tauri.",
        );
      },
    },
    dashboard: {
      async getSummary(query): Promise<DashboardSummary> {
        const current = requireUser();
        const window = getFinancialMonthWindow(
          query.referenceMonth,
          current.financialMonthStartDay,
        );
        const userAccounts = accounts.filter((a) => a.userId === current.id);
        const userEntries = entries.filter((e) => e.userId === current.id);
        const userCategories = categories.filter(
          (c) => c.userId === current.id,
        );
        const userPeople = people.filter((p) => p.userId === current.id);

        const targetAccounts =
          query.bankAccountId !== undefined
            ? userAccounts.filter((a) => a.id === query.bankAccountId)
            : userAccounts.filter((a) => a.archivedAt === null);
        const totalBalanceCents = targetAccounts
          .map(withBalance)
          .reduce((sum, a) => sum + a.currentBalanceCents, 0);

        const matchesFilters = (e: Entry) =>
          (query.bankAccountId === undefined ||
            e.bankAccountId === query.bankAccountId) &&
          (query.personId === undefined || e.personId === query.personId);

        const filteredEntries = userEntries.filter(matchesFilters);
        const currentEntries = filteredEntries.filter(
          (e) =>
            e.occurredOn >= window.startDate && e.occurredOn <= window.endDate,
        );
        const incomeCents = currentEntries
          .filter((e) => e.amountCents > 0)
          .reduce((sum, e) => sum + e.amountCents, 0);
        const expensesCents = currentEntries
          .filter((e) => e.amountCents < 0)
          .reduce((sum, e) => sum + -e.amountCents, 0);

        const catMap = new Map<string | null, { total: number; count: number }>();
        const perMap = new Map<string | null, { total: number; count: number }>();
        for (const e of currentEntries) {
          if (e.amountCents >= 0) continue;
          const prevCat = catMap.get(e.categoryId) ?? { total: 0, count: 0 };
          catMap.set(e.categoryId, {
            total: prevCat.total + -e.amountCents,
            count: prevCat.count + 1,
          });
          const prevPer = perMap.get(e.personId) ?? { total: 0, count: 0 };
          perMap.set(e.personId, {
            total: prevPer.total + -e.amountCents,
            count: prevPer.count + 1,
          });
        }

        const evolution = [-5, -4, -3, -2, -1, 0].map((offset) => {
          const refMonth = shiftReferenceMonth(window.referenceMonth, offset);
          const w = getFinancialMonthWindow(
            refMonth,
            current.financialMonthStartDay,
          );
          const monthEntries = filteredEntries.filter(
            (e) => e.occurredOn >= w.startDate && e.occurredOn <= w.endDate,
          );
          const mIncome = monthEntries
            .filter((e) => e.amountCents > 0)
            .reduce((sum, e) => sum + e.amountCents, 0);
          const mExpense = monthEntries
            .filter((e) => e.amountCents < 0)
            .reduce((sum, e) => sum + -e.amountCents, 0);
          return {
            referenceMonth: refMonth,
            startDate: w.startDate,
            endDate: w.endDate,
            incomeCents: mIncome,
            expensesCents: mExpense,
            netResultCents: mIncome - mExpense,
          };
        });

        const [loadedLimits, loadedSavings] = await Promise.all([
          goalsApi.listMonthlyLimits({ referenceMonth: window.referenceMonth }),
          goalsApi.listSavingsGoals(),
        ]);

        return {
          window,
          totalBalanceCents,
          incomeCents,
          expensesCents,
          netResultCents: incomeCents - expensesCents,
          expectedMonthlyIncomeCents: current.expectedMonthlyIncomeCents,
          incomeCommitmentPercent:
            current.expectedMonthlyIncomeCents !== null &&
            current.expectedMonthlyIncomeCents > 0
              ? roundPercentOneDecimal(
                  expensesCents,
                  current.expectedMonthlyIncomeCents,
                )
              : null,
          expensesByCategory: Array.from(catMap.entries())
            .map(([categoryId, bucket]) => ({
              categoryId,
              categoryName:
                userCategories.find((c) => c.id === categoryId)?.name ??
                "Sem Categoria",
              totalCents: bucket.total,
              sharePercent:
                expensesCents > 0
                  ? roundPercentOneDecimal(bucket.total, expensesCents)
                  : 0,
              entriesCount: bucket.count,
            }))
            .sort((a, b) =>
              compareBreakdownDesc(
                { totalCents: a.totalCents, label: a.categoryName },
                { totalCents: b.totalCents, label: b.categoryName },
              ),
            ),
          expensesByPerson: Array.from(perMap.entries())
            .map(([personId, bucket]) => ({
              personId,
              personName:
                userPeople.find((p) => p.id === personId)?.name ??
                "Não atribuído",
              totalCents: bucket.total,
              sharePercent:
                expensesCents > 0
                  ? roundPercentOneDecimal(bucket.total, expensesCents)
                  : 0,
              entriesCount: bucket.count,
            }))
            .sort((a, b) =>
              compareBreakdownDesc(
                { totalCents: a.totalCents, label: a.personName },
                { totalCents: b.totalCents, label: b.personName },
              ),
            ),
          monthlyEvolution: evolution,
          goals: { monthlyLimits: loadedLimits, savingsGoals: loadedSavings },
          pendingEntriesCount: currentEntries.filter(
            (e) => e.personId === null || e.categoryId === null,
          ).length,
          totalPendingEntriesCount: userEntries.filter(
            (e) => e.personId === null || e.categoryId === null,
          ).length,
        };
      },
    },
  };
}
