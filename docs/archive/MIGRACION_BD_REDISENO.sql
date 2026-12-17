-- ============================================================================
-- MIGRACIÓN BD REDISEÑO FINANZAS APP
-- ============================================================================
-- Objetivo:
--   * Libro único: movements + movement_legs
--   * Saldos derivados (sin balance/paid_amount/current_amount mutables)
--   * Comisiones y métodos de pago explícitos (payment_methods)
--   * RPCs atómicas para todas las operaciones financieras
--   * Migración automática de datos existentes a _backup_finanzas
--
-- CÓMO EJECUTAR:
--   1) Hacer backup de Supabase / exportar datos.
--   2) Ejecutar TODO este archivo en el SQL Editor de Supabase como owner
--      (rol postgres del proyecto). Es una transacción única: si algo falla
--      hace rollback completo.
--   3) Ejecutar las consultas de VALIDACIÓN del final.
--   4) Este script es de una sola ejecución. No re-ejecutar sobre la misma BD;
--      si se necesita repetir, restaurar desde backup primero.
--
-- PRERREQUISITOS:
--   * Esquema actual supabase_schema.sql y (si aplica) migración
--     supabase_migration_account_links.sql. El script agrega columnas faltantes
--     con IF NOT EXISTS por seguridad.
--   * Las tablas legacy existentes: accounts, categories, transactions, debts,
--     debt_payments, savings_goals, savings_movements.
-- ============================================================================

begin;

-- ============================================================================
-- 0. ASEGURAR COLUMNAS LEGACY DE VINCULACIÓN (migración anterior)
-- ============================================================================
alter table if exists public.savings_movements
  add column if not exists account_id uuid references public.accounts(id) on delete set null;
alter table if exists public.savings_movements
  add column if not exists replenish_delta numeric(18,4) not null default 0;
alter table if exists public.debts
  add column if not exists source_account_id uuid references public.accounts(id) on delete set null;
alter table if exists public.debts
  add column if not exists source_amount numeric(18,4);

-- ============================================================================
-- 1. BACKUP LÓGICO DE DATOS LEGACY
-- ============================================================================
create schema if not exists _backup_finanzas;

create table _backup_finanzas.accounts as table public.accounts;
create table _backup_finanzas.categories as table public.categories;
create table _backup_finanzas.transactions as table public.transactions;
create table _backup_finanzas.debts as table public.debts;
create table _backup_finanzas.debt_payments as table public.debt_payments;
create table _backup_finanzas.savings_goals as table public.savings_goals;
create table _backup_finanzas.savings_movements as table public.savings_movements;

revoke all on schema _backup_finanzas from public, anon, authenticated;

-- ============================================================================
-- 2. FUNCIONES DE CONVERSIÓN (mismas reglas que formatters.js)
-- ============================================================================
-- p_rate = tasa Bs./USDT (paralelo o la tasa explícita de la operación)
-- p_bcv_rate = tasa Bs./USD_BCV
create or replace function public.fn_convert_currency(
  p_amount numeric,
  p_from text,
  p_to text,
  p_rate numeric,
  p_bcv_rate numeric
) returns numeric
language sql
immutable
as $$
  select case
    when p_amount is null then 0::numeric
    when p_from = p_to then p_amount
    when p_to = 'USDT' then
      case
        when p_from = 'VES' then
          p_amount / nullif(greatest(coalesce(nullif(p_rate,0),1),0.0001),0)
        when p_from = 'USD_BCV' then
          (p_amount * greatest(coalesce(nullif(p_bcv_rate,0), nullif(p_rate,0), 1),0.0001))
          / nullif(greatest(coalesce(nullif(p_rate,0),1),0.0001),0)
        else p_amount
      end
    when p_to = 'VES' then
      case
        when p_from = 'USDT' then
          p_amount * greatest(coalesce(nullif(p_rate,0),1),0.0001)
        when p_from = 'USD_BCV' then
          p_amount * greatest(coalesce(nullif(p_bcv_rate,0), nullif(p_rate,0), 1),0.0001)
        else p_amount
      end
    when p_to = 'USD_BCV' then
      case
        when p_from = 'VES' then
          p_amount / nullif(greatest(coalesce(nullif(p_bcv_rate,0), nullif(p_rate,0), 1),0.0001),0)
        when p_from = 'USDT' then
          (p_amount * greatest(coalesce(nullif(p_rate,0),1),0.0001))
          / nullif(greatest(coalesce(nullif(p_bcv_rate,0), nullif(p_rate,0), 1),0.0001),0)
        else p_amount
      end
    else p_amount
  end::numeric(18,4)
$$;

create or replace function public.fn_to_usdt(
  p_amount numeric,
  p_currency text,
  p_rate numeric,
  p_bcv_rate numeric
) returns numeric
language sql
immutable
as $$
  select public.fn_convert_currency(p_amount, p_currency, 'USDT', p_rate, p_bcv_rate);
$$;

-- ============================================================================
-- 3. NUEVAS TABLAS Y AJUSTES DE ESQUEMA
-- ============================================================================

-- 3.1 Métodos de pago y comisiones
create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'other'
    check (kind in ('binance_pay','binance_wallet','pago_movil','bank_transfer','cash','card','other')),
  currency text check (currency in ('USDT','VES','USD_BCV')), -- null = cualquier moneda
  fee_type text not null default 'none' check (fee_type in ('none','fixed','percent')),
  fee_value numeric(18,4) not null default 0 check (fee_value >= 0),
  min_fee numeric(18,4) not null default 0 check (min_fee >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists payment_methods_user_idx on public.payment_methods(user_id);

-- 3.2 Categorías: marcar categorías de sistema
alter table public.categories
  add column if not exists is_system boolean not null default false;

-- 3.3 Cuentas: saldo inicial + archivo (se conserva balance legacy hasta migrar)
alter table public.accounts
  add column if not exists opening_balance numeric(18,4) not null default 0;
alter table public.accounts
  add column if not exists opening_date date not null default current_date;
alter table public.accounts
  add column if not exists archived_at timestamptz;

-- 3.4 Deudas: archivo + idempotencia (se eliminan columnas derivadas al final)
alter table public.debts
  add column if not exists archived_at timestamptz;
alter table public.debts
  add column if not exists client_id uuid;

-- 3.5 Ahorros/metas: archivo, idempotencia y moneda USD_BCV permitida
alter table public.savings_goals
  add column if not exists archived_at timestamptz;
alter table public.savings_goals
  add column if not exists client_id uuid;
alter table public.savings_goals drop constraint if exists savings_goals_currency_check;
alter table public.savings_goals
  add constraint savings_goals_currency_check check (currency in ('USDT','VES','USD_BCV'));

-- 3.6 Libro único: cabecera de movimientos
create table if not exists public.movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid,
  type text not null check (type in (
    'income','expense','transfer','exchange',
    'debt_borrow','debt_loan','debt_payment','debt_collection',
    'savings_deposit','savings_withdrawal',
    'adjustment_in','adjustment_out'
  )),
  status text not null default 'posted' check (status in ('posted','voided')),
  date date not null default current_date,
  amount numeric(18,4) not null check (amount > 0),
  currency text not null check (currency in ('USDT','VES','USD_BCV')),
  fee_amount numeric(18,4) not null default 0 check (fee_amount >= 0),
  fee_currency text check (fee_currency in ('USDT','VES','USD_BCV')),
  method_id uuid references public.payment_methods(id) on delete set null,
  method_name text not null default '',
  category_id uuid references public.categories(id) on delete set null,
  debt_id uuid references public.debts(id) on delete set null,
  debt_amount numeric(18,4) check (debt_amount is null or debt_amount > 0),
  savings_goal_id uuid references public.savings_goals(id) on delete set null,
  replenish_delta numeric(18,4) not null default 0,
  rate_used numeric(18,4) not null default 1 check (rate_used > 0),
  bcv_rate_used numeric(18,4) not null default 1 check (bcv_rate_used > 0),
  amount_usdt numeric(18,4) not null default 0,
  fee_usdt numeric(18,4) not null default 0,
  note text not null default '',
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now(),
  constraint movements_client_id_unique unique (user_id, client_id)
);

create index if not exists movements_user_date_idx on public.movements(user_id, date desc, created_at desc);
create index if not exists movements_debt_idx on public.movements(debt_id);
create index if not exists movements_goal_idx on public.movements(savings_goal_id);
create index if not exists movements_category_idx on public.movements(category_id);
create index if not exists movements_method_idx on public.movements(method_id);
create index if not exists movements_status_idx on public.movements(status);

-- 3.7 Libro único: patas (delta sobre cuenta o meta)
create table if not exists public.movement_legs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  movement_id uuid not null references public.movements(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete restrict,
  savings_goal_id uuid references public.savings_goals(id) on delete restrict,
  delta numeric(18,4) not null,
  currency text not null check (currency in ('USDT','VES','USD_BCV')),
  delta_usdt numeric(18,4) not null default 0,
  created_at timestamptz not null default now(),
  constraint movement_legs_one_owner check (
    (account_id is not null and savings_goal_id is null)
    or (account_id is null and savings_goal_id is not null)
  )
);
create index if not exists movement_legs_movement_idx on public.movement_legs(movement_id);
create index if not exists movement_legs_account_idx on public.movement_legs(account_id);
create index if not exists movement_legs_goal_idx on public.movement_legs(savings_goal_id);
create index if not exists movement_legs_user_idx on public.movement_legs(user_id);

-- Índices de idempotencia para deudas y metas
create unique index if not exists debts_user_client_uidx
  on public.debts(user_id, client_id) where client_id is not null;
create unique index if not exists savings_goals_user_client_uidx
  on public.savings_goals(user_id, client_id) where client_id is not null;

-- ============================================================================
-- 4. SEED DE DATOS POR USUARIO (métodos, categorías, cuentas iniciales)
-- ============================================================================
create or replace function public.fn_seed_user_data(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.accounts where user_id = p_user) then
    insert into public.accounts (user_id, name, currency, opening_balance, opening_date)
    values
      (p_user, 'Binance (USDT)', 'USDT', 0, current_date),
      (p_user, 'Banco / Pago Móvil (Bs.)', 'VES', 0, current_date);
  end if;

  if not exists (select 1 from public.categories where user_id = p_user) then
    insert into public.categories (user_id, name, type, color) values
      (p_user, 'Salario / Trabajo', 'income', '#10b981'),
      (p_user, 'Freelance / Extra', 'income', '#06b6d4'),
      (p_user, 'Comida y Mercado', 'expense', '#f59e0b'),
      (p_user, 'Transporte', 'expense', '#3b82f6'),
      (p_user, 'Servicios / Internet', 'expense', '#8b5cf6'),
      (p_user, 'Salud', 'expense', '#ef4444'),
      (p_user, 'Gustos / Salidas', 'expense', '#ec4899');
  end if;

  if not exists (
    select 1 from public.categories
    where user_id = p_user and type = 'expense' and name = 'Comisiones y cargos'
  ) then
    insert into public.categories (user_id, name, type, color, is_system)
    values (p_user, 'Comisiones y cargos', 'expense', '#64748b', true);
  end if;

  if not exists (select 1 from public.payment_methods where user_id = p_user) then
    insert into public.payment_methods
      (user_id, name, kind, currency, fee_type, fee_value, min_fee, sort_order)
    values
      (p_user, 'Binance Pay', 'binance_pay', 'USDT', 'none', 0, 0, 10),
      (p_user, 'Billetera Binance', 'binance_wallet', 'USDT', 'fixed', 0.06, 0, 20),
      (p_user, 'Pago Móvil', 'pago_movil', 'VES', 'percent', 0.30, 14, 30),
      (p_user, 'Transferencia bancaria', 'bank_transfer', 'VES', 'none', 0, 0, 40),
      (p_user, 'Efectivo', 'cash', null, 'none', 0, 0, 50);
  end if;
end;
$$;

create or replace function public.fn_on_auth_user_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.fn_seed_user_data(new.id);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.fn_on_auth_user_created();

-- Sembrar data por defecto para usuarios existentes que aún no la tengan
do $$
declare
  u record;
begin
  for u in select id from auth.users loop
    perform public.fn_seed_user_data(u.id);
  end loop;
end $$;

-- ============================================================================
-- 5. MIGRACIÓN DE DATOS LEGACY AL LIBRO NUEVO
-- ============================================================================

-- 5.1 Movimientos legacy (income, expense, exchange)
with src as (
  select
    t.*,
    greatest(coalesce(nullif(t.rate_used,0),1),0.0001) as r,
    case
      when t.type = 'exchange'
        and t.target_amount is not null
        and t.target_account_id is not null
        and ta.id is not null
      then greatest(0, round(
        t.amount - public.fn_convert_currency(
          t.target_amount,
          ta.currency,
          t.currency,
          greatest(coalesce(nullif(t.rate_used,0),1),0.0001),
          greatest(coalesce(nullif(t.rate_used,0),1),0.0001)
        ), 4))
      else 0
    end as calc_fee
  from public.transactions t
  left join public.accounts ta on ta.id = t.target_account_id
)
insert into public.movements (
  id, user_id, type, status, date, amount, currency,
  fee_amount, fee_currency, method_name, category_id,
  rate_used, bcv_rate_used, amount_usdt, fee_usdt, note, created_at
)
select
  src.id,
  src.user_id,
  src.type,
  'posted',
  coalesce(src.date, current_date),
  greatest(coalesce(src.amount,0), 0.0001),
  src.currency,
  src.calc_fee,
  case when src.calc_fee > 0 then src.currency else null end,
  'Legado',
  src.category_id,
  src.r,
  src.r,
  coalesce(src.amount_usdt, public.fn_to_usdt(greatest(coalesce(src.amount,0),0.0001), src.currency, src.r, src.r)),
  public.fn_to_usdt(src.calc_fee, src.currency, src.r, src.r),
  coalesce(src.note, ''),
  coalesce(src.created_at, now())
from src;

-- Patas de income/expense migrados (si tenían cuenta)
insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
select
  t.user_id,
  t.id,
  t.account_id,
  case when t.type = 'income' then 1 else -1 end * cv.amt,
  a.currency,
  case when t.type = 'income' then 1 else -1 end
    * coalesce(t.amount_usdt, public.fn_to_usdt(cv.amt, a.currency, rr.r, rr.r))
from public.transactions t
join public.accounts a on a.id = t.account_id
cross join lateral (select greatest(coalesce(nullif(t.rate_used,0),1),0.0001) as r) rr
cross join lateral (
  select public.fn_convert_currency(t.amount, t.currency, a.currency, rr.r, rr.r) as amt
) cv
where t.type in ('income','expense');

-- Patas de exchange migrado: origen
insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
select
  t.user_id,
  t.id,
  t.account_id,
  -greatest(coalesce(t.amount,0), 0.0001),
  a.currency,
  -coalesce(t.amount_usdt, public.fn_to_usdt(greatest(coalesce(t.amount,0),0.0001), a.currency, rr.r, rr.r))
from public.transactions t
join public.accounts a on a.id = t.account_id
cross join lateral (select greatest(coalesce(nullif(t.rate_used,0),1),0.0001) as r) rr
where t.type = 'exchange';

-- Patas de exchange migrado: destino
insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
select
  t.user_id,
  t.id,
  t.target_account_id,
  t.target_amount,
  ta.currency,
  public.fn_to_usdt(t.target_amount, ta.currency, rr.r, rr.r)
from public.transactions t
join public.accounts ta on ta.id = t.target_account_id
cross join lateral (select greatest(coalesce(nullif(t.rate_used,0),1),0.0001) as r) rr
where t.type = 'exchange'
  and t.target_account_id is not null
  and t.target_amount is not null
  and t.target_amount > 0;

-- 5.2 Pagos/cobros de deudas legacy -> debt_payment / debt_collection
with src as (
  select
    p.*,
    d.direction,
    greatest(coalesce(nullif(p.rate_used,0),1),0.0001) as r,
    case when d.direction = 'receivable' then 'debt_collection' else 'debt_payment' end as mov_type
  from public.debt_payments p
  join public.debts d on d.id = p.debt_id
)
insert into public.movements (
  id, user_id, type, status, date, amount, currency,
  fee_amount, fee_currency, method_name, debt_id, debt_amount,
  rate_used, bcv_rate_used, amount_usdt, fee_usdt, note, created_at
)
select
  src.id,
  src.user_id,
  src.mov_type,
  'posted',
  coalesce(src.paid_at, current_date),
  greatest(coalesce(src.amount,0), 0.0001),
  src.currency,
  0,
  null,
  'Legado',
  src.debt_id,
  src.amount_in_debt_currency,
  src.r,
  src.r,
  case when src.currency = 'USD_BCV' then 0
       else public.fn_to_usdt(greatest(coalesce(src.amount,0),0.0001), src.currency, src.r, src.r) end,
  0,
  coalesce(src.note, ''),
  coalesce(src.created_at, now())
from src;

insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
select
  p.user_id,
  p.id,
  p.account_id,
  case when d.direction = 'receivable' then 1 else -1 end * cv.amt,
  a.currency,
  case when d.direction = 'receivable' then 1 else -1 end
    * coalesce(
        (select nullif(m.amount_usdt,0) from public.movements m where m.id = p.id),
        public.fn_to_usdt(cv.amt, a.currency, rr.r, rr.r)
      )
from public.debt_payments p
join public.debts d on d.id = p.debt_id
join public.accounts a on a.id = p.account_id
cross join lateral (select greatest(coalesce(nullif(p.rate_used,0),1),0.0001) as r) rr
cross join lateral (
  select public.fn_convert_currency(p.amount, p.currency, a.currency, rr.r, rr.r) as amt
) cv;

-- 5.3 Préstamos otorgados legacy con salida de cuenta -> debt_loan
insert into public.movements (
  id, user_id, type, status, date, amount, currency,
  fee_amount, fee_currency, method_name, debt_id, debt_amount,
  rate_used, bcv_rate_used, amount_usdt, fee_usdt, note, created_at
)
select
  gen_random_uuid(),
  d.user_id,
  'debt_loan',
  'posted',
  coalesce(d.created_at::date, current_date),
  d.source_amount,
  a.currency,
  0,
  null,
  'Legado',
  d.id,
  null,
  1,
  1,
  case when a.currency = 'USDT' then d.source_amount else 0 end,
  0,
  'Préstamo migrado',
  coalesce(d.created_at, now())
from public.debts d
join public.accounts a on a.id = d.source_account_id
where d.direction = 'receivable'
  and d.source_account_id is not null
  and coalesce(d.source_amount,0) > 0.0001;

insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
select
  m.user_id,
  m.id,
  d.source_account_id,
  -d.source_amount,
  a.currency,
  case when a.currency = 'USDT' then -d.source_amount else 0 end
from public.movements m
join public.debts d on d.id = m.debt_id
join public.accounts a on a.id = d.source_account_id
where m.type = 'debt_loan'
  and m.method_name = 'Legado';

-- 5.4 Conciliación de deudas: si paid_amount legacy no coincide con pagos migrados
with paid as (
  select
    d.id,
    d.user_id,
    d.direction,
    d.currency,
    d.paid_amount,
    d.created_at,
    coalesce((
      select sum(m.debt_amount)
      from public.movements m
      where m.debt_id = d.id
        and m.type in ('debt_payment','debt_collection')
        and m.status = 'posted'
    ),0) as derived
  from public.debts d
)
insert into public.movements (
  id, user_id, type, status, date, amount, currency,
  fee_amount, fee_currency, method_name, debt_id, debt_amount,
  rate_used, bcv_rate_used, amount_usdt, fee_usdt, note, created_at
)
select
  gen_random_uuid(),
  paid.user_id,
  case when paid.direction = 'receivable' then 'debt_collection' else 'debt_payment' end,
  'posted',
  coalesce(paid.created_at::date, current_date),
  round(paid.paid_amount - paid.derived, 4),
  paid.currency,
  0,
  null,
  'Migración',
  paid.id,
  round(paid.paid_amount - paid.derived, 4),
  1,
  1,
  0,
  0,
  'Saldo pagado migrado sin detalle',
  now()
from paid
where paid.paid_amount > paid.derived + 0.005;

-- 5.5 Movimientos de ahorros legacy -> savings_deposit / savings_withdrawal
insert into public.movements (
  id, user_id, type, status, date, amount, currency,
  fee_amount, fee_currency, method_name, savings_goal_id, replenish_delta,
  rate_used, bcv_rate_used, amount_usdt, fee_usdt, note, created_at
)
select
  m.id,
  m.user_id,
  case m.type when 'deposit' then 'savings_deposit' else 'savings_withdrawal' end,
  'posted',
  coalesce(m.date, current_date),
  greatest(coalesce(m.amount,0), 0.0001),
  g.currency,
  0,
  null,
  'Legado',
  m.goal_id,
  case
    when m.type = 'withdraw' and m.mark_replenish and coalesce(m.replenish_delta,0) = 0 then m.amount
    else coalesce(m.replenish_delta,0)
  end,
  1,
  1,
  case when g.currency = 'USDT' then greatest(coalesce(m.amount,0), 0.0001) else 0 end,
  0,
  coalesce(m.note, ''),
  coalesce(m.created_at, now())
from public.savings_movements m
join public.savings_goals g on g.id = m.goal_id;

-- Patas a la meta (siempre)
insert into public.movement_legs (user_id, movement_id, savings_goal_id, delta, currency, delta_usdt)
select
  m.user_id,
  m.id,
  m.goal_id,
  case when m.type = 'deposit' then m.amount else -m.amount end,
  g.currency,
  case when m.type = 'deposit' then 1 else -1 end
    * case when g.currency = 'USDT' then m.amount else 0 end
from public.savings_movements m
join public.savings_goals g on g.id = m.goal_id;

-- Patas a la cuenta de origen/destino (si existía)
insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
select
  m.user_id,
  m.id,
  m.account_id,
  case when m.type = 'deposit' then -m.amount else m.amount end,
  a.currency,
  case when m.type = 'deposit' then -1 else 1 end
    * case when a.currency = 'USDT' then m.amount else 0 end
from public.savings_movements m
join public.accounts a on a.id = m.account_id;

-- Conciliación de saldos de metas si current_amount legacy no coincide con patas
do $$
declare
  g record;
  v_derived numeric;
  v_diff numeric;
  v_new_id uuid;
  v_mov_type text;
begin
  for g in select * from public.savings_goals loop
    select coalesce(sum(l.delta),0)
    into v_derived
    from public.movement_legs l
    join public.movements m on m.id = l.movement_id
    where l.savings_goal_id = g.id
      and l.user_id = g.user_id
      and m.status = 'posted';

    v_diff := round(coalesce(g.current_amount,0) - v_derived, 4);

    if abs(v_diff) > 0.005 then
      v_new_id := gen_random_uuid();
      v_mov_type := case when v_diff > 0 then 'savings_deposit' else 'savings_withdrawal' end;

      insert into public.movements (
        id, user_id, type, status, date, amount, currency,
        fee_amount, fee_currency, method_name, savings_goal_id, replenish_delta,
        rate_used, bcv_rate_used, amount_usdt, fee_usdt, note, created_at
      ) values (
        v_new_id, g.user_id, v_mov_type, 'posted', current_date,
        abs(v_diff), g.currency,
        0, null, 'Migración', g.id, 0,
        1, 1,
        case when g.currency = 'USDT' then abs(v_diff) else 0 end,
        0,
        'Conciliación de saldo migrado',
        now()
      );

      insert into public.movement_legs (user_id, movement_id, savings_goal_id, delta, currency, delta_usdt)
      values (
        g.user_id, v_new_id, g.id, v_diff, g.currency,
        case when g.currency = 'USDT' then v_diff else 0 end
      );
    end if;
  end loop;
end $$;

-- 5.6 Calcular opening_balance de cada cuenta para que el saldo derivado
--     coincida exactamente con el saldo legacy actual.
update public.accounts a
set opening_balance = round(
      coalesce(a.balance,0) - coalesce((
        select sum(l.delta)
        from public.movement_legs l
        join public.movements m on m.id = l.movement_id
        where l.account_id = a.id
          and l.user_id = a.user_id
          and m.status = 'posted'
      ),0),
      4
    ),
    opening_date = coalesce(a.created_at::date, current_date);

-- ============================================================================
-- 6. ELIMINAR ESTRUCTURA LEGACY (datos preservados en _backup_finanzas)
-- ============================================================================
drop table if exists public.debt_payments;
drop table if exists public.savings_movements;
drop table if exists public.transactions;

alter table public.accounts drop column if exists balance;
alter table public.debts
  drop column if exists paid_amount,
  drop column if exists status,
  drop column if exists source_account_id,
  drop column if exists source_amount;
alter table public.savings_goals
  drop column if exists current_amount,
  drop column if exists to_replenish;

-- ============================================================================
-- 7. FUNCIONES DERIVADAS (helpers internos)
-- ============================================================================
create or replace function public.fn_account_balance(p_account_id uuid, p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(a.opening_balance,0) + coalesce((
    select sum(l.delta)
    from public.movement_legs l
    join public.movements m on m.id = l.movement_id
    where l.account_id = p_account_id
      and l.user_id = p_user_id
      and m.status = 'posted'
  ),0)
  from public.accounts a
  where a.id = p_account_id and a.user_id = p_user_id
$$;

create or replace function public.fn_goal_balance(p_goal_id uuid, p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select sum(l.delta)
    from public.movement_legs l
    join public.movements m on m.id = l.movement_id
    where l.savings_goal_id = p_goal_id
      and l.user_id = p_user_id
      and m.status = 'posted'
  ),0)
$$;

create or replace function public.fn_goal_pending(p_goal_id uuid, p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select greatest(0, coalesce((
    select sum(m.replenish_delta)
    from public.movements m
    where m.savings_goal_id = p_goal_id
      and m.user_id = p_user_id
      and m.status = 'posted'
  ),0))
$$;

create or replace function public.fn_debt_paid(p_debt_id uuid, p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select sum(m.debt_amount)
    from public.movements m
    where m.debt_id = p_debt_id
      and m.user_id = p_user_id
      and m.status = 'posted'
      and m.type in ('debt_payment','debt_collection')
  ),0)
$$;

-- ============================================================================
-- 8. RPCs DE ESCRITURA
-- ============================================================================

-- 8.1 Cuentas
create or replace function public.rpc_create_account(
  p_name text,
  p_currency text,
  p_opening_balance numeric default 0,
  p_opening_date date default current_date
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_acc public.accounts;
begin
  if v_user is null then raise exception 'No autenticado'; end if;
  if nullif(trim(coalesce(p_name,'')),'') is null then raise exception 'El nombre de la cuenta es requerido'; end if;
  if p_currency is null or p_currency not in ('USDT','VES','USD_BCV') then raise exception 'Moneda inválida'; end if;

  insert into public.accounts (user_id, name, currency, opening_balance, opening_date)
  values (v_user, trim(p_name), p_currency, coalesce(p_opening_balance,0), coalesce(p_opening_date, current_date))
  returning * into v_acc;

  return to_jsonb(v_acc);
end;
$$;

create or replace function public.rpc_update_account(
  p_account_id uuid,
  p_name text default null,
  p_archived boolean default null,
  p_opening_balance numeric default null,
  p_opening_date date default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_acc public.accounts;
  v_balance numeric;
begin
  if v_user is null then raise exception 'No autenticado'; end if;

  select * into v_acc
  from public.accounts
  where id = p_account_id and user_id = v_user
  for update;
  if not found then raise exception 'Cuenta no encontrada'; end if;

  if p_name is not null then
    if nullif(trim(p_name),'') is null then raise exception 'El nombre no puede estar vacío'; end if;
    v_acc.name := trim(p_name);
  end if;

  if p_opening_balance is not null or p_opening_date is not null then
    if exists (
      select 1 from public.movement_legs
      where account_id = p_account_id and user_id = v_user
    ) then
      raise exception 'No se puede editar el saldo inicial: la cuenta ya tiene movimientos. Usa un ajuste de saldo.';
    end if;
    if p_opening_balance is not null then v_acc.opening_balance := p_opening_balance; end if;
    if p_opening_date is not null then v_acc.opening_date := p_opening_date; end if;
  end if;

  if p_archived is not null then
    if p_archived then
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if abs(v_balance) > 0.005 then
        raise exception 'No se puede archivar una cuenta con saldo distinto de cero (%). Transfiere, ajusta o retira el saldo primero.', round(v_balance,2);
      end if;
      v_acc.archived_at := coalesce(v_acc.archived_at, now());
    else
      v_acc.archived_at := null;
    end if;
  end if;

  update public.accounts
  set name = v_acc.name,
      opening_balance = v_acc.opening_balance,
      opening_date = v_acc.opening_date,
      archived_at = v_acc.archived_at
  where id = v_acc.id and user_id = v_user
  returning * into v_acc;

  return to_jsonb(v_acc);
end;
$$;

create or replace function public.rpc_delete_account(p_account_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'No autenticado'; end if;

  if exists (
    select 1 from public.movement_legs
    where account_id = p_account_id and user_id = v_user
  ) then
    raise exception 'La cuenta tiene movimientos asociados; archívala en lugar de eliminarla.';
  end if;

  delete from public.accounts
  where id = p_account_id and user_id = v_user;
  if not found then raise exception 'Cuenta no encontrada'; end if;

  return jsonb_build_object('deleted', true);
end;
$$;

-- 8.2 Crear movimiento (núcleo del sistema)
create or replace function public.rpc_create_movement(
  p_type text,
  p_date date,
  p_amount numeric,
  p_currency text,
  p_account_id uuid default null,
  p_target_account_id uuid default null,
  p_savings_goal_id uuid default null,
  p_debt_id uuid default null,
  p_category_id uuid default null,
  p_method_id uuid default null,
  p_fee_amount numeric default 0,
  p_fee_currency text default null,
  p_rate_used numeric default 1,
  p_bcv_rate_used numeric default null,
  p_note text default '',
  p_replenish boolean default false,
  p_client_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_date date;
  v_mov public.movements;
  v_existing public.movements;
  v_acc public.accounts;
  v_tgt public.accounts;
  v_goal public.savings_goals;
  v_debt public.debts;
  v_method public.payment_methods;
  v_rate numeric;
  v_bcv numeric;
  v_fee numeric := greatest(coalesce(p_fee_amount,0),0);
  v_fee_cur text;
  v_amount numeric := p_amount;
  v_amount_usdt numeric;
  v_fee_usdt numeric;
  v_debt_amount numeric := null;
  v_replenish_delta numeric := 0;
  v_has_acc_leg boolean := false;
  v_acc_id uuid;
  v_acc_delta numeric := 0;
  v_acc_cur text;
  v_has_tgt_leg boolean := false;
  v_tgt_id uuid;
  v_tgt_delta numeric := 0;
  v_tgt_cur text;
  v_has_goal_leg boolean := false;
  v_goal_delta numeric := 0;
  v_goal_cur text;
  v_balance numeric;
  v_remaining numeric;
  v_net numeric;
  v_converted numeric;
  v_method_name text := '';
begin
  if v_user is null then raise exception 'No autenticado'; end if;
  if p_type is null or p_type not in (
    'income','expense','transfer','exchange',
    'debt_borrow','debt_loan','debt_payment','debt_collection',
    'savings_deposit','savings_withdrawal',
    'adjustment_in','adjustment_out'
  ) then
    raise exception 'Tipo de movimiento inválido';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'El monto debe ser mayor que cero'; end if;
  if p_currency is null or p_currency not in ('USDT','VES','USD_BCV') then raise exception 'Moneda inválida'; end if;
  if p_fee_amount is not null and p_fee_amount < 0 then raise exception 'La comisión no puede ser negativa'; end if;
  if p_fee_currency is not null and p_fee_currency not in ('USDT','VES','USD_BCV') then raise exception 'Moneda de comisión inválida'; end if;

  -- Los ingresos (pagos recibidos, nómina, etc.) nunca generan comisión.
  if p_type = 'income' then
    v_fee := 0;
  end if;

  v_date := coalesce(p_date, current_date);
  v_rate := case when p_rate_used is null or p_rate_used <= 0 then 1 else p_rate_used end;
  v_bcv := case when p_bcv_rate_used is null or p_bcv_rate_used <= 0 then v_rate else p_bcv_rate_used end;

  -- Idempotencia
  if p_client_id is not null then
    select * into v_existing
    from public.movements
    where user_id = v_user and client_id = p_client_id;
    if found then
      return jsonb_build_object(
        'movement', to_jsonb(v_existing),
        'legs', coalesce((
          select jsonb_agg(to_jsonb(l)) from public.movement_legs l where l.movement_id = v_existing.id
        ), '[]'::jsonb)
      );
    end if;
  end if;

  -- Bloqueo ordenado de cuentas implicadas (evita carreras)
  perform 1
  from public.accounts
  where user_id = v_user
    and id in (p_account_id, p_target_account_id)
  order by id
  for update;

  if p_method_id is not null then
    select * into v_method
    from public.payment_methods
    where id = p_method_id and user_id = v_user;
    if not found then raise exception 'Método de pago no encontrado'; end if;
    v_method_name := v_method.name;
  end if;

  if p_category_id is not null then
    perform 1 from public.categories where id = p_category_id and user_id = v_user;
    if not found then raise exception 'Categoría no encontrada'; end if;
  end if;

  if p_account_id is not null then
    select * into v_acc
    from public.accounts
    where id = p_account_id and user_id = v_user;
    if not found then raise exception 'Cuenta no encontrada'; end if;
    if v_acc.archived_at is not null then raise exception 'La cuenta % está archivada', v_acc.name; end if;
  end if;

  if p_target_account_id is not null then
    select * into v_tgt
    from public.accounts
    where id = p_target_account_id and user_id = v_user;
    if not found then raise exception 'Cuenta destino no encontrada'; end if;
    if v_tgt.archived_at is not null then raise exception 'La cuenta destino % está archivada', v_tgt.name; end if;
  end if;

  if p_savings_goal_id is not null then
    select * into v_goal
    from public.savings_goals
    where id = p_savings_goal_id and user_id = v_user
    for update;
    if not found then raise exception 'Apartado de ahorro no encontrado'; end if;
  end if;

  if p_debt_id is not null then
    select * into v_debt
    from public.debts
    where id = p_debt_id and user_id = v_user
    for update;
    if not found then raise exception 'Deuda no encontrada'; end if;
  end if;

  case p_type
    when 'income' then
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda del ingreso debe coincidir con la moneda de la cuenta';
      end if;
      if v_fee >= v_amount then raise exception 'La comisión debe ser menor que el monto'; end if;
      v_fee_cur := v_acc.currency;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := v_amount - v_fee;
      v_acc_cur := v_acc.currency;

    when 'expense' then
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda del gasto debe coincidir con la moneda de la cuenta';
      end if;
      v_fee_cur := v_acc.currency;
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if v_balance + 0.0001 < v_amount + v_fee then
        raise exception 'Saldo insuficiente en % (disponible %, requerido %)',
          v_acc.name, round(v_balance,2), round(v_amount + v_fee,2);
      end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := -(v_amount + v_fee);
      v_acc_cur := v_acc.currency;

    when 'transfer' then
      if v_acc.id is null or v_tgt.id is null then
        raise exception 'Selecciona cuenta origen y cuenta destino';
      end if;
      if v_acc.id = v_tgt.id then raise exception 'Las cuentas deben ser distintas'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda debe coincidir con la cuenta origen';
      end if;
      if v_tgt.currency <> v_acc.currency then
        raise exception 'Para monedas distintas usa un cambio';
      end if;
      if v_fee >= v_amount then raise exception 'La comisión debe ser menor que el monto'; end if;
      v_fee_cur := v_acc.currency;
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if v_balance + 0.0001 < v_amount then
        raise exception 'Saldo insuficiente en % (disponible %)', v_acc.name, round(v_balance,2);
      end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := -v_amount;
      v_acc_cur := v_acc.currency;
      v_has_tgt_leg := true;
      v_tgt_id := v_tgt.id;
      v_tgt_delta := v_amount - v_fee;
      v_tgt_cur := v_tgt.currency;

    when 'exchange' then
      if v_acc.id is null or v_tgt.id is null then
        raise exception 'Selecciona cuenta origen y cuenta destino';
      end if;
      if v_acc.id = v_tgt.id then raise exception 'Las cuentas deben ser distintas'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda debe coincidir con la cuenta origen';
      end if;
      if v_tgt.currency = v_acc.currency then
        raise exception 'Para la misma moneda usa una transferencia';
      end if;
      if v_fee >= v_amount then raise exception 'La comisión debe ser menor que el monto'; end if;
      v_fee_cur := v_acc.currency;
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if v_balance + 0.0001 < v_amount then
        raise exception 'Saldo insuficiente en % (disponible %)', v_acc.name, round(v_balance,2);
      end if;
      v_net := v_amount - v_fee;
      v_converted := public.fn_convert_currency(v_net, v_acc.currency, v_tgt.currency, v_rate, v_bcv);
      if v_converted <= 0 then raise exception 'El monto convertido debe ser mayor que cero'; end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := -v_amount;
      v_acc_cur := v_acc.currency;
      v_has_tgt_leg := true;
      v_tgt_id := v_tgt.id;
      v_tgt_delta := v_converted;
      v_tgt_cur := v_tgt.currency;

    when 'debt_borrow' then
      if v_debt.id is null then raise exception 'Deuda requerida'; end if;
      if v_debt.direction <> 'payable' then
        raise exception 'Solo se puede registrar desembolso en deudas por pagar';
      end if;
      if v_debt.archived_at is not null then raise exception 'La deuda está archivada'; end if;
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda debe coincidir con la cuenta';
      end if;
      if v_fee >= v_amount then raise exception 'La comisión debe ser menor que el monto'; end if;
      v_fee_cur := v_acc.currency;
      v_debt_amount := public.fn_convert_currency(v_amount, v_acc.currency, v_debt.currency, v_rate, v_bcv);
      if coalesce(v_debt_amount,0) <= 0 then raise exception 'Conversión inválida para la deuda'; end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := v_amount - v_fee;
      v_acc_cur := v_acc.currency;

    when 'debt_loan' then
      if v_debt.id is null then raise exception 'Deuda requerida'; end if;
      if v_debt.direction <> 'receivable' then
        raise exception 'Solo se puede registrar préstamo en deudas por cobrar';
      end if;
      if v_debt.archived_at is not null then raise exception 'La deuda está archivada'; end if;
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda debe coincidir con la cuenta';
      end if;
      v_fee_cur := v_acc.currency;
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if v_balance + 0.0001 < v_amount + v_fee then
        raise exception 'Saldo insuficiente en % (disponible %, requerido %)',
          v_acc.name, round(v_balance,2), round(v_amount + v_fee,2);
      end if;
      v_debt_amount := public.fn_convert_currency(v_amount, v_acc.currency, v_debt.currency, v_rate, v_bcv);
      if coalesce(v_debt_amount,0) <= 0 then raise exception 'Conversión inválida para la deuda'; end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := -(v_amount + v_fee);
      v_acc_cur := v_acc.currency;

    when 'debt_payment' then
      if v_debt.id is null then raise exception 'Deuda requerida'; end if;
      if v_debt.direction <> 'payable' then
        raise exception 'Esta deuda es por cobrar; usa Registrar cobro';
      end if;
      if v_debt.archived_at is not null then raise exception 'La deuda está archivada'; end if;
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda debe coincidir con la cuenta';
      end if;
      v_fee_cur := v_acc.currency;
      v_debt_amount := public.fn_convert_currency(v_amount, v_acc.currency, v_debt.currency, v_rate, v_bcv);
      if coalesce(v_debt_amount,0) <= 0 then raise exception 'Conversión inválida para la deuda'; end if;
      v_remaining := greatest(0, v_debt.total_amount - public.fn_debt_paid(v_debt.id, v_user));
      if v_debt_amount > v_remaining + 0.005 then
        raise exception 'El abono supera lo que resta por pagar (restante %)',
          round(v_remaining,2);
      end if;
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if v_balance + 0.0001 < v_amount + v_fee then
        raise exception 'Saldo insuficiente en % (disponible %, requerido %)',
          v_acc.name, round(v_balance,2), round(v_amount + v_fee,2);
      end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := -(v_amount + v_fee);
      v_acc_cur := v_acc.currency;

    when 'debt_collection' then
      if v_debt.id is null then raise exception 'Deuda requerida'; end if;
      if v_debt.direction <> 'receivable' then
        raise exception 'Esta deuda es por pagar; usa Registrar abono';
      end if;
      if v_debt.archived_at is not null then raise exception 'La deuda está archivada'; end if;
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda debe coincidir con la cuenta';
      end if;
      if v_fee >= v_amount then raise exception 'La comisión debe ser menor que el monto cobrado'; end if;
      v_fee_cur := v_acc.currency;
      v_debt_amount := public.fn_convert_currency(v_amount, v_acc.currency, v_debt.currency, v_rate, v_bcv);
      if coalesce(v_debt_amount,0) <= 0 then raise exception 'Conversión inválida para la deuda'; end if;
      v_remaining := greatest(0, v_debt.total_amount - public.fn_debt_paid(v_debt.id, v_user));
      if v_debt_amount > v_remaining + 0.005 then
        raise exception 'El cobro supera lo que resta por cobrar (restante %)', round(v_remaining,2);
      end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := v_amount - v_fee;
      v_acc_cur := v_acc.currency;

    when 'savings_deposit' then
      if v_goal.id is null then raise exception 'Apartado de ahorro requerido'; end if;
      if v_goal.archived_at is not null then raise exception 'El apartado está archivado'; end if;
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if p_currency <> v_goal.currency then
        raise exception 'La moneda del aporte debe ser la moneda de la meta';
      end if;
      v_fee_cur := v_acc.currency;
      v_converted := public.fn_convert_currency(v_amount, v_goal.currency, v_acc.currency, v_rate, v_bcv);
      if v_converted <= 0 then raise exception 'Conversión inválida'; end if;
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if v_balance + 0.0001 < v_converted + v_fee then
        raise exception 'Saldo insuficiente en % (disponible %, requerido %)',
          v_acc.name, round(v_balance,2), round(v_converted + v_fee,2);
      end if;
      v_replenish_delta := -least(public.fn_goal_pending(v_goal.id, v_user), v_amount);
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := -(v_converted + v_fee);
      v_acc_cur := v_acc.currency;
      v_has_goal_leg := true;
      v_goal_delta := v_amount;
      v_goal_cur := v_goal.currency;

    when 'savings_withdrawal' then
      if v_goal.id is null then raise exception 'Apartado de ahorro requerido'; end if;
      if v_goal.archived_at is not null then raise exception 'El apartado está archivado'; end if;
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if p_currency <> v_goal.currency then
        raise exception 'La moneda del retiro debe ser la moneda de la meta';
      end if;
      v_fee_cur := v_acc.currency;
      if v_amount > public.fn_goal_balance(v_goal.id, v_user) + 0.005 then
        raise exception 'No puedes retirar más de lo ahorrado en el apartado';
      end if;
      v_converted := public.fn_convert_currency(v_amount, v_goal.currency, v_acc.currency, v_rate, v_bcv);
      if v_converted <= v_fee then
        raise exception 'La comisión debe ser menor que el monto del retiro';
      end if;
      v_replenish_delta := case when coalesce(p_replenish,false) then v_amount else 0 end;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := v_converted - v_fee;
      v_acc_cur := v_acc.currency;
      v_has_goal_leg := true;
      v_goal_delta := -v_amount;
      v_goal_cur := v_goal.currency;

    when 'adjustment_in' then
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda del ajuste debe coincidir con la cuenta';
      end if;
      if v_fee <> 0 then raise exception 'Un ajuste no puede tener comisión'; end if;
      if nullif(trim(coalesce(p_note,'')),'') is null then
        raise exception 'El ajuste requiere una nota que explique el motivo';
      end if;
      v_fee_cur := v_acc.currency;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := v_amount;
      v_acc_cur := v_acc.currency;

    when 'adjustment_out' then
      if v_acc.id is null then raise exception 'Selecciona una cuenta'; end if;
      if v_acc.currency <> p_currency then
        raise exception 'La moneda del ajuste debe coincidir con la cuenta';
      end if;
      if v_fee <> 0 then raise exception 'Un ajuste no puede tener comisión'; end if;
      if nullif(trim(coalesce(p_note,'')),'') is null then
        raise exception 'El ajuste requiere una nota que explique el motivo';
      end if;
      v_fee_cur := v_acc.currency;
      v_balance := public.fn_account_balance(v_acc.id, v_user);
      if v_balance + 0.0001 < v_amount then
        raise exception 'Saldo insuficiente en % (disponible %)', v_acc.name, round(v_balance,2);
      end if;
      v_has_acc_leg := true;
      v_acc_id := v_acc.id;
      v_acc_delta := -v_amount;
      v_acc_cur := v_acc.currency;

    else
      raise exception 'Tipo de movimiento inválido';
  end case;

  if p_fee_currency is not null and p_fee_currency <> v_fee_cur then
    raise exception 'La comisión debe ser en moneda %', v_fee_cur;
  end if;

  if v_method.id is not null and v_method.currency is not null and v_method.currency <> v_fee_cur then
    raise exception 'El método % no corresponde a la moneda %', v_method.name, v_fee_cur;
  end if;

  v_amount_usdt := public.fn_to_usdt(v_amount, p_currency, v_rate, v_bcv);
  v_fee_usdt := public.fn_to_usdt(v_fee, v_fee_cur, v_rate, v_bcv);

  insert into public.movements (
    user_id, client_id, type, status, date, amount, currency,
    fee_amount, fee_currency, method_id, method_name, category_id,
    debt_id, debt_amount, savings_goal_id, replenish_delta,
    rate_used, bcv_rate_used, amount_usdt, fee_usdt, note
  ) values (
    v_user, p_client_id, p_type, 'posted', v_date, v_amount, p_currency,
    v_fee, v_fee_cur, p_method_id, v_method_name, p_category_id,
    p_debt_id, v_debt_amount, p_savings_goal_id, v_replenish_delta,
    v_rate, v_bcv, v_amount_usdt, v_fee_usdt, coalesce(p_note,'')
  )
  returning * into v_mov;

  if v_has_acc_leg then
    insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
    values (
      v_user, v_mov.id, v_acc_id, v_acc_delta, v_acc_cur,
      sign(v_acc_delta) * public.fn_to_usdt(abs(v_acc_delta), v_acc_cur, v_rate, v_bcv)
    );
  end if;

  if v_has_tgt_leg then
    insert into public.movement_legs (user_id, movement_id, account_id, delta, currency, delta_usdt)
    values (
      v_user, v_mov.id, v_tgt_id, v_tgt_delta, v_tgt_cur,
      sign(v_tgt_delta) * public.fn_to_usdt(abs(v_tgt_delta), v_tgt_cur, v_rate, v_bcv)
    );
  end if;

  if v_has_goal_leg then
    insert into public.movement_legs (user_id, movement_id, savings_goal_id, delta, currency, delta_usdt)
    values (
      v_user, v_mov.id, p_savings_goal_id, v_goal_delta, v_goal_cur,
      sign(v_goal_delta) * public.fn_to_usdt(abs(v_goal_delta), v_goal_cur, v_rate, v_bcv)
    );
  end if;

  return jsonb_build_object(
    'movement', to_jsonb(v_mov),
    'legs', coalesce((
      select jsonb_agg(to_jsonb(l)) from public.movement_legs l where l.movement_id = v_mov.id
    ), '[]'::jsonb)
  );
end;
$$;

-- 8.3 Anular movimiento
create or replace function public.rpc_void_movement(
  p_movement_id uuid,
  p_reason text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_mov public.movements;
  v_leg public.movement_legs;
  v_new_balance numeric;
begin
  if v_user is null then raise exception 'No autenticado'; end if;

  select * into v_mov
  from public.movements
  where id = p_movement_id and user_id = v_user
  for update;
  if not found then raise exception 'Movimiento no encontrado'; end if;
  if v_mov.status = 'voided' then raise exception 'El movimiento ya está anulado'; end if;

  perform 1
  from public.accounts a
  where a.user_id = v_user
    and a.id in (
      select l.account_id from public.movement_legs l
      where l.movement_id = v_mov.id and l.account_id is not null
    )
  order by a.id
  for update;

  perform 1
  from public.savings_goals g
  where g.user_id = v_user
    and g.id in (
      select l.savings_goal_id from public.movement_legs l
      where l.movement_id = v_mov.id and l.savings_goal_id is not null
    )
  order by g.id
  for update;

  if v_mov.debt_id is not null then
    perform 1 from public.debts d
    where d.id = v_mov.debt_id and d.user_id = v_user
    for update;
  end if;

  for v_leg in
    select * from public.movement_legs
    where movement_id = v_mov.id and account_id is not null
  loop
    v_new_balance := public.fn_account_balance(v_leg.account_id, v_user) - v_leg.delta;
    if v_new_balance < -0.0001 then
      raise exception 'No se puede anular: una cuenta quedaría con saldo negativo (%). Ajusta o transfiere primero.', round(v_new_balance,2);
    end if;
  end loop;

  for v_leg in
    select * from public.movement_legs
    where movement_id = v_mov.id and savings_goal_id is not null
  loop
    v_new_balance := public.fn_goal_balance(v_leg.savings_goal_id, v_user) - v_leg.delta;
    if v_new_balance < -0.0001 then
      raise exception 'No se puede anular: un apartado quedaría con saldo negativo (%).', round(v_new_balance,2);
    end if;
  end loop;

  update public.movements
  set status = 'voided',
      voided_at = now(),
      void_reason = coalesce(p_reason,'')
  where id = v_mov.id;

  return jsonb_build_object(
    'movement', (select to_jsonb(m) from public.movements m where m.id = v_mov.id),
    'legs', coalesce((
      select jsonb_agg(to_jsonb(l)) from public.movement_legs l where l.movement_id = v_mov.id
    ), '[]'::jsonb)
  );
end;
$$;

-- 8.4 Deudas
create or replace function public.rpc_create_debt(
  p_direction text,
  p_creditor text,
  p_description text,
  p_total_amount numeric,
  p_currency text,
  p_due_date date default null,
  p_account_id uuid default null,
  p_date date default null,
  p_rate_used numeric default 1,
  p_bcv_rate_used numeric default null,
  p_method_id uuid default null,
  p_fee_amount numeric default 0,
  p_note text default '',
  p_client_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_debt public.debts;
  v_acc public.accounts;
  v_movement jsonb := null;
  v_rate numeric;
  v_bcv numeric;
  v_amount_account numeric;
begin
  if v_user is null then raise exception 'No autenticado'; end if;
  if p_direction is null or p_direction not in ('payable','receivable') then
    raise exception 'Dirección de deuda inválida';
  end if;
  if nullif(trim(coalesce(p_creditor,'')),'') is null then raise exception 'Indica el acreedor o deudor'; end if;
  if p_total_amount is null or p_total_amount <= 0 then raise exception 'El monto total debe ser mayor que cero'; end if;
  if p_currency is null or p_currency not in ('USDT','VES','USD_BCV') then raise exception 'Moneda inválida'; end if;

  v_rate := case when p_rate_used is null or p_rate_used <= 0 then 1 else p_rate_used end;
  v_bcv := case when p_bcv_rate_used is null or p_bcv_rate_used <= 0 then v_rate else p_bcv_rate_used end;

  if p_client_id is not null then
    select * into v_debt
    from public.debts
    where user_id = v_user and client_id = p_client_id;
    if found then return jsonb_build_object('debt', to_jsonb(v_debt)); end if;
  end if;

  insert into public.debts (
    user_id, client_id, direction, creditor, description, total_amount, currency, due_date
  ) values (
    v_user, p_client_id, p_direction, trim(p_creditor),
    coalesce(nullif(trim(coalesce(p_description,'')),''),
      case when p_direction = 'receivable' then 'Préstamo otorgado' else 'Deuda personal' end),
    p_total_amount, p_currency, p_due_date
  ) returning * into v_debt;

  if p_account_id is not null then
    select * into v_acc
    from public.accounts
    where id = p_account_id and user_id = v_user;
    if not found then raise exception 'Cuenta no encontrada'; end if;
    if v_acc.archived_at is not null then raise exception 'La cuenta está archivada'; end if;

    v_amount_account := public.fn_convert_currency(v_debt.total_amount, v_debt.currency, v_acc.currency, v_rate, v_bcv);
    if coalesce(v_amount_account,0) <= 0 then raise exception 'Conversión inválida para la cuenta'; end if;

    v_movement := public.rpc_create_movement(
      p_type => case when p_direction = 'receivable' then 'debt_loan' else 'debt_borrow' end,
      p_date => coalesce(p_date, current_date),
      p_amount => v_amount_account,
      p_currency => v_acc.currency,
      p_account_id => p_account_id,
      p_debt_id => v_debt.id,
      p_method_id => p_method_id,
      p_fee_amount => coalesce(p_fee_amount,0),
      p_fee_currency => null,
      p_rate_used => v_rate,
      p_bcv_rate_used => v_bcv,
      p_note => coalesce(p_note,''),
      p_replenish => false,
      p_client_id => p_client_id
    );
  end if;

  return jsonb_build_object('debt', to_jsonb(v_debt), 'movement', v_movement);
end;
$$;

create or replace function public.rpc_update_debt(
  p_debt_id uuid,
  p_creditor text default null,
  p_description text default null,
  p_total_amount numeric default null,
  p_currency text default null,
  p_due_date date default null,
  p_clear_due boolean default false,
  p_archived boolean default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_debt public.debts;
  v_paid numeric;
begin
  if v_user is null then raise exception 'No autenticado'; end if;

  select * into v_debt
  from public.debts
  where id = p_debt_id and user_id = v_user
  for update;
  if not found then raise exception 'Deuda no encontrada'; end if;

  if p_currency is not null and p_currency <> v_debt.currency then
    if p_currency not in ('USDT','VES','USD_BCV') then raise exception 'Moneda inválida'; end if;
    if exists (select 1 from public.movements where debt_id = v_debt.id and user_id = v_user) then
      raise exception 'No se puede cambiar la moneda de una deuda con movimientos';
    end if;
    v_debt.currency := p_currency;
  end if;

  if p_total_amount is not null then
    if p_total_amount <= 0 then raise exception 'El total debe ser mayor que cero'; end if;
    v_paid := public.fn_debt_paid(v_debt.id, v_user);
    if p_total_amount < v_paid - 0.005 then
      raise exception 'El total no puede ser menor que lo ya pagado (%)', round(v_paid,2);
    end if;
    v_debt.total_amount := p_total_amount;
  end if;

  if p_creditor is not null then
    if nullif(trim(p_creditor),'') is null then raise exception 'El acreedor/deudor no puede estar vacío'; end if;
    v_debt.creditor := trim(p_creditor);
  end if;

  if p_description is not null then
    v_debt.description := trim(p_description);
  end if;

  if p_clear_due then
    v_debt.due_date := null;
  elsif p_due_date is not null then
    v_debt.due_date := p_due_date;
  end if;

  if p_archived is not null then
    if p_archived then
      v_debt.archived_at := coalesce(v_debt.archived_at, now());
    else
      v_debt.archived_at := null;
    end if;
  end if;

  update public.debts
  set creditor = v_debt.creditor,
      description = v_debt.description,
      total_amount = v_debt.total_amount,
      currency = v_debt.currency,
      due_date = v_debt.due_date,
      archived_at = v_debt.archived_at
  where id = v_debt.id and user_id = v_user
  returning * into v_debt;

  return to_jsonb(v_debt);
end;
$$;

create or replace function public.rpc_delete_debt(p_debt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'No autenticado'; end if;

  if exists (
    select 1 from public.movements where debt_id = p_debt_id and user_id = v_user
  ) then
    raise exception 'La deuda tiene movimientos; archívala en lugar de eliminarla.';
  end if;

  delete from public.debts
  where id = p_debt_id and user_id = v_user;
  if not found then raise exception 'Deuda no encontrada'; end if;

  return jsonb_build_object('deleted', true);
end;
$$;

-- 8.5 Ahorros y metas
create or replace function public.rpc_create_savings_goal(
  p_name text,
  p_kind text default 'fund',
  p_target_amount numeric default null,
  p_currency text default 'USDT',
  p_client_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_goal public.savings_goals;
begin
  if v_user is null then raise exception 'No autenticado'; end if;
  if nullif(trim(coalesce(p_name,'')),'') is null then raise exception 'El nombre del apartado es requerido'; end if;
  if p_kind is null or p_kind not in ('fund','goal') then raise exception 'Tipo de apartado inválido'; end if;
  if p_currency is null or p_currency not in ('USDT','VES','USD_BCV') then raise exception 'Moneda inválida'; end if;
  if p_kind = 'goal' and (p_target_amount is null or p_target_amount <= 0) then
    raise exception 'Una meta requiere un monto objetivo mayor que cero';
  end if;

  if p_client_id is not null then
    select * into v_goal
    from public.savings_goals
    where user_id = v_user and client_id = p_client_id;
    if found then return jsonb_build_object('goal', to_jsonb(v_goal)); end if;
  end if;

  insert into public.savings_goals (
    user_id, client_id, name, kind, target_amount, currency
  ) values (
    v_user, p_client_id, trim(p_name), p_kind,
    case when p_kind = 'goal' then p_target_amount else null end,
    p_currency
  ) returning * into v_goal;

  return jsonb_build_object('goal', to_jsonb(v_goal));
end;
$$;

create or replace function public.rpc_update_savings_goal(
  p_goal_id uuid,
  p_name text default null,
  p_kind text default null,
  p_target_amount numeric default null,
  p_currency text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_goal public.savings_goals;
begin
  if v_user is null then raise exception 'No autenticado'; end if;

  select * into v_goal
  from public.savings_goals
  where id = p_goal_id and user_id = v_user
  for update;
  if not found then raise exception 'Apartado no encontrado'; end if;

  if p_currency is not null and p_currency <> v_goal.currency then
    if p_currency not in ('USDT','VES','USD_BCV') then raise exception 'Moneda inválida'; end if;
    if exists (select 1 from public.movement_legs where savings_goal_id = v_goal.id and user_id = v_user) then
      raise exception 'No se puede cambiar la moneda de un apartado con movimientos';
    end if;
    v_goal.currency := p_currency;
  end if;

  if p_name is not null then
    if nullif(trim(p_name),'') is null then raise exception 'El nombre no puede estar vacío'; end if;
    v_goal.name := trim(p_name);
  end if;

  if p_kind is not null then
    if p_kind not in ('fund','goal') then raise exception 'Tipo de apartado inválido'; end if;
    v_goal.kind := p_kind;
  end if;

  if p_target_amount is not null then
    if p_target_amount <= 0 then raise exception 'El objetivo debe ser mayor que cero'; end if;
    v_goal.target_amount := p_target_amount;
  end if;

  if v_goal.kind = 'goal' and (v_goal.target_amount is null or v_goal.target_amount <= 0) then
    raise exception 'Una meta requiere un monto objetivo mayor que cero';
  end if;
  if v_goal.kind = 'fund' then
    v_goal.target_amount := null;
  end if;

  update public.savings_goals
  set name = v_goal.name,
      kind = v_goal.kind,
      target_amount = v_goal.target_amount,
      currency = v_goal.currency
  where id = v_goal.id and user_id = v_user
  returning * into v_goal;

  return jsonb_build_object('goal', to_jsonb(v_goal));
end;
$$;

create or replace function public.rpc_close_savings_goal(
  p_goal_id uuid,
  p_account_id uuid default null,
  p_method_id uuid default null,
  p_fee_amount numeric default 0,
  p_rate_used numeric default 1,
  p_bcv_rate_used numeric default null,
  p_client_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_goal public.savings_goals;
  v_current numeric;
  v_movement jsonb := null;
  v_rate numeric;
  v_bcv numeric;
begin
  if v_user is null then raise exception 'No autenticado'; end if;

  select * into v_goal
  from public.savings_goals
  where id = p_goal_id and user_id = v_user
  for update;
  if not found then raise exception 'Apartado no encontrado'; end if;
  if v_goal.archived_at is not null then raise exception 'El apartado ya está cerrado'; end if;

  v_rate := case when p_rate_used is null or p_rate_used <= 0 then 1 else p_rate_used end;
  v_bcv := case when p_bcv_rate_used is null or p_bcv_rate_used <= 0 then v_rate else p_bcv_rate_used end;

  v_current := public.fn_goal_balance(v_goal.id, v_user);

  if v_current > 0.005 then
    if p_account_id is null then
      raise exception 'Selecciona una cuenta para devolver el saldo del apartado';
    end if;

    v_movement := public.rpc_create_movement(
      p_type => 'savings_withdrawal',
      p_date => current_date,
      p_amount => v_current,
      p_currency => v_goal.currency,
      p_account_id => p_account_id,
      p_savings_goal_id => v_goal.id,
      p_method_id => p_method_id,
      p_fee_amount => coalesce(p_fee_amount,0),
      p_fee_currency => null,
      p_rate_used => v_rate,
      p_bcv_rate_used => v_bcv,
      p_note => 'Cierre de apartado',
      p_replenish => false,
      p_client_id => p_client_id
    );

    update public.savings_goals
    set archived_at = now()
    where id = v_goal.id and user_id = v_user;

    return jsonb_build_object('action', 'archived', 'movement', v_movement);
  end if;

  if exists (
    select 1 from public.movement_legs
    where savings_goal_id = v_goal.id and user_id = v_user
  ) or exists (
    select 1 from public.movements
    where savings_goal_id = v_goal.id and user_id = v_user
  ) then
    update public.savings_goals
    set archived_at = now()
    where id = v_goal.id and user_id = v_user;
    return jsonb_build_object('action', 'archived');
  end if;

  delete from public.savings_goals
  where id = v_goal.id and user_id = v_user;
  return jsonb_build_object('action', 'deleted');
end;
$$;

-- ============================================================================
-- 9. RLS, POLÍTICAS Y PRIVILEGIOS
-- ============================================================================
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.payment_methods enable row level security;
alter table public.debts enable row level security;
alter table public.savings_goals enable row level security;
alter table public.movements enable row level security;
alter table public.movement_legs enable row level security;

-- Tablas de solo lectura para authenticated (escritura solo por RPC security definer)
drop policy if exists "Owner access accounts" on public.accounts;
drop policy if exists "Owner read accounts" on public.accounts;
create policy "Owner read accounts" on public.accounts
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Owner access debts" on public.debts;
drop policy if exists "Owner read debts" on public.debts;
create policy "Owner read debts" on public.debts
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Owner access savings_goals" on public.savings_goals;
drop policy if exists "Owner read savings_goals" on public.savings_goals;
create policy "Owner read savings_goals" on public.savings_goals
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Owner read movements" on public.movements;
create policy "Owner read movements" on public.movements
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Owner read movement_legs" on public.movement_legs;
create policy "Owner read movement_legs" on public.movement_legs
  for select to authenticated using (auth.uid() = user_id);

-- Categorías y métodos de pago: CRUD directo con RLS
drop policy if exists "Owner access categories" on public.categories;
create policy "Owner access categories" on public.categories
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Owner access payment_methods" on public.payment_methods;
create policy "Owner access payment_methods" on public.payment_methods
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Privilegios de tablas
revoke all on public.accounts, public.categories, public.payment_methods,
  public.debts, public.savings_goals, public.movements, public.movement_legs
  from anon;

revoke insert, update, delete, truncate, references, trigger
  on public.accounts, public.debts, public.savings_goals,
     public.movements, public.movement_legs
  from authenticated;

grant select on public.accounts, public.categories, public.payment_methods,
  public.debts, public.savings_goals, public.movements, public.movement_legs
  to authenticated;

grant insert, update, delete on public.categories, public.payment_methods to authenticated;

-- Privilegios de funciones:
--   * fn_* (helpers y seed): internos, sin execute para clientes
--     (excepto fn_on_auth_user_created, que es trigger de auth.users)
--   * rpc_*: ejecutables solo por authenticated
do $$
declare
  f record;
begin
  for f in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname like 'fn_%'
      and p.proname <> 'fn_on_auth_user_created'
  loop
    execute format(
      'revoke all on function %I.%I(%s) from public, anon, authenticated',
      f.nspname, f.proname, f.args
    );
  end loop;

  for f in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname like 'rpc_%'
  loop
    execute format(
      'revoke all on function %I.%I(%s) from public, anon',
      f.nspname, f.proname, f.args
    );
    execute format(
      'grant execute on function %I.%I(%s) to authenticated',
      f.nspname, f.proname, f.args
    );
  end loop;
end $$;

commit;

-- Forzar recarga de caché de esquema de PostgREST/Supabase
notify pgrst, 'reload schema';

-- ============================================================================
-- 10. CONSULTAS DE VALIDACIÓN (ejecutar después del commit y revisar)
-- ============================================================================
-- 10.1 Cuenta: saldo derivado vs saldo legacy respaldado (debe dar 0 diferencias)
-- select a.id, a.name, public.fn_account_balance(a.id, a.user_id) as derived,
--        b.balance as legacy_balance
-- from public.accounts a
-- join _backup_finanzas.accounts b on b.id = a.id
-- where abs(public.fn_account_balance(a.id, a.user_id) - coalesce(b.balance,0)) > 0.005;

-- 10.2 Metas: saldo derivado vs current_amount legacy
-- select g.id, g.name, public.fn_goal_balance(g.id, g.user_id) as derived,
--        b.current_amount as legacy_current
-- from public.savings_goals g
-- join _backup_finanzas.savings_goals b on b.id = g.id
-- where abs(public.fn_goal_balance(g.id, g.user_id) - coalesce(b.current_amount,0)) > 0.005;

-- 10.3 Deudas: pagado derivado vs paid_amount legacy
-- select d.id, d.creditor, public.fn_debt_paid(d.id, d.user_id) as derived_paid,
--        b.paid_amount as legacy_paid
-- from public.debts d
-- join _backup_finanzas.debts b on b.id = d.id
-- where abs(public.fn_debt_paid(d.id, d.user_id) - coalesce(b.paid_amount,0)) > 0.005;

-- 10.4 Conteos de movimientos migrados
-- select 'transactions' as origen, count(*)::bigint as legacy, null::bigint as nuevo from _backup_finanzas.transactions
-- union all
-- select 'debt_payments', count(*)::bigint, null::bigint from _backup_finanzas.debt_payments
-- union all
-- select 'savings_movements', count(*)::bigint, null::bigint from _backup_finanzas.savings_movements
-- union all
-- select 'movements legacy', null::bigint, count(*)::bigint from public.movements where method_name = 'Legado';

-- 10.5 Revisión de pendiente por reponer (si hubiera diferencias históricas,
--      se deben revisar manualmente; los movimientos nuevos lo mantienen exacto)
-- select g.id, g.name, public.fn_goal_pending(g.id, g.user_id) as derived_pending,
--        b.to_replenish as legacy_pending
-- from public.savings_goals g
-- join _backup_finanzas.savings_goals b on b.id = g.id
-- where abs(public.fn_goal_pending(g.id, g.user_id) - coalesce(b.to_replenish,0)) > 0.005;

-- 10.6 Verificar métodos/categorías sistema por usuario
-- select u.id as user_id,
--        (select count(*) from public.payment_methods pm where pm.user_id = u.id) as metodos,
--        (select count(*) from public.categories c where c.user_id = u.id and c.is_system) as sistema_cats
-- from auth.users u;
