import {
  getReferenceMonthForDate,
  shiftReferenceMonth,
  type BankAccount,
  type Category,
  type Entry,
  type GoalContribution,
  type MonthlyLimitGoal,
  type Person,
  type SavingsGoal,
  type User,
} from "../packages/finance-app";
import { getTodayIsoDate } from "../ui/dates";

export interface PreviewUserRecord {
  user: User;
  password: string | null;
}

export type PreviewAccountRecord = Omit<BankAccount, "currentBalanceCents">;

export interface BrowserPreviewSeed {
  readonly demoUser: User;
  readonly users: PreviewUserRecord[];
  readonly categories: Category[];
  readonly people: Person[];
  readonly accounts: PreviewAccountRecord[];
  readonly entries: Entry[];
  readonly monthlyLimits: MonthlyLimitGoal[];
  readonly savingsGoals: SavingsGoal[];
  readonly contributions: GoalContribution[];
}

export function createBrowserPreviewSeed(): BrowserPreviewSeed {
  const nowIso = new Date().toISOString();
  const currentMonth = getReferenceMonthForDate(getTodayIsoDate(), 1);
  const prevMonth1 = shiftReferenceMonth(currentMonth, -1);
  const prevMonth2 = shiftReferenceMonth(currentMonth, -2);

  const demoUser: User = {
    id: "preview-user",
    username: "demo",
    name: "Ana Silva (Demo)",
    expectedMonthlyIncomeCents: 650_000,
    financialMonthStartDay: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const seedUserId = demoUser.id;

  return {
    demoUser,
    users: [{ user: demoUser, password: null }],
    categories: [
      { id: "cat-1", userId: seedUserId, name: "Alimentação", createdAt: nowIso },
      { id: "cat-2", userId: seedUserId, name: "Moradia", createdAt: nowIso },
      { id: "cat-3", userId: seedUserId, name: "Transporte", createdAt: nowIso },
      { id: "cat-4", userId: seedUserId, name: "Lazer", createdAt: nowIso },
      { id: "cat-5", userId: seedUserId, name: "Salário", createdAt: nowIso },
    ],
    people: [
      { id: "per-1", userId: seedUserId, name: "Ana", createdAt: nowIso },
      { id: "per-2", userId: seedUserId, name: "João", createdAt: nowIso },
    ],
    accounts: [
      {
        id: "acc-1",
        userId: seedUserId,
        name: "Conta Corrente",
        institution: "Itaú",
        accountType: "checking",
        initialBalanceCents: 250_000,
        archivedAt: null,
        createdAt: nowIso,
      },
      {
        id: "acc-2",
        userId: seedUserId,
        name: "Cartão Nubank",
        institution: "Nubank",
        accountType: "credit_card",
        initialBalanceCents: 0,
        archivedAt: null,
        createdAt: nowIso,
      },
    ],
    entries: [
      {
        id: "ent-1",
        userId: seedUserId,
        bankAccountId: "acc-1",
        personId: "per-1",
        categoryId: "cat-5",
        amountCents: 650_000,
        occurredOn: `${currentMonth}-05`,
        description: "Salário Mensal",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-2",
        userId: seedUserId,
        bankAccountId: "acc-1",
        personId: "per-1",
        categoryId: "cat-2",
        amountCents: -180_000,
        occurredOn: `${currentMonth}-08`,
        description: "Aluguel",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-3",
        userId: seedUserId,
        bankAccountId: "acc-2",
        personId: "per-1",
        categoryId: "cat-1",
        amountCents: -85_000,
        occurredOn: `${currentMonth}-10`,
        description: "Supermercado",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-4",
        userId: seedUserId,
        bankAccountId: "acc-2",
        personId: "per-2",
        categoryId: "cat-4",
        amountCents: -32_000,
        occurredOn: `${currentMonth}-12`,
        description: "Cinema e Jantar",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-5",
        userId: seedUserId,
        bankAccountId: "acc-2",
        personId: null,
        categoryId: null,
        amountCents: -15_000,
        occurredOn: `${currentMonth}-14`,
        description: "Compra sem classificação",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-6",
        userId: seedUserId,
        bankAccountId: "acc-1",
        personId: "per-1",
        categoryId: "cat-5",
        amountCents: 620_000,
        occurredOn: `${prevMonth1}-05`,
        description: "Salário mês anterior",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-7",
        userId: seedUserId,
        bankAccountId: "acc-1",
        personId: "per-1",
        categoryId: "cat-1",
        amountCents: -240_000,
        occurredOn: `${prevMonth1}-15`,
        description: "Despesas mês anterior",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-8",
        userId: seedUserId,
        bankAccountId: "acc-1",
        personId: "per-1",
        categoryId: "cat-5",
        amountCents: 600_000,
        occurredOn: `${prevMonth2}-05`,
        description: "Salário 2 meses atrás",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "ent-9",
        userId: seedUserId,
        bankAccountId: "acc-1",
        personId: "per-2",
        categoryId: "cat-3",
        amountCents: -195_000,
        occurredOn: `${prevMonth2}-18`,
        description: "Transporte 2 meses atrás",
        source: "manual",
        importKey: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    monthlyLimits: [
      {
        id: "goal-1",
        userId: seedUserId,
        type: "monthly_limit",
        name: "Limite Alimentação",
        targetCents: 100_000,
        categoryId: "cat-1",
        personId: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    savingsGoals: [
      {
        id: "goal-2",
        userId: seedUserId,
        type: "savings_goal",
        name: "Reserva de Emergência",
        targetCents: 1_000_000,
        deadlineOn: "2027-12-31",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    contributions: [
      {
        id: "con-1",
        userId: seedUserId,
        goalId: "goal-2",
        amountCents: 350_000,
        contributedOn: `${currentMonth}-06`,
        note: "Aporte mensal (demo)",
        createdAt: nowIso,
      },
    ],
  };
}
