-- Migración: vincular ahorros y préstamos con las cuentas/billeteras.
-- Ejecuta este script en el SQL Editor de Supabase (una sola vez).

alter table if exists savings_movements
  add column if not exists account_id uuid references accounts(id) on delete set null;

alter table if exists savings_movements
  add column if not exists replenish_delta numeric(18, 4) not null default 0;

alter table if exists debts
  add column if not exists source_account_id uuid references accounts(id) on delete set null;

alter table if exists debts
  add column if not exists source_amount numeric(18, 4);
