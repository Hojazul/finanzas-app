-- ============================================================================
-- Migración: método de pago "Tarjeta" para usuarios existentes
-- Fecha: 2026-12-17
--
-- Crea el método "Tarjeta" solo si el usuario no lo tiene ya, para que no se
-- duplique al re-ejecutar. No toca movimientos ni saldos.
-- ============================================================================

insert into public.payment_methods
  (user_id, name, kind, currency, fee_type, fee_value, min_fee, sort_order)
select u.id, 'Tarjeta', 'card', null, 'none', 0, 0, 45
from auth.users u
where not exists (
  select 1
  from public.payment_methods pm
  where pm.user_id = u.id
    and pm.kind = 'card'
);

-- Mantener el seed de usuarios nuevos alineado.
create or replace function public.fn_seed_user_data(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.accounts where user_id = p_user) then
    insert into public.accounts (user_id, name, currency)
    values
      (p_user, 'Binance (USDT)', 'USDT'),
      (p_user, 'Banco / Pago Móvil (Bs.)', 'VES');
  end if;

  if not exists (select 1 from public.categories where user_id = p_user) then
    insert into public.categories (user_id, name, type, color)
    values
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
      (p_user, 'Tarjeta', 'card', null, 'none', 0, 0, 45),
      (p_user, 'Efectivo', 'cash', null, 'none', 0, 0, 50);
  end if;
end;
$$;
