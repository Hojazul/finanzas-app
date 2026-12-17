# Archivo de documentación

Documentos completados o históricos. No forman parte del trabajo activo.

| Documento | Estado |
|---|---|
| `PLAN_REDISENO_FINANZAS.md` | Completado (fases 0–7). Pendiente operativo: ejecutar `docs/MIGRACION_BD_REDISENO.sql` en Supabase de producción. |
| `PLAN_MEJORAS_FINANZAS.md` | Completado fases 1–5. Fase 6 parcial: faltan tests de recordatorios, defaults/comisión de cambio, filtros por categoría y privacidad, y revisión manual móvil/desktop. |
| `FIX_CATEGORIAS_DUPLICADAS.sql` | Aplicado: deduplicación de categorías + índice único. |
| `FIX_COMISION_BILLETERA_BINANCE.sql` | Aplicado: comisión de billetera Binance. |
| `supabase_migration_account_links.sql` | Legacy: reemplazado por `docs/MIGRACION_BD_REDISENO.sql`. |

Documentos activos fuera del archivo:

- `docs/PLAN_MEJORAS_REGISTRO_VOZ.md` (plan activo, pendiente de implementación).
- `docs/MIGRACION_BD_REDISENO.sql` (pendiente de ejecutar en producción).
