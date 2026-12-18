# Archivo de documentación

Documentos completados o históricos. No forman parte del trabajo activo.

| Documento | Estado |
|---|---|
| `PLAN_REDISENO_FINANZAS.md` | Completado (fases 0–7). Migración aplicada en Supabase de producción. |
| `PLAN_MEJORAS_FINANZAS.md` | Completado (fases 1–6). 12 tests en verde y build verificado. |
| `MIGRACION_BD_REDISENO.sql` | Aplicado en Supabase de producción. |
| `FIX_CATEGORIAS_DUPLICADAS.sql` | Aplicado: deduplicación de categorías + índice único. |
| `FIX_COMISION_BILLETERA_BINANCE.sql` | Aplicado: comisión de billetera Binance. |
| `supabase_migration_account_links.sql` | Legacy: reemplazado por `docs/archive/MIGRACION_BD_REDISENO.sql`. |
| `PLAN_MEJORAS_REGISTRO_VOZ.md` | Completado (fases 1–7). 20 tests en verde. Pendiente solo la matriz manual en dispositivos. |
| `PLAN_VOZ_MULTI_MOVIMIENTO.md` | Completado (fases 1–5). Varios movimientos por frase con `parseVoiceCommands` + `VoiceBatchReview`. |
| `PLAN_MOTION_MOVIL_Y_VOZ.md` | Completado (fases 1–8, `Approve`). Tokens de motion, bottom sheets, toasts, press feedback, swipe con velocidad, flujo de voz nuevo y empty states. |
| `ADD_TARJETA_PAYMENT_METHOD.sql` | Aplicado: migración idempotente del método de pago "Tarjeta". |

Documentos activos fuera del archivo: `docs/PLAN_RENDIMIENTO_Y_PORT.md` (pendiente de implementación).
