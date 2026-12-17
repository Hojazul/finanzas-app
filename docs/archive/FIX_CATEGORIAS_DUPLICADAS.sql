-- ============================================================================
-- LIMPIEZA DE CATEGORÍAS DUPLICADAS + ÍNDICE ÚNICO
-- ============================================================================
-- Ejecutar en Supabase SQL Editor (una sola vez) como owner/postgres.
--
-- Qué hace:
--   1) Detecta categorías duplicadas por (user_id, type, nombre sin mayúsculas/espacios)
--      conservando la más antigua (o la de sistema si existe).
--   2) Reasigna los movimientos que apuntaban a una categoría duplicada hacia la conservada.
--   3) Elimina las categorías duplicadas.
--   4) Crea un índice único para impedir que vuelvan a crearse duplicados.
--
-- Es una transacción: si algo falla, no cambia nada.
-- ============================================================================

begin;

create temp table _cat_dups on commit drop as
with ranked as (
  select
    c.id,
    c.user_id,
    c.type,
    c.name,
    c.is_system,
    row_number() over (
      partition by c.user_id, c.type, lower(btrim(c.name))
      order by c.is_system desc, c.created_at asc, c.id asc
    ) as rn,
    first_value(c.id) over (
      partition by c.user_id, c.type, lower(btrim(c.name))
      order by c.is_system desc, c.created_at asc, c.id asc
    ) as keep_id
  from public.categories c
)
select id as dup_id, keep_id
from ranked
where rn > 1;

-- Reasignar movimientos de la categoría duplicada a la conservada
update public.movements m
set category_id = d.keep_id
from _cat_dups d
where m.category_id = d.dup_id;

-- Eliminar categorías duplicadas
delete from public.categories c
using _cat_dups d
where c.id = d.dup_id;

-- Evitar duplicados a futuro (mismo usuario + tipo + nombre normalizado)
create unique index if not exists categories_user_type_name_uidx
  on public.categories (user_id, type, lower(btrim(name)));

commit;

notify pgrst, 'reload schema';

-- Validación: cuántas categorías quedaron por usuario/tipo (no debe haber duplicados)
-- select user_id, type, lower(btrim(name)) as nombre, count(*)
-- from public.categories
-- group by user_id, type, lower(btrim(name))
-- having count(*) > 1;
