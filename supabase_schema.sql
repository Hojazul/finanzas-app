-- Esquema SQL para Finanzas App (USDT + Bs.) en Supabase
-- Ejecuta este script en el SQL Editor de tu proyecto en Supabase.

-- 1. Cuentas / Billeteras (Binance, Banco Bs., Efectivo, etc.)
create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  name text not null,
  currency text not null check (currency in ('USDT', 'VES', 'USD_BCV')),
  balance numeric(18, 4) not null default 0,
  created_at timestamptz not null default now()
);

-- 2. Categorías personalizables (Ingresos y Gastos)
create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  name text not null,
  type text not null check (type in ('income', 'expense')),
  color text default '#10b981',
  created_at timestamptz not null default now()
);

-- 3. Movimientos (Ingresos, Gastos y Cambios USDT <-> Bs.)
create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  type text not null check (type in ('income', 'expense', 'exchange')),
  amount numeric(18, 4) not null,
  currency text not null check (currency in ('USDT', 'VES', 'USD_BCV')),
  rate_used numeric(18, 4) not null default 1,
  amount_usdt numeric(18, 4) not null,
  account_id uuid references accounts(id) on delete set null,
  target_account_id uuid references accounts(id) on delete set null,
  target_amount numeric(18, 4),
  category_id uuid references categories(id) on delete set null,
  frequency text not null default 'once' check (frequency in ('once', 'daily', 'weekly', 'biweekly', 'monthly')),
  date date not null default current_date,
  note text default '',
  created_at timestamptz not null default now()
);

-- 4. Deudas y Préstamos dados (en USDT, $ BCV o VES)
create table if not exists debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  direction text not null default 'payable' check (direction in ('payable', 'receivable')),
  creditor text not null,
  description text not null,
  total_amount numeric(18, 4) not null,
  paid_amount numeric(18, 4) not null default 0,
  currency text not null check (currency in ('USDT', 'VES', 'USD_BCV')),
  due_date date,
  status text not null default 'pending' check (status in ('pending', 'partial', 'paid')),
  created_at timestamptz not null default now()
);

-- 5. Historial de Pagos / Abonos de Deudas
create table if not exists debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  debt_id uuid references debts(id) on delete cascade not null,
  amount numeric(18, 4) not null,
  currency text not null check (currency in ('USDT', 'VES', 'USD_BCV')),
  rate_used numeric(18, 4) not null default 1,
  amount_in_debt_currency numeric(18, 4) not null,
  account_id uuid references accounts(id) on delete set null,
  paid_at date not null default current_date,
  note text default '',
  created_at timestamptz not null default now()
);

-- 6. Ahorros y Metas
create table if not exists savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  name text not null,
  kind text not null default 'fund' check (kind in ('goal', 'fund')),
  target_amount numeric(18, 4),
  current_amount numeric(18, 4) not null default 0,
  to_replenish numeric(18, 4) not null default 0,
  currency text not null default 'USDT' check (currency in ('USDT', 'VES')),
  created_at timestamptz not null default now()
);

-- 7. Movimientos de Ahorros (Aportes y Retiros)
create table if not exists savings_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  goal_id uuid references savings_goals(id) on delete cascade not null,
  type text not null check (type in ('deposit', 'withdraw')),
  amount numeric(18, 4) not null,
  mark_replenish boolean not null default false,
  note text default '',
  date date not null default current_date,
  created_at timestamptz not null default now()
);

-- Habilitar Row Level Security (RLS) para que cada usuario vea solo sus propios datos
alter table accounts enable row level security;
alter table categories enable row level security;
alter table transactions enable row level security;
alter table debts enable row level security;
alter table debt_payments enable row level security;
alter table savings_goals enable row level security;
alter table savings_movements enable row level security;

-- Políticas de seguridad (solo el dueño del registro puede leer/escribir)
drop policy if exists "Owner access accounts" on accounts;
create policy "Owner access accounts" on accounts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owner access categories" on categories;
create policy "Owner access categories" on categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owner access transactions" on transactions;
create policy "Owner access transactions" on transactions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owner access debts" on debts;
create policy "Owner access debts" on debts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owner access debt_payments" on debt_payments;
create policy "Owner access debt_payments" on debt_payments for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owner access savings_goals" on savings_goals;
create policy "Owner access savings_goals" on savings_goals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owner access savings_movements" on savings_movements;
create policy "Owner access savings_movements" on savings_movements for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Permisos de acceso para usuarios autenticados (las políticas RLS filtran por user_id)
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
