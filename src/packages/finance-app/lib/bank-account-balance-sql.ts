export const BANK_ACCOUNT_CURRENT_BALANCE_SQL = `(
  bank_accounts.initial_balance_cents + COALESCE(
    (SELECT SUM(entries.amount_cents)
     FROM entries
     WHERE entries.bank_account_id = bank_accounts.id
       AND entries.user_id = bank_accounts.user_id),
    0
  )
)`;
