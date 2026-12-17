-- Corregir el valor heredado de la comisión de Billetera Binance.
-- El valor por defecto correcto es 0.06 USDT; si quedó guardado 0.6,
-- ejecuta este script una sola vez en el SQL Editor de Supabase.

-- 1) Revisar el valor actual
select id, user_id, name, kind, currency, fee_type, fee_value, min_fee
from public.payment_methods
where kind = 'binance_wallet';

-- 2) Corregir solo el valor exacto 0.6 (no toca otros valores editados a mano)
update public.payment_methods
set fee_value = 0.06
where kind = 'binance_wallet'
  and fee_type = 'fixed'
  and fee_value = 0.6;

-- 3) Verificar el resultado
select id, user_id, name, kind, currency, fee_type, fee_value, min_fee
from public.payment_methods
where kind = 'binance_wallet';
