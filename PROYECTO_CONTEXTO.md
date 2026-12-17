# Contexto y Estado del Proyecto: Finanzas App (USDT, Bs. y $ BCV)

## 1. Descripción General
Aplicación web responsiva (PWA instalable) para gestión de finanzas personales con libro único y multi-moneda: **USDT**, **Bolívares (VES)** y **$ BCV (USD_BCV)**.  
Incluye cuentas, movimientos, transferencias/cambios, deudas por pagar y por cobrar, ahorros/metas, comisiones explícitas por método de pago y registro por voz con confirmación obligatoria.

## 2. Tecnologías y Stack
- **Frontend:** React 19 + Vite 8 + Tailwind CSS + Lucide React + `vite-plugin-pwa`.
- **Backend / Persistencia:** Supabase (PostgreSQL + Auth + RLS) con RPCs `security definer` para escrituras financieras. Modo local/offline sin sesión vía `localStorage` con motor `localEngine`.
- **Tasas de Cambio:** `ve.dolarapi.com` (Paralelo y BCV) con caché local y tasa manual en caliente; cada movimiento guarda foto histórica (`rate_used`, `bcv_rate_used`, `amount_usdt`, `fee_usdt`).
- **Voz:** Web Speech API en Chrome/Edge/Android + parser español `voiceParser` y borrador editable; fallback de texto. Opcional Edge Function LLM no incluida.

## 3. Arquitectura y Archivos Clave
- `docs/archive/PLAN_REDISENO_FINANZAS.md`: plan detallado del rediseño y fases.
- `docs/MIGRACION_BD_REDISENO.sql`: migración transaccional de BD legacy al nuevo esquema (backup en `_backup_finanzas`, datos, RPCs, RLS, validaciones).
- `docs/archive/FIX_CATEGORIAS_DUPLICADAS.sql`: deduplicación de categorías existentes + índice único (`user_id`, `type`, nombre normalizado).
- `supabase_schema.sql`: esquema consolidado para instalación nueva/staging.
- `src/App.jsx`: layout, navegación, tasas y orquestación; el estado financiero vive en `useFinanceData`.
- `src/hooks/useFinanceData.js`: auth, carga de datos, toasts y acciones (RPCs cloud / motor local).
- `src/hooks/useSpeechRecognition.js`: wrapper de reconocimiento de voz.
- `src/lib/dataService.js`: capa de datos unificada; fetch de `accounts`, `categories`, `payment_methods`, `movements`, `movement_legs`, `debts`, `savings_goals` y wrappers de RPC/CRUD.
- `src/lib/ledger/constants.js`: monedas, tipos de movimiento, métodos de pago, colores y semillas por defecto.
- `src/lib/ledger/selectors.js`: saldos derivados de cuentas/metas/deudas, resumen de período con comisiones, filtros y recordatorios.
- `src/lib/ledger/localEngine.js`: motor local con la misma semántica que las RPC + migración `localStorage` v1 → v2 (respaldo en `finanzas_app_local_data_v1_backup`).
- `src/lib/ledger/voiceParser.js`: interpretación determinista de español a borrador de movimiento.
- `src/lib/fees.js`: cálculo de comisión (`none`, `fixed`, `percent` con mínimo) y compatibilidad método/moneda.
- `src/lib/formatters.js`: parseo es-VE y conversiones USDT/VES/USD_BCV.
- Componentes:
  - `Dashboard.jsx`: liquidez, cuentas derivadas, gestión de cuentas (saldo inicial, ajustes con nota, archivar/restaurar/eliminar), compromisos, gastos por categoría + comisiones y recordatorios.
  - `Movements.jsx` + `MovementForm.jsx`: registro de ingreso, gasto, transferencia y cambio con método/comisión y vistas previas; historial con detalle, anulación con motivo, filtros y CSV.
  - `Debts.jsx`: creación con cuenta opcional (movimiento `debt_borrow`/`debt_loan`) o solo registro; estados derivados; abonos/cobros desde cualquier cuenta con conversión y comisión; historial de movimientos vinculados; edición validada, archivo y borrado.
  - `Savings.jsx`: metas/fondos con aportes y retiros multi-moneda, comisión, pendiente por reponer derivado, historial, anulación, edición, cierre con retiro total y archivo atómico.
  - `SettingsModal.jsx` + `PaymentMethodsSettings.jsx` + `CategoriesSettings.jsx`: tasas, apariencia, cuenta, CRUD de métodos/comisiones y gestor de categorías (crear, editar nombre/color, eliminar; categoría sistema protegida).
  - `VoiceMovementPanel.jsx`: modo "Por voz" integrado dentro del modal Registrar movimiento; captura de voz/texto, borrador revisable con `MovementForm` y confirmación; nunca guarda automáticamente.
- `tests/core.test.mjs`: pruebas del motor local, comisiones, selectores, parser de voz y migración local v1.

## 4. Modelo de Datos
Tablas activas: `accounts`, `categories`, `payment_methods`, `movements`, `movement_legs`, `debts`, `savings_goals`.  
- Saldos y estados se derivan de `movement_legs` + `movements` (`status = posted`); no existen columnas mutables `balance`, `paid_amount`, `current_amount`, `to_replenish`.
- `movements` es inmutable: se anula con `rpc_void_movement` (no se edita ni borra).
- RPCs: `rpc_create_account`, `rpc_update_account`, `rpc_delete_account`, `rpc_create_movement`, `rpc_void_movement`, `rpc_create_debt`, `rpc_update_debt`, `rpc_delete_debt`, `rpc_create_savings_goal`, `rpc_update_savings_goal`, `rpc_close_savings_goal`.
- RLS: tablas del libro solo lectura para `authenticated`; escrituras solo por RPCs `security definer`; `categories` y `payment_methods` CRUD directo con RLS.

## 5. Estado Actual
- Código del rediseño implementado y compilando (`npm run build`).
- Pruebas locales en verde (`npm test`: 5/5).
- **Pendiente en Supabase de producción:** ejecutar `docs/MIGRACION_BD_REDISENO.sql` en SQL Editor y correr las consultas de validación; el backup está en `backup_finanzas.sql`. Hasta ejecutar la migración, la app en modo nube no encontrará las tablas nuevas (el modo local sí funciona).
- El backup local `backup_finanzas.sql` contiene datos reales: está ignorado por git y no debe compartirse.
