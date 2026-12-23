import type { BankAccount } from "../packages/finance-app";

export function formatBankAccountLabel(account: BankAccount): string {
  return account.archivedAt ? `${account.name} (Arquivada)` : account.name;
}
