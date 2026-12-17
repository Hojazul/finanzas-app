# Plan de rediseño — Finanzas App (USDT / VES / $ BCV)

> Estado: **rediseño implementado en código (fases 0–7)**. Pendiente ejecutar `docs/MIGRACION_BD_REDISENO.sql` en Supabase producción y validar. Archivado el 2026-12-17.
> Documento de cambios de base de datos: [`docs/MIGRACION_BD_REDISENO.sql`](../MIGRACION_BD_REDISENO.sql).
> Objetivo: pasar de una app que "funciona" a un gestor de finanzas consistente, auditable, multi-moneda y con comisiones reales.

---

## 0. Resumen ejecutivo

El rediseño se apoya en cinco decisiones fundamentales:

1. **Un solo libro de movimientos** (`movements`) con **líneas/patas** (`movement_legs`) que indican exactamente qué cuenta o apartado de ahorro sube o baja y en qué moneda.
2. **Los saldos se derivan** del saldo inicial + movimientos. `accounts`, `savings_goals` y `debts` dejan de tener saldos mutables editados a mano desde el frontend.
3. **Todas las operaciones financieras pasan por funciones RPC atómicas** en Supabase (o por el motor local equivalente en modo offline). El frontend ya no hace `insert` + `update balance` + `reload` por separado.
4. **Las comisiones son explícitas** y dependen del **método de pago** configurable (`Binance Pay`, `Billetera Binance`, `Pago Móvil`, `Transferencia`, `Efectivo`, etc.). Se guardan, se muestran y se reportan.
5. **El historial es inmutable**: un movimiento publicado no se edita ni se borra; se **anula** (`voided`) y se crea uno corregido si hace falta. Los saldos se recalculan solos.

Además se integran deudas y ahorros al mismo libro: pagar una deuda, cobrar un préstamo, aportar a una meta o retirar de ella generan movimientos visibles en el historial, con cuenta, moneda, tasa, comisión y método.

---

## 1. Problemas actuales que este plan resuelve

| Problema actual | Dónde está | Consecuencia | Solución en el rediseño |
|---|---|---|---|
| Saldo de cuenta editable libremente | `Dashboard.jsx` (formulario editar cuenta), `App.jsx` `handleUpdateAccount` | El saldo deja de explicarse por movimientos; borrar movimientos viejos descuadra más | Saldo derivado + `opening_balance` inmutable cuando hay movimientos + ajustes como movimiento |
| Abonos a deudas no son movimientos | `Debts.jsx`, `App.jsx` `handlePayDebt` | No aparecen en Movimientos ni reportes; comisión invisible | Tipo `debt_payment` / `debt_collection` en el libro único |
| Aportes/retiros de ahorro no son movimientos | `Savings.jsx`, `App.jsx` `handleMoveSavings` | Historial separado y desconectado; no hay cruce de monedas | Tipos `savings_deposit` / `savings_withdrawal` con patas a cuenta y a meta |
| Comisiones implícitas o escondidas en notas | `Movements.jsx` (exchange y gasto con Pago Móvil) | El gasto se infla o la comisión desaparece | Campos `fee_amount`, `fee_currency`, `fee_usdt`, `method_id`, `method_name` |
| Comisión depende solo de la moneda | `Movements.jsx` `getDefaultFee` | No distingue Binance Pay (0) vs billetera (0.06) vs Pago Móvil (0.30%, mín. 14 Bs) | Tabla `payment_methods` configurable por usuario |
| Escrituras no atómicas | `App.jsx` `adjustAccountBalance` + varios `insertRecord`/`updateRecord` | Fallo a medias = datos descuadrados; concurrencia pierde cambios | RPC transaccionales con bloqueo de filas |
| Deudas/ahorros restringidos a la misma moneda | `Debts.jsx` `compatibleAccounts`, `Savings.jsx` `accountsForGoal` | No puedes pagar deuda en USDT desde Bs. ni aportar a meta USDT desde Bs. | Patas multi-moneda con `rate_used` / `bcv_rate_used` |
| `USD_BCV` sin cuentas compatibles | `Debts.jsx` `getPayCurrencyOptions` | Puedes elegir una moneda de pago sin cuentas | Cuentas admiten `USDT`, `VES`, `USD_BCV`; pagos desde cualquier cuenta con conversión |
| Borrar movimientos revierte sobre saldo actual | `App.jsx` `handleDeleteTransaction` | Si el saldo se editó a mano, la reversión es incorrecta | Anulación lógica + saldos derivados |
| `frequency` decorativo | `Movements.jsx`, `transactions.frequency` | Se muestra "Mensual" pero nada se repite | Se elimina del movimiento base; recurrencia real queda como fase opcional con tabla propia |
| Reportes ignoran deudas/ahorros/comisiones | `Dashboard.jsx` | "¿En qué estás gastando?" no refleja la realidad | Selectores de reporte únicos que separan gasto real, transferencias internas y comisiones |
| Edición de deuda/ahorro sin protecciones | `Debts.jsx`, `Savings.jsx` | Cambiar moneda o total con pagos hechos puede corromper cálculos | RPC de actualización con validaciones |

---

## 2. Modelo de dominio objetivo

### 2.1 Entidades

```text
auth.users
  └─ accounts            (cuentas reales: Binance, banco, efectivo…)
  └─ categories          (ingreso/gasto; incluye categoría sistema "Comisiones y cargos")
  └─ payment_methods     (Binance Pay, billetera, Pago Móvil, transferencia… + regla de comisión)
  └─ debts               (deudas por pagar y préstamos por cobrar; metadatos)
  └─ savings_goals       (fondos y metas; metadatos)
  └─ movements           (cabecera del libro único)
       └─ movement_legs  (patas: delta firmado sobre una account O un savings_goal)
```

Tablas que **desaparecen** del modelo activo (quedan copiadas en `_backup_finanzas`):
`transactions` (reemplazada por `movements` + `movement_legs`), `debt_payments`, `savings_movements`.
Los datos existentes se migran automáticamente al nuevo libro (ver SQL).

### 2.2 Reglas de oro

- **`movement_legs` es la verdad del dinero.** Cada pata tiene:
  - `account_id` **o** `savings_goal_id` (exactamente uno),
  - `delta` firmado (positivo entra, negativo sale),
  - `currency` de ese contenedor,
  - `delta_usdt` firmado como foto histórica para reportes.
- **Saldos derivados:**
  - `saldo_cuenta = accounts.opening_balance + Σ legs.delta` de movimientos `status = 'posted'` para esa cuenta.
  - `saldo_meta = Σ legs.delta` de movimientos `posted` para esa meta.
  - `pendiente_reponer_meta = max(0, Σ movements.replenish_delta)` de movimientos `posted` de esa meta.
  - `pagado_deuda = Σ movements.debt_amount` de tipos `debt_payment`/`debt_collection` `posted` de esa deuda.
  - `estado_deuda = paid si pagado ≥ total; partial si pagado > 0; pending si 0`.
- **Nada de saldos negativos**: una salida que dejaría cuenta o meta en negativo se rechaza en la RPC con mensaje claro. Para corregir descuadres se usa un movimiento de **ajuste** (`adjustment_in`/`adjustment_out`) con nota obligatoria.
- **Movimientos inmutables**: no se editan ni se borran físicamente. Se **anulan** (`status = 'voided'`, `voided_at`, `void_reason`). La anulación también valida que las cuentas/metas afectadas no queden negativas.
- **Toda escritura financiera es atómica** vía RPC `security definer` con `auth.uid()` y validación de propiedad de cada cuenta/meta/deuda/categoría/método.
- **Idempotencia**: `client_id` único por usuario en `movements` (y en deudas/metas) para que un reintento de red no duplique la operación.
- **Concurrencia**: la RPC bloquea con `FOR UPDATE` las cuentas/meta/deuda implicadas en orden determinista antes de validar saldos.
- **Tasas como foto histórica**: cada movimiento guarda `rate_used`, `bcv_rate_used`, `amount_usdt` y `fee_usdt`. Los totales actuales de patrimonio usan la tasa activa del día; los reportes históricos usan las fotos guardadas.
- **Redondeo**: columnas `numeric(18,4)`; comparaciones con tolerancia `0.0001`/`0.005` según corresponda; se muestra con formato es-VE.

### 2.3 Semántica exacta por tipo de movimiento

Leyenda: `amount` es el monto principal tecleado por el usuario en `currency`; `fee` se guarda explícito en `fee_amount`/`fee_currency` (normalmente moneda de la cuenta origen); las patas son los deltas reales aplicados.

| Tipo | `currency` / `amount` | Comisión | Patas (`movement_legs`) | Validaciones y efecto en reportes |
|---|---|---|---|---|
| `income` | Moneda de la cuenta destino | Se **descuenta** del monto recibido | Cuenta destino `+(amount - fee)` | Moneda debe ser la de la cuenta; `fee ≤ amount`; cuenta no archivada. Ingreso bruto = `amount`; comisión = gasto aparte |
| `expense` | Moneda de la cuenta origen | Se **suma** al débito | Cuenta origen `-(amount + fee)` | Debe alcanzar el saldo para `amount + fee`; categoría opcional. Gasto = `amount`; comisión = gasto aparte |
| `transfer` | Moneda de cuenta origen (igual a destino) | Se **descuenta** de lo enviado | Origen `-amount`; destino `+(amount - fee)` | Cuentas distintas y misma moneda; `fee < amount`; saldo suficiente origen. No es gasto (solo interno); comisión sí es gasto |
| `exchange` | Moneda de cuenta origen | Se **descuenta** de lo enviado antes de convertir | Origen `-amount`; destino `+convert(amount - fee, origen → destino, rate_used)` | Cuentas distintas y monedas distintas; `fee < amount`; saldo suficiente. No es gasto; comisión sí es gasto |
| `debt_borrow` | Moneda de la cuenta destino (monto ya convertido desde la moneda de la deuda) | Se **descuenta** de lo recibido | Cuenta destino `+(amount - fee)` | Solo deuda `payable`; se crea junto con la deuda vía `rpc_create_debt`; `debt_amount` = convertido a moneda deuda. No es ingreso operativo |
| `debt_loan` | Moneda de la cuenta origen | Se **suma** al débito | Cuenta origen `-(amount + fee)` | Solo deuda `receivable`; se crea junto con la deuda vía `rpc_create_debt`; saldo suficiente. No es gasto operativo |
| `debt_payment` | Moneda de la cuenta origen | Se **suma** al débito | Cuenta origen `-(amount + fee)` | Deuda `payable` no archivada; `debt_amount = convert(amount → moneda de deuda)`; no supera lo pendiente; saldo suficiente. Principal no es gasto; comisión sí |
| `debt_collection` | Moneda de la cuenta destino | Se **descuenta** de lo cobrado | Cuenta destino `+(amount - fee)` | Deuda `receivable` no archivada; `debt_amount = convert(amount → moneda de deuda)`; no supera lo pendiente; `fee < amount`. Principal no es ingreso; comisión sí es gasto |
| `savings_deposit` | Moneda de la meta | Se **suma** al débito de cuenta (en moneda de cuenta) | Cuenta `-(convert(amount, meta → cuenta) + fee)`; Meta `+amount` | Meta no archivada; saldo suficiente en cuenta; `replenish_delta = -min(pendiente, amount)`; `fee_currency` = moneda de la cuenta. Interno; comisión sí es gasto |
| `savings_withdrawal` | Moneda de la meta | Se **descuenta** de lo recibido en cuenta | Meta `-amount`; Cuenta `+(convert(amount, meta → cuenta) - fee)` | Meta no archivada; `amount ≤ saldo meta`; resultado neto en cuenta > 0; `replenish_delta = amount` si se marca reponer. Interno; comisión sí es gasto |
| `adjustment_in` | Moneda de la cuenta | Debe ser 0 | Cuenta `+amount` | Nota obligatoria. No cuenta como ingreso operativo; aparece como "Ajuste" |
| `adjustment_out` | Moneda de la cuenta | Debe ser 0 | Cuenta `-amount` | Nota obligatoria; saldo suficiente. No cuenta como gasto operativo |

> Regla práctica de comisiones: en **cobros/ingresos/cambios/transferencias** la comisión sale de lo que llega (se descuenta); en **gastos/pagos/préstamos otorgados/aportes** la comisión se cobra adicional a la cuenta (se suma al débito). Esto refleja cómo operan Pago Móvil, billetera Binance y Binance Pay. La UI siempre muestra el débito/crédito final antes de confirmar.

### 2.4 Métodos de pago y comisiones

Nueva tabla `payment_methods` (configurable en Configuración, con seed por usuario):

| Nombre por defecto | `kind` | Moneda | Tipo | Valor | Mínimo |
|---|---|---|---|---|---|
| Binance Pay | `binance_pay` | USDT | `none` | 0 | 0 |
| Billetera Binance | `binance_wallet` | USDT | `fixed` | 0.06 USDT | 0 |
| Pago Móvil | `pago_movil` | VES | `percent` | 0.30 % | 14 Bs |
| Transferencia bancaria | `bank_transfer` | VES | `none` | 0 | 0 |
| Efectivo | `cash` | cualquiera (`null`) | `none` | 0 | 0 |

- `fee_type`: `none`, `fixed`, `percent`. En `percent`, `fee_value` son puntos porcentuales (`0.30` = 0.30 %): `fee = max(min_fee, base * fee_value / 100)`.
- La comisión se previsualiza en el formulario con el método elegido y **puede sobrescribirse manualmente** (el valor final editado es el que se guarda).
- El método se filtra por la moneda de la cuenta origen (o cuenta destino en cobros/ingresos); el servidor también valida `method.currency` si está definida.
- La comisión se guarda siempre como monto explícito en el movimiento (`method_id`, `method_name` snapshot, `fee_amount`, `fee_currency`, `fee_usdt`). Si se borra/desactiva un método, el historial conserva `method_name`.
- En reportes, **todas las comisiones** (de cualquier tipo de movimiento) se agrupan en la categoría visual "Comisiones y cargos" y suman al gasto total del período. El principal de deudas/ahorros/cambios/transferencias no se cuenta como gasto.

### 2.5 Deudas y ahorros derivados

**Deudas (`debts`)**: solo metadatos (`direction`, `creditor`, `description`, `total_amount`, `currency`, `due_date`, `archived_at`, `client_id`). Se eliminan `paid_amount`, `status`, `source_account_id`, `source_amount`.

- Crear deuda por pagar (`payable`): opcionalmente indicar cuenta donde entró el dinero → se crea junto con un movimiento `debt_borrow` (atómico). Si es deuda histórica, "Solo registro" (sin cuenta).
- Crear préstamo por cobrar (`receivable`): opcionalmente indicar cuenta de donde salió → se crea junto con `debt_loan`.
- Pagar/cobrar: desde cualquier cuenta activa (cualquier moneda), con conversión automática a la moneda de la deuda, método/comisión, fecha y nota.
- Historial = movimientos vinculados por `debt_id` (`debt_borrow`, `debt_loan`, `debt_payment`, `debt_collection`), incluyendo anulados marcados.
- Editar: acreedor, concepto, fecha límite, total (no menor a lo ya pagado) y archivar/desarchivar. Cambiar moneda o total solo si no hay movimientos vinculados (o si el total sigue ≥ pagado). Eliminar: solo si no hay movimientos; si hay, archivar.

**Ahorros (`savings_goals`)**: solo metadatos (`name`, `kind` `fund|goal`, `target_amount`, `currency`, `archived_at`, `client_id`). Se eliminan `current_amount` y `to_replenish`.

- Aportar/retirar desde cualquier cuenta activa con conversión si la moneda difiere; método/comisión opcional (p. ej. retiro por transferencia).
- "Pendiente por reponer": se deriva de `replenish_delta` de los movimientos (depósitos reducen hasta el pendiente; retiros marcados aumentan).
- Cerrar/eliminar apartado:
  - Si tiene saldo > 0: pedir cuenta destino y crear un `savings_withdrawal` por el saldo total + archivar en una sola RPC atómica.
  - Si tiene saldo 0 y sin movimientos: borrar fila.
  - Si tiene saldo 0 con movimientos: archivar para conservar historial.

**Cuentas (`accounts`)**: `name`, `currency` (`USDT|VES|USD_BCV`), `opening_balance`, `opening_date`, `archived_at`.

- `opening_balance` solo editable si la cuenta **no tiene ninguna pata** (aún no hay movimientos).
- Cambiar moneda bloqueado si hay movimientos.
- Archivar solo si el saldo derivado es 0 (±0.005); para sacar el dinero se transfiere/ajusta/retira primero.
- Eliminar solo si no tiene ninguna pata.
- Ajustar saldo: flujo explícito "Ajuste de saldo" que crea `adjustment_in`/`adjustment_out` con nota obligatoria (por ejemplo "Conciliación banco").
- Se admite `USD_BCV` como moneda de cuenta (por ejemplo efectivo en dólares BCV), lo que elimina el callejón sin salida de deudas en `$ BCV`.

### 2.6 Reportes y Dashboard derivados

- **Liquidez disponible** = Σ saldos derivados de cuentas. Los ahorros ya salieron de las cuentas al aportar, así que no se cuentan dos veces.
- **Total ahorros** = Σ saldos derivados de metas/fondos.
- **Deudas por pagar / por cobrar** = Σ restantes derivados de deudas no archivadas.
- **Período (Hoy / 7 días / Mes):**
  - Ingresos operativos = Σ `amount_usdt` de `income` `posted`.
  - Gastos operativos = Σ `amount_usdt` de `expense` `posted` + Σ `fee_usdt` de **todos** los movimientos `posted` del período.
  - Neto = ingresos − gastos.
  - Desglose por categoría: gastos por categoría + fila "Comisiones y cargos" con el total de comisiones.
  - Ajustes (`adjustment_*`), deudas (principal) y ahorros (principal) y cambios/transferencias (principal) **no** contaminan ingresos/gastos operativos.
- **Recordatorios**: deudas no archivadas con saldo pendiente y `due_date` próxima/vencida.
- **Moneda de visualización**: conversión con tasa activa actual para patrimonio; reportes históricos usan `amount_usdt`/`fee_usdt` grabados.

---

## 3. Rediseño de UX por módulo

### 3.1 Resumen / Dashboard

- Tarjetas y listas calculadas con selectores derivados (sin leer `balance` ni `paid_amount` de la BD).
- Lista de cuentas con saldo derivado, moneda, equivalencia y nº de movimientos.
- Botón "Gestionar cuentas":
  - Nueva cuenta: nombre, moneda (USDT / Bs. / $ BCV), saldo inicial y fecha (fecha por defecto hoy).
  - Editar: nombre siempre; saldo inicial solo si aún no hay movimientos (deshabilitado con explicación si los hay); botón "Ajustar saldo" que abre modal de `adjustment_in/out` con nota obligatoria.
  - Archivar (si saldo 0) / restaurar / eliminar (si sin movimientos).
- Panel de período con desglose de categorías incluyendo comisiones.
- Se mantiene recordatorio desplegable de deudas próximas.
- Se elimina cualquier escritura directa de saldo.

### 3.2 Movimientos

- Botón "Registrar movimiento" abre modal con selector de tipo en dos grupos:
  - **Dinero operativo:** Ingreso, Gasto.
  - **Entre cuentas:** Transferencia (misma moneda), Cambio (distinta moneda).
  - (Los tipos de deuda/ahorro se crean desde sus módulos reutilizando el mismo formulario base.)
- Formulario compartido `MovementForm`:
  - Primero cuenta (y destino si aplica), mostrando saldo disponible.
  - Monto con `AmountInput` (formato es-VE); moneda bloqueada a la cuenta cuando corresponde; en cambio se muestra tasa editable (precargada con tasa activa) y vista previa "Recibirás ≈ X".
  - Selector de **método de pago** filtrado por moneda de cuenta; al elegirlo se calcula y muestra la **comisión** automáticamente (editable); vista previa clara del efecto: "Sale de Banco: Bs. 114,00 (gasto 100,00 + comisión 14,00)".
  - Categoría (ingreso/gasto) con creación rápida; fecha; nota; sin campo `frequency` falso.
  - Botón deshabilitado mientras envía; errores del servidor mostrados textualmente (saldo insuficiente, etc.).
- Historial:
  - Filtros por período, tipo y estado (incluir anulados opcional).
  - Cada fila muestra tipo, monto principal, cuenta(s), categoría/meta/deuda, método + comisión si > 0, equivalencia USDT y estado (anulado tachado).
  - Acciones: **Anular** (confirmación + motivo opcional) en lugar de borrar. "Corregir" = anular y abrir formulario precargado (opcional, fase 4).
  - Exportar CSV con columnas nuevas: fecha, tipo, estado, monto, moneda, comisión, moneda comisión, método, cuenta origen, cuenta destino, categoría, deuda/acreedor, meta, tasa, equivalente USDT, nota.
- Los movimientos anulados no afectan saldos ni reportes, pero se conservan visibles si se activa "Mostrar anulados".

### 3.3 Deudas

- Selector "Lo que debo / Me deben" se mantiene, calculando contadores con estado derivado.
- Registrar deuda/préstamo:
  - Acreedor, concepto, monto total, moneda (USDT / $ BCV / Bs.), fecha límite.
  - Selector opcional de cuenta:
    - Deuda por pagar: "¿De qué cuenta entró el dinero?" (crea `debt_borrow`).
    - Préstamo por cobrar: "¿De qué cuenta salió el dinero?" (crea `debt_loan`).
    - Opción "Solo registro / deuda histórica" (sin movimiento).
  - Si se elige cuenta con moneda distinta a la deuda, vista previa de conversión con tasa editable.
  - Método/comisión opcional según el tipo.
- Tarjeta de deuda: total, pagado derivado, restante derivado, % y estado; historial desplegable con movimientos vinculados (incluye préstamo/desembolso y pagos/cobros, método, comisión, anulado).
- Modal pagar/cobrar:
  - Elegir cuenta activa (cualquier moneda) con saldo visible.
  - Monto en la moneda de la cuenta (botón "Pagar todo" / "Cobrar todo" que convierte el restante de la deuda a la moneda de la cuenta con la tasa actual).
  - Vista previa: "Aplicado a deuda: X · Sale de cuenta: Y + comisión Z" o "Entra a cuenta: Y − comisión Z".
  - Método de pago filtrado por moneda de cuenta y comisión editable; fecha; nota.
  - Validación de no exceder el restante y saldo suficiente.
- Editar deuda: acreedor, concepto, total (≥ pagado), fecha límite; moneda bloqueada si tiene movimientos. Archivar/restaurar; eliminar solo sin movimientos.

### 3.4 Ahorros y metas

- Crear apartado: nombre, tipo (fondo general / meta con objetivo), moneda (USDT / Bs. / $ BCV), monto objetivo si es meta. Saldo inicial siempre 0; se aporta con movimiento.
- Tarjeta: saldo derivado, objetivo, %, pendiente por reponer derivado, estado completada.
- Modal Aportar / Retirar (reutiliza `MovementForm` en modo ahorro):
  - Cuenta origen/destino (cualquier moneda activa, con saldo).
  - Monto en moneda de la meta; si la cuenta es de otra moneda mostrar conversión (tasa editable precargada con tasa activa) y débito/crédito resultante.
  - Método/comisión opcional (filtrado por moneda de cuenta).
  - Fecha, nota; en retiro checkbox "Marcar como pendiente por reponer".
  - Vista previa de saldo de cuenta y de meta después del movimiento.
- Historial: movimientos `savings_deposit` / `savings_withdrawal` con cuenta, método, comisión, delta de reposición, estado y acción Anular (por `rpc_void_movement`; si dejaría la meta negativa, se explica y bloquea).
- Cerrar/Eliminar apartado: si saldo > 0 pide cuenta destino y ejecuta retiro total + archivo atómico; si saldo 0 sin movimientos borra; si saldo 0 con historial archiva.
- Sección opcional "Ver archivados".

### 3.5 Configuración

- Sección nueva **Métodos de pago y comisiones**:
  - Lista editable de métodos con nombre, tipo (`binance_pay`, `binance_wallet`, `pago_movil`, `bank_transfer`, `cash`, `other`), moneda (cualquiera / USDT / VES / $ BCV), tipo de comisión (`none`/`fixed`/`percent`), valor, mínimo, activo, orden.
  - Agregar método; desactivar/eliminar (el historial conserva snapshot `method_name`).
  - Explicación clara de porcentajes (`0.30` = 0.30 %).
- Tasas de cambio se mantiene (Paralelo, BCV, manual con volver a automática); se documenta que cada movimiento guarda su foto de tasas.
- Apariencia y cuenta/sincronización se mantienen.
- (Opcional fase 6): preferencias de usuario en tabla si se quiere sincronizar tema/moneda de visualización entre dispositivos; no bloquea el núcleo.

### 3.6 Estados y errores globales

- Mostrar `error.message` de RPC en toasts/forms para errores accionables (saldo insuficiente, deuda ya pagada, método no compatible, meta con movimientos), no solo "Error al guardar".
- Tras cada RPC: recargar datos (o aplicar la respuesta) y nunca hacer ajustes optimistas de saldo.
- Loading/skeleton existentes se mantienen; doble submit bloqueado (`submitting`).
- Confirmaciones destructivas: anular movimiento, archivar cuenta/deuda/meta, cerrar meta.

---

## 4. Arquitectura frontend objetivo

### 4.1 Estructura de archivos propuesta

```text
src/
  lib/
    formatters.js                # se mantiene; añadir helpers de redondeo/etiquetas de moneda
    fees.js                      # (nuevo) calcFee(method, base, currency), etiquetas de método/tipo
    ledger/
      constants.js               # (nuevo) tipos de movimiento, estados, monedas, reglas de método
      selectors.js               # (nuevo) saldos derivados, estados de deuda/meta, reportes, filtros
      rules.js                   # (nuevo) validaciones/reglas de negocio reutilizables y motor local
      localEngine.js             # (nuevo) aplica operaciones al store local (localStorage) con misma semántica
      voiceParser.js             # (nuevo, fase voz) parser determinista español → borrador
    dataService.js               # reescrito: fetch, RPCs cloud, CRUD categorías/métodos, fallback local
    supabase.js                  # se mantiene
    exchangeRate.js              # se mantiene
  hooks/
    useFinanceData.js            # (nuevo) auth, carga, acciones RPC, toasts, estado loading
    useSpeechRecognition.js      # (nuevo, fase voz)
  components/
    RateBar.jsx, AuthModal.jsx, SettingsModal.jsx, Toast.jsx, AmountInput.jsx  # se mantienen/ajustan
    Dashboard.jsx                # rediseñado sobre selectores
    Movements.jsx                # rediseñado: historial + filtros + CSV
    MovementModal.jsx            # (nuevo) modal de registro/anulación reutilizable
    MovementForm.jsx             # (nuevo) formulario base reutilizado por Deudas/Ahorros
    Debts.jsx                    # rediseñado
    Savings.jsx                  # rediseñado
    PaymentMethodsSettings.jsx   # (nuevo) CRUD métodos/comisiones dentro de Configuración
    VoiceMovementButton.jsx / VoiceDraftModal.jsx  # (nuevo, fase voz)
    ConfirmDialog.jsx            # (nuevo) confirmaciones reutilizables
  App.jsx                        # más delgado; usa useFinanceData, solo layout/navegación/tabs
```

### 4.2 Estado y datos que se cargan

`fetchAllData(user)` devuelve:

```js
{
  accounts, categories, paymentMethods,
  movements, legs,        // movements incluye posts y voided de los últimos N (o todos)
  debts, savingsGoals
}
```

- Orden: cuentas/métodos/categorías por creación; movimientos por `date desc, created_at desc`; legs agrupadas por `movement_id` en un `Map` (selectores).
- No se leen columnas de saldo salvo `accounts.opening_balance`.
- En modo local (`localStorage`), la estructura guarda las mismas colecciones; migrar `LOCAL_KEY` versión v1 → v2 en carga (ver fase de datos) o inicializar v2 conservando copia.

### 4.3 Selectores puros (`src/lib/ledger/selectors.js`)

Funciones sin React, testeables con Vitest:

- `buildLegsByAccount(legs)`, `buildLegsByGoal(legs)`, `buildLegsByMovement(legs)`
- `getAccountBalances(accounts, movements, legs)` → `Map<accountId, number>` (`opening_balance + Σ delta posted`)
- `getGoalState(goal, movements, legs)` → `{ current, pendingReplenish, completed, progress, movements }`
- `getDebtState(debt, movements)` → `{ paid, remaining, status, progress, history }`
- `getLiquidityUSDT(accounts, balances, rate, bcvRate)`
- `getSavingsUSDT(goals, states, rate, bcvRate)`
- `getDebtsSummary(debts, states, rate, bcvRate)`
- `getPeriodSummary(movements, categories, period, today)` → `{ incomeUSDT, expenseUSDT, feesUSDT, netUSDT, categoryTotals, count }`
- `getVisibleMovements(movements, filters)`
- `getAccountMovementCount(legs, accountId)`, `getOrphanMovements` (movimientos sin patas de cuenta legacy, si quedan)
- `getUpcomingDebts(debts, states, today)`
- `getFeePreview(method, baseAmount)` en `fees.js`

Los componentes solo consumen estos selectores; ninguna componente modifica balances.

### 4.4 Capa de datos / acciones (`dataService.js` + `useFinanceData`)

`dataService.js` expone dos implementaciones con la misma firma:

- **Cloud (Supabase):**
  - `fetchAllData`: fetch paralelo de 7 tablas.
  - `rpcCreateMovement(payload)`, `rpcVoidMovement(id, reason)`, `rpcCreateAccount(...)`, `rpcUpdateAccount(...)`, `rpcDeleteAccount(id)`, `rpcCreateDebt(...)`, `rpcUpdateDebt(...)`, `rpcDeleteDebt(id)`, `rpcCreateGoal(...)`, `rpcUpdateGoal(...)`, `rpcCloseGoal(...)`.
  - Categorías y métodos de pago: CRUD directo con RLS (insert/update/delete/select).
  - Todas las RPC devuelven JSON o lanzan error con `message`.
- **Local (sin Supabase / sin sesión):**
  - mismas operaciones ejecutadas sobre `localStorage` mediante `localEngine.js` con validaciones equivalentes a las RPC (saldos no negativos, límites, conversiones, comisiones, anulaciones, `client_id`).
  - `localEngine` es la referencia en JS de las reglas; debe tener pruebas de paridad con los casos de la RPC.

`useFinanceData.js`:
- Maneja `user`, `data`, `loadingData`, `toasts`, `reloadData`, y una función `run(action)` que envuelve try/catch, toast de éxito/error real y reload.
- `App.jsx` pasa acciones y `data` a las vistas; se elimina `adjustAccountBalance` y toda la lógica de saldos imperativa.

### 4.5 Migración de datos locales existentes

- Nueva clave `finanzas_app_local_data_v2` (o versión interna v2).
- Al cargar si hay v1:
  - Convertir cuentas: `opening_balance` inicial calculado tras generar legs de los datos v1 (misma lógica que la migración SQL: saldo v1 − Σ legs generadas).
  - Convertir `transactions` → `movements` + legs; `debt_payments` → movimientos; `savings_movements` → movimientos; crear `payment_methods` por defecto; conservar backups v1 en una clave `finanzas_app_local_data_v1_backup`.
- Mantener v1 sin borrar hasta validar.

### 4.6 Fases de UI y componentes clave

- `MovementForm` debe ser controlado y recibir:
  - `mode`/`context` (income, expense, transfer, exchange, debt_borrow, debt_loan, debt_payment, debt_collection, savings_deposit, savings_withdrawal, adjustment_in/out),
  - `accounts`, `paymentMethods`, `categories`, `rate`, `bcvRate`,
  - datos preseleccionados (cuenta, deuda, meta, tipo),
  - `onSubmit(payload)` que llama la RPC correspondiente,
  - `onCancel`, `submitting`, `error`.
- `MovementForm` calcula vista previa local con `rules.js`/`fees.js` (no confía en el servidor para la UX, pero el servidor valida igual).
- `MovementModal` y modales de Deudas/Ahorros usan `useLockBodyScroll`, Escape, focus en primer campo, `aria-modal`.

---

## 5. Control de voz (fase 7)

### 5.1 Objetivo y UX

Permitir dictar cosas como:

- "Gasté 120 bolívares en comida con pago móvil" → `expense`, 120 VES, cuenta Bs. por defecto, categoría Comida, método Pago Móvil (comisión 14 Bs), fecha hoy.
- "Recibí 50 USDT por freelance en Binance Pay" → `income`, 50 USDT, cuenta Binance, categoría Freelance, método Binance Pay (comisión 0).
- "Cambié 100 USDT a bolívares a 52,30" → `exchange` con tasa dictada, origen Binance, destino Banco.
- "Aboné 20 USDT a la deuda de Juan desde Binance" → `debt_payment` 20 USDT, deuda Juan (búsqueda aproximada), cuenta Binance, método pedido o por defecto.
- "Aporté 30 dólares a la meta Laptop" → `savings_deposit` en meta coincidente.
- "Presté 100 bolívares a María desde el banco" → `debt_loan` + deuda receivable (o flujo de creación según contexto).
- "Ayer gasté 15 dólares BCV en transporte" → fecha ayer, `USD_BCV`.

**Regla intocable: la voz nunca guarda automáticamente.** Siempre produce un **borrador editable** y el usuario confirma con un botón. Si faltan datos, el borrador los resalta y pide elegir.

### 5.2 Arquitectura

1. **Captura:** `useSpeechRecognition.js` envuelve `window.SpeechRecognition || window.webkitSpeechRecognition`.
   - `lang = 'es-VE'` (o configurable `es-ES`), `interimResults = true`, `continuous = false`, `maxAlternatives = 1`.
   - Estados: `idle`, `listening`, `processing`, `error`, `unsupported`.
   - Manejo de permisos (`not-allowed`), silencio (`no-speech`), red; cleanup `abort()` al desmontar/cerrar modal.
   - Compatibilidad: Chrome/Edge (escritorio y Android) y requiere HTTPS/localhost. En iOS Safari/Firefox el botón se muestra deshabilitado con tooltip y se ofrece escribir el texto en un campo alternativo; o se puede activar el backend de transcripción opcional.
2. **Transcripción a borrador:** `voiceParser.js` (reglas, sin costo, offline):
   - Normaliza texto (minúsculas, sin tildes, números escritos → cifra).
   - Parseador de números en español: unidades, decenas, veintiuno…, cien/ciento, doscientos…, mil, millón; decimales con coma/punto; expresiones tipo "52 con 30", "mil doscientos".
   - Detecta moneda: `bolivares|bs|bolos|VES`; `usdt|tether|ti|dolares binance|USDT`; `dolares bcv|bcv|USD_BCV`; "dólares" ambiguo → preguntar en borrador.
   - Detecta tipo por verbos/palabras clave y por contexto del modal si se abrió desde Deudas/Ahorros.
   - Coincidencia difusa (normalizada por tildes/mayúsculas/subcadenas) contra nombres de `accounts`, `categories`, `debts` abiertas, `savings_goals`, `payment_methods`.
   - Extrae comisión explícita ("con comisión 14", "sin comisión"); si no se dice, usa la comisión por defecto del método elegido.
   - Extrae fecha relativa (hoy, ayer, anteayer, "el 5 de mayo") con `todayISO` como referencia.
   - Devuelve `{ confidence, missing: [...], warnings: [...], draft: { type, amount, currency, accountId, targetAccountId, categoryId, debtId, goalId, methodId, feeAmount, feeCurrency, date, note } }`.
3. **Borrador:** `VoiceDraftModal` muestra transcripción original + formulario prellenado (reutiliza `MovementForm`). Los campos inferidos llevan una insignia "por voz"; los faltantes están vacíos y marcados; errores de validación se muestran antes de enviar. El usuario puede editar cualquier campo, cambiar tipo/cuenta/método y confirmar.
4. **Backend opcional con LLM (mejor precisión):**
   - Supabase Edge Function `parse-voice-command` (Deno) que recibe texto + listas de nombres (cuentas, categorías, deudas, metas, métodos; sin montos ni secretos) y devuelve JSON con esquema fijo (`type`, `amount`, `currency`, entidades, `fee`, `date`, `confidence`, `missing`).
   - Proveedor configurable (OpenAI/Anthropic/Groq) con API key en `supabase secrets`; nunca en el frontend.
   - Feature flag `VITE_VOICE_AI_ENABLED`; si falla o no está configurado, cae al parser determinista.
   - Se documenta privacidad: Web Speech en Chrome suele usar servidores del navegador; LLM envía solo el texto dictado y nombres de entidades.
5. **Confirmación:** el botón "Confirmar movimiento" llama a la misma RPC `rpc_create_movement` que el formulario manual; no hay endpoint especial de escritura por voz.
6. **Pruebas:** tabla de frases → borrador esperado en Vitest (números, monedas, cuentas, deudas, metas, métodos, fechas, ambigüedades).

---

## 6. Fases de ejecución detalladas

Marca cada tarea al ejecutarla. El orden está pensado para reducir riesgo y mantener la app compilando al final de cada fase.

### Fase 0 — Preparación y respaldo (antes de tocar nada)

- [ ] Crear rama git `feature/rediseno-ledger` desde el estado actual.
- [ ] Confirmar que `supabase_migration_account_links.sql` ya está aplicado en Supabase (o el SQL de migración lo garantiza con `add column if not exists`).
- [ ] Respaldar la base de datos de Supabase (backup lógico/descarga) y exportar datos locales del navegador si se usan.
- [ ] Definir ventana de mantenimiento corta: la migración SQL y el despliegue del frontend nuevo deben ir juntos (el frontend viejo no entiende el esquema nuevo).
- [ ] Revisar el SQL `docs/MIGRACION_BD_REDISENO.sql` completo y probarlo primero en un proyecto Supabase de staging/desarrollo si existe.

**Criterio de salida:** backup verificado y decisión de fecha de corte.

### Fase 1 — Base de datos y RPC (ejecutar `docs/MIGRACION_BD_REDISENO.sql`)

- [ ] Ejecutar el script SQL en el SQL Editor de Supabase (rol owner/postgres). Es una transacción única; si falla, hace rollback completo.
- [ ] Ejecutar las consultas de validación incluidas al final del SQL:
  - Saldo derivado de cada cuenta = saldo viejo respaldado.
  - Saldo derivado de cada meta = `current_amount` viejo respaldado.
  - Pagado derivado de cada deuda = `paid_amount` viejo respaldado.
  - Conteos de movimientos migrados vs tablas viejas.
- [ ] Revisar que existan métodos de pago y categoría sistema "Comisiones y cargos" para todos los usuarios.
- [ ] Verificar RLS y privilegios:
  - `authenticated` solo puede `SELECT` en accounts/debts/savings_goals/movements/movement_legs.
  - `authenticated` puede CRUD en categories/payment_methods.
  - `anon` sin acceso.
  - Helpers `fn_*` sin execute para `anon/authenticated/public`.
  - RPCs `rpc_*` ejecutables solo por `authenticated`.
- [ ] Probar las RPC manualmente con dos usuarios (SQL/PostgREST) o desde el frontend en rama:
  - crear cuenta, ingreso, gasto con comisión, transferencia, cambio, ajuste;
  - crear deuda con cuenta (borrow/loan), pagar/cobrar en moneda distinta, sobrepago rechazado, saldo insuficiente rechazado;
  - aportar/retirar ahorro en moneda distinta, retiro mayor al saldo rechazado;
  - anular movimientos y verificar reversión derivada; anular cuando deja saldo negativo rechazado;
  - reintento con mismo `client_id` no duplica.
- [ ] Guardar copia del esquema final actualizando `supabase_schema.sql` (para instalaciones nuevas) y marcar `supabase_migration_account_links.sql` como legacy.
- [ ] No eliminar `_backup_finanzas` hasta pasado el periodo de observación (≥ 30 días).

**Criterio de salida:** validaciones SQL en verde, RLS comprobada y RPCs respondiendo.

### Fase 2 — Datos y lógica pura en frontend

- [ ] Crear `src/lib/ledger/constants.js`, `selectors.js`, `rules.js`, `fees.js`.
- [ ] Implementar `localEngine.js` (misma semántica que RPC) y migración localStorage v1 → v2 con backup.
- [ ] Reescribir `dataService.js`:
  - fetch de las 7 tablas (incluyendo `payment_methods`, `movements`, `movement_legs`),
  - wrappers RPC y CRUD de categorías/métodos,
  - errores normalizados.
- [ ] Crear `useFinanceData.js` y adelgazar `App.jsx` (aún pueden convivir componentes viejos adaptados temporalmente o hacer el cambio por módulos).
- [ ] Añadir Vitest y pruebas unitarias de:
  - `formatters` (parseo es-VE existente),
  - `fees.calcFee` (none/fixed/percent/min),
  - `selectors` (saldos derivados, deudas, metas, reportes, anulados),
  - `localEngine` (mismos casos que RPC),
  - migración de datos locales v1→v2.

**Criterio de salida:** `npm run build` y `npm test` en verde; selectores cubren todos los cálculos que antes hacía `App.jsx`/`Dashboard.jsx`.

### Fase 3 — Cuentas y Dashboard

- [ ] Rediseñar `Dashboard.jsx` usando selectores (liquidez, ahorros, deudas, por cobrar, período con comisiones, recordatorios).
- [ ] Implementar gestión de cuentas con RPC:
  - crear cuenta con `opening_balance`/`opening_date`,
  - editar nombre y saldo inicial solo sin movimientos,
  - ajuste de saldo (`adjustment_in/out` con nota obligatoria),
  - archivar/restaurar (solo saldo 0), eliminar (solo sin patas).
- [ ] Eliminar `handleUpdateAccount`/`adjustAccountBalance` viejos y cualquier edición directa de saldo.
- [ ] Mostrar moneda `$ BCV` como opción de cuenta.
- [ ] Verificar skeletons, toasts de error reales y bloqueo de doble submit.

**Criterio de salida:** ninguna cuenta puede descuadrarse sin movimiento de ajuste visible; Dashboard reproduce los totales con datos migrados.

### Fase 4 — Movimientos

- [ ] Crear `MovementForm.jsx`, `MovementModal.jsx` y actualizar `Movements.jsx`.
- [ ] Implementar ingreso/gasto/transferencia/cambio con método + comisión automática y editable + vistas previas.
- [ ] Implementar anulación con motivo y "Mostrar anulados"; no permitir editar/borrar movimientos publicados.
- [ ] Historial con filtros ampliados, detalle de comisión/método/cuentas y CSV actualizado.
- [ ] Eliminar el campo `frequency` de la UI y del payload.
- [ ] Pruebas manuales de todos los casos de la tabla 2.3 y de anulación (saldo insuficiente al anular).

**Criterio de salida:** todo movimiento afecta saldos de forma derivada y aparece en el libro; ninguna comisión desaparece.

### Fase 5 — Deudas y Ahorros integrados

- [ ] Rediseñar `Debts.jsx`:
  - creación con cuenta opcional (crea `debt_borrow`/`debt_loan`) o "Solo registro",
  - estados y pagos derivados,
  - modal pagar/cobrar con cualquier cuenta, conversión, método/comisión, vista previa y "pagar/cobrar todo",
  - historial de movimientos vinculados, edición validada, archivar/restaurar/eliminar.
- [ ] Rediseñar `Savings.jsx`:
  - creación de meta sin saldo inicial,
  - aportar/retirar con cualquier cuenta y conversión, método/comisión, pendiente por reponer,
  - historial desde movimientos y anulación,
  - cerrar meta con cuenta destino (atómico) / archivar / eliminar.
- [ ] Reutilizar `MovementForm` en ambos módulos (sin formularios duplicados de monto/método/fecha).
- [ ] Probar escenarios cruzados: deuda USDT pagada desde Bs., deuda `$ BCV` desde Bs., aporte a meta USDT desde cuenta Bs., retiro con comisión, anulación de pago y de aporte.

**Criterio de salida:** pagos, cobros, aportes y retiros aparecen en Movimientos y reportes con su comisión; no hay saldos mutados fuera del ledger.

### Fase 6 — Configuración, reportes finales y limpieza

- [ ] Crear `PaymentMethodsSettings.jsx` dentro de `SettingsModal.jsx` (CRUD de métodos/comisiones con validaciones y vista previa de fórmula).
- [ ] Ajustar desglose de Dashboard para incluir fila "Comisiones y cargos" y excluir correctamente transferencias/deudas/ahorros/ajustes.
- [ ] Revisar categorías duplicadas existentes y degradar/limpiar en UI (o script opcional de dedupe); asegurar que "Comisiones y cargos" sea sistema (no editable/borrable).
- [ ] Eliminar código muerto: `adjustAccountBalance`, `handleDeleteTransaction` viejo, `handlePayDebt` viejo, `handleMoveSavings`/`handleDeleteSavingsMovement`/`handleDeleteGoal` viejos, referencias a tablas eliminadas.
- [ ] Actualizar `PROYECTO_CONTEXTO.md` con la nueva arquitectura, tablas, RPCs y archivos.
- [ ] Actualizar `supabase_schema.sql` con el esquema nuevo consolidado.
- [ ] Revisar accesibilidad/teclado/scroll lock de modales nuevos.
- [ ] `npm run build` y pruebas; prueba completa con datos reales migrados.

**Criterio de salida:** configuración de comisiones operativa, reportes coherentes, sin referencias a columnas/tablas viejas, documentación actualizada.

### Fase 7 — Control de voz

- [ ] Implementar `useSpeechRecognition.js` con detección de soporte, permisos, errores y cleanup.
- [ ] Implementar `voiceParser.js` con números en español, monedas, tipos, entidades difusas, comisión y fechas; pruebas unitarias con al menos 30 frases.
- [ ] Crear `VoiceMovementButton` + `VoiceDraftModal` que reutiliza `MovementForm` y exige confirmación; integrarlo en Movimientos y accesos desde Deudas/Ahorros.
- [ ] Fallback de texto dictado cuando no haya soporte de micrófono.
- [ ] (Opcional recomendado) Edge Function `parse-voice-command` con LLM y flag de activación; documentar secrets y privacidad.
- [ ] Probar en Chrome Android/escritorio y verificar comportamiento en Safari/Firefox (mensaje/fallback).

**Criterio de salida:** dictar una frase produce un borrador correcto o editable, nunca guarda sin confirmar, y la confirmación usa la misma RPC/validaciones que el formulario manual.

### Fase 8 — Opcionales posteriores (no bloquean el rediseño)

- [ ] **Recurrencia real:** tabla `recurring_rules` (plantilla de movimiento, frecuencia, próxima fecha, activa) + RPC `rpc_materialize_due_recurring` ejecutada al abrir la app / cron de Supabase; los movimientos generados guardan `recurring_rule_id`. No reutilizar el campo `frequency` del movimiento.
- [ ] **Presupuestos por categoría** sobre el libro nuevo (tabla `budgets` + selectores de período).
- [ ] **Sincronización offline de escrituras en la nube** (cola local con `client_id` idempotente); hoy el modo local es solo para sin sesión/Supabase.
- [ ] **Metas con aportes automáticos** ligados a ingresos.
- [ ] **Adjuntos/comprobantes** (Storage de Supabase) por movimiento.

---

## 7. Plan de pruebas

### 7.1 Unitarias (Vitest)

- `formatters.js`: parseo de montos es-VE, conversiones USDT/VES/USD_BCV, `daysUntil`.
- `fees.js`: none, fixed, percent con mínimo, redondeo, moneda incompatible.
- `selectors.js`: saldos con opening + legs, exclusión de anulados, deuda pagada/parcial/saldada, meta con pendiente por reponer, reporte de período con comisiones, filtros.
- `localEngine.js`: espejo de los casos RPC (ver 7.2).
- `voiceParser.js`: frases→borrador.

### 7.2 Matriz de escenarios RPC / integración (probar en Supabase y en local)

1. Ingreso en cuenta USDT con y sin comisión; saldo derivado correcto.
2. Gasto en Bs. con Pago Móvil 0.30% mín. 14 y con transferencia sin comisión; débito total correcto; reporte separa gasto y comisión.
3. Transferencia entre dos cuentas USDT: origen −monto, destino +monto−fee; no es gasto; comisión sí.
4. Cambio USDT→VES con fee 0.06 y tasa editada; destino recibe `(amount−fee)*rate`; cambio VES→USDT con fee y tasa.
5. Gasto que dejaría saldo negativo → rechazado con mensaje claro.
6. Deuda payable creada con cuenta (borrow): cuenta sube `total−fee`, deuda registrada; deuda histórica sin cuenta no mueve saldos.
7. Préstamo receivable creado desde cuenta (loan): cuenta baja `total+fee`; deuda receivable registrada.
8. Pago de deuda USDT desde cuenta VES (tasa) con comisión: cuenta baja `payment+fee`; deuda baja convertido; sobrepago rechazado; deuda queda `paid` al completar.
9. Cobro de deuda VES en cuenta USDT con comisión: cuenta sube `payment−fee`; deuda baja convertido.
10. Deuda `$ BCV` pagada desde cuenta VES y desde cuenta USD_BCV (crear cuenta USD_BCV).
11. Aporte a meta USDT desde cuenta VES: cuenta baja convertido + fee, meta sube monto; pendiente por reponer se reduce.
12. Retiro de meta USDT a cuenta VES con fee: meta baja, cuenta sube convertido − fee; marcar reponer aumenta pendiente.
13. Retiro mayor al saldo de la meta → rechazado.
14. Cerrar meta con saldo: crea retiro total y archiva; con saldo 0 sin movimientos borra; con movimientos archiva.
15. Anular ingreso/gasto/cambio/pago/aporte: saldos y estados derivados vuelven atrás; anulación que deja saldo negativo se rechaza; movimiento anulado no cuenta en reportes.
16. Reintento con mismo `client_id` devuelve el mismo movimiento sin duplicar.
17. Aislamiento RLS: usuario A no puede leer ni operar datos de usuario B; no puede insertar/actualizar/borrar directamente en tablas del libro.
18. Editar cuenta: opening_balance bloqueado con movimientos; moneda bloqueada; archivar con saldo ≠0 bloqueado.
19. Editar deuda con movimientos: moneda bloqueada, total no menor a pagado; eliminar con movimientos bloqueado, archivar permitido.
20. Migración: comparar saldos/pagados/metas derivados con respaldo `_backup_finanzas`; sin diferencias > 0.005.
21. Voz: frases ambiguas no guardan; borrador editable; confirmación usa RPC y crea movimiento con método/comisión correctos.

### 7.3 Pruebas manuales de UI

- Flujos completos en móvil y escritorio, teclado/Escape, doble clic en guardar, pérdida de red a mitad (error visible, sin duplicados al reintentar), cambio de tema, exportación CSV.

---

## 8. Corte, migración y rollback

1. **Antes:** backup de Supabase + export local + rama git. Confirmar staging si existe.
2. **Corte:** ejecutar `docs/MIGRACION_BD_REDISENO.sql` (transacción única). Inmediatamente desplegar frontend nuevo (mismo esquema; el frontend viejo no funcionará porque se eliminaron columnas/tablas viejas).
3. **Validación post-corte:** consultas de validación SQL + smoke test de RPCs + revisar Dashboard con datos reales.
4. **Rollback:**
   - Si el SQL falla: rollback automático de la transacción; no queda nada a medias.
   - Si ya se hizo commit y el frontend nuevo falla: restaurar backup de Supabase previo al corte (o usar `_backup_finanzas` para reconstruir tablas legacy con un script inverso) y desplegar el tag anterior del frontend. No borrar `_backup_finanzas` hasta cerrar el periodo de observación.
5. **Después:** monitorear durante unos días; luego actualizar documentación y eliminar backup solo con confirmación.

---

## 9. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Divergencia entre reglas SQL y motor local | Casos de prueba compartidos y revisión de paridad; el modo cloud siempre valida en RPC |
| Migración de datos históricos con rarezas (saldos editados, deudas sin pagos, metas con `to_replenish` desfasado) | `opening_balance` absorbe descuadres; conciliaciones explícitas para metas/deudas; consultas de validación y backup |
| Bloqueo de anulaciones que dejarían saldo negativo | Mensaje claro indicando ajustar/transferir primero; documentado como regla de integridad |
| Complejidad de tantos tipos de movimiento | `MovementForm` único + tabla de semántica + tests; los tipos de deuda/ahorro solo se exponen en sus módulos |
| Límites de Web Speech API | Parser determinista + fallback de texto + opción LLM en Edge Function; nunca dependencia crítica |
| RLS/privilegios mal configurados | Script SQL explícito con revokes/grants y prueba obligatoria con dos usuarios |
| Downtime en el corte | Ventana corta planificada; migración transaccional y despliegue inmediato |

---

## 10. Definición de "terminado"

- [ ] No existe ninguna escritura de saldos desde el frontend; todo sale de `movements` + `movement_legs`.
- [ ] Abonos, cobros, aportes, retiros, cambios y transferencias generan movimientos visibles con cuenta, método y comisión.
- [ ] Comisiones explícitas por método configurable y reportadas como gasto separado.
- [ ] Deudas y ahorros funcionan entre monedas distintas y con `$ BCV`.
- [ ] Anulaciones y ajustes mantienen integridad y auditoría.
- [ ] RLS y RPCs verificadas; tests unitarios y build en verde.
- [ ] Voz crea borradores editables y nunca guarda sin confirmación.
- [ ] Documentación (`PROYECTO_CONTEXTO.md`, `supabase_schema.sql`, plan y SQL) actualizada.
