# Plan: registro por voz de varios movimientos en una sola frase

Fecha: 2026-12-17
Proyecto: Finanzas App (USDT, Bs. y $ BCV)
Estado: **completado** (fases 1–5). `parseVoiceCommands`, `addMovements` y `VoiceBatchReview` implementados; tests en verde.
Relación: extiende `docs/archive/PLAN_MEJORAS_REGISTRO_VOZ.md` (fases 1–7 completadas). Sustituye el apartado pendiente "Aporte con varios movimientos en una frase".

---

## 0. Objetivo

Convertir el flujo actual de **una frase = un movimiento** en **una frase = N movimientos revisables**:

1. Cortar la transcripción en segmentos por verbos de acción y conectores.
2. Parsear cada segmento con el parser actual (`parseVoiceCommand`) sin reescribir sus reglas.
3. Mostrar una lista de borradores (tarjetas) revisables y editables.
4. Guardar en el orden correcto (cambios primero) con reporte de fallos por segmento.

Ejemplo objetivo:

> "Gasté 5$ a Vivian por un yogur, gasté 5$ a Celina por gasto hormiga, compré una comida de 30$ BCV, aboné 30 USDT a Maritza y cambié 30 USDT a 1089,32."

Debe producir 5 borradores:

| # | Tipo | Monto / moneda | Entidad | Nota |
|---|---|---|---|---|
| 1 | `expense` | 5 `$ BCV` | Vivian | yogur |
| 2 | `expense` | 5 `$ BCV` | Celina | gasto hormiga |
| 3 | `expense` | 30 `$ BCV` | — | comida |
| 4 | `debt_payment` | 30 `USDT` | Maritza | — |
| 5 | `exchange` | 30 `USDT` → 1089,32 | — | — |

---

## 1. Decisiones confirmadas

| Tema | Decisión | Motivo |
|---|---|---|
| Guardado | **Parcial** (aplica lo que pueda, reporta fallos) | La voz falla por segmento; perder 4 por 1 es peor. `client_id` ya es idempotente. |
| Orden | **Cambios primero, automático**, con aviso visible | Evita "saldo insuficiente" cuando el gasto depende del cambio. |
| UI | **Dentro del panel de voz actual** | No rompe el flujo ni la navegación existente. |
| Compatibilidad | 1 segmento = comportamiento actual exacto | Cero regresión. |
| Persistencia | Sin RPC nuevo en Supabase | `rpc_create_movement` ya es idempotente por `client_id`. |
| Alcance | Fases 1–5, evaluación de UI tras Fase 1 | Si el parser no convence en pruebas reales, se descarta sin UI. |

---

## 2. Diagnóstico del código actual

| Punto | Archivo | Problema para frases múltiples |
|---|---|---|
| Un solo borrador | `voiceParser.js` → `parseVoiceCommand` | Devuelve **un** `draft`. El resto de la frase se descarta. |
| Un solo tipo | `voiceParser.js` (~560) | Decide `draft.type` con la primera rama que coincide (`exchange` gana si dices "cambié"). |
| Entidades globales | `findByName(text, ...)` | Busca el nombre en **toda** la frase; con 3 personas gana el mejor score, no el de la cláusula. |
| Números globales | `extractNumbers(text)` | Saca todos los números y elige **uno** (el primero con moneda cercana). |
| Nota vacía | `draft.note = ''` | Se pierde "yogur", "gasto hormiga", "comida". |
| UI de un formulario | `VoiceMovementPanel.jsx` (~570) | Renderiza **un** `MovementForm` con `key` regenerada. |
| Guardado uno a uno | `useFinanceData.js` → `run` | Cada guardado dispara `reloadData()` completo. |
| Validación de saldo | `localEngine.js` → `applyCreateMovement` | Rechaza si la cuenta no tiene saldo **en ese instante** → el orden importa. |

---

## 3. Concepto clave: el gasto no "sale" del cambio

Un gasto y un cambio son **asientos independientes** sobre la misma cuenta:

- Cambio: `-30 USDT` en Binance + `+32.679,60 Bs.` en Banco (tasa dictada 1089,32).
- Gasto: `-5 $ BCV` convertido a Bs. con la **tasa BCV** vigente (no 1089,32).

Consecuencias:

- No hay que vincular movimientos. No existe `linked_movement_id` y no se va a crear.
- Sí hay que **ordenar**: cambios primero, para que los saldos validen.
- Las tasas no se heredan: `$ BCV` usa BCV; el cambio usa la tasa dictada.

---

## 4. Fases

### Fase 1 — Splitter + `parseVoiceCommands` (núcleo, sin UI)

Archivos: `src/lib/ledger/voiceParser.js`, `tests/core.test.mjs`

Nueva exportación `parseVoiceCommands(rawText, data)` → `{ segments: [...] }`.

Orden del algoritmo:

1. `normalizeSpeechText` (existente: minúsculas, sin tildes, corrige "be ce ve", "binan", "viletera"…).
2. `replaceNumberWords` **antes de cortar** → evita partir "cincuenta y tres".
3. **Corte primario por verbos de acción** (`gasté`, `gastar`, `compré`, `comprar`, `pagué`, `aboné`, `abonar`, `cambié`, `recibí`, `aporté`, `transferí`, `vendí`, `cobré`). Cada verbo inicia segmento. Es el método más robusto ante falta de comas.
4. **Corte secundario por conectores** (`también`, `además`, `aparte`, `luego`, `después`, `y luego`, `y también`, `otro/otra` + verbo).
5. **Corte terciario por puntuación** (`,` `;` `.`) si viene de la nube (Deepgram sí puntúa).
6. Limpieza del conector inicial de cada segmento ("además de abonar…" → "abonar…").
7. Cada segmento pasa a `parseVoiceCommand(trozo, data)` **sin cambios internos** → se reutiliza toda la lógica existente.

Guardas:

- Máximo **8 segmentos**; el sobrante se agrupa en el último con advertencia.
- Resultado de 1 segmento → comportamiento actual exacto.
- Segmento con menos de 2 palabras útiles → se fusiona con el anterior.

Salida por segmento: `transcript`, `draft`, `missing`, `warnings`, `confidence`, `dependsOn`.

### Fase 2 — Notas, categorías y dependencias

Archivo: `voiceParser.js`

- **Nota por segmento**: extraer tras `por` / `para` / `en`; nombre de persona tras `a` cuando no matchea deuda/apartado. Ej.: "5$ a Vivian por un yogur" → `"Vivian · yogur"`.
- **Categoría**: buscar por nombre dentro del segmento (ya funciona con "comida"). No heredar del segmento anterior.
- **Dependencia sugerida** (`dependsOn`): segmento sin cuenta explícita + moneda igual al destino de un `exchange` previo + cuenta origen en 0 → `dependsOn: [índice]`.
- **Confianza**: mantener fórmula actual; umbral `< 0.6` → "Por revisar".

### Fase 3 — Guardado por lote

Archivos: `src/hooks/useFinanceData.js` (opcional `src/lib/dataService.js`)

- Nueva acción `actions.addMovements(list)`:
  - Guarda secuencialmente con `api.createMovement` (cada uno con `client_id` estable).
  - Acumula `saved` y `failed: [{ index, error }]`.
  - Un **único** `reloadData()` al final.
  - Devuelve `{ saved, failed }` para pintar cada tarjeta.

### Fase 4 — UI de revisión por lotes

Archivos: `src/components/VoiceMovementPanel.jsx` (refactor) + nuevo `src/components/VoiceBatchReview.jsx`

- Con ≥2 segmentos, `VoiceMovementPanel` renderiza `VoiceBatchReview` en lugar del `MovementForm` directo.
- Tarjeta por segmento: tipo, monto, moneda, cuenta, entidad, nota; estado `Listo` / `Por revisar` / `Conflicto`.
- "Editar" abre el `MovementForm` existente para ese índice (sin persistir).
- Barra inferior: "Guardar N movimientos" + "Guardar uno por uno".
- Botón deshabilitado si quedan `missing` críticos (monto, cuenta, deuda, apartado).
- Aviso visible de reordenamiento ("2 cambios se aplicaron primero").

### Fase 5 — Pruebas

Archivo: `tests/core.test.mjs` + matriz manual.

Casos unitarios:

1. Frase del objetivo → 5 segmentos con tipos correctos.
2. "cincuenta y tres" no se corta.
3. Dos cambios seguidos mantienen orden relativo.
4. Un solo movimiento → idéntico al actual.
5. Tres gastos con notas distintas.
6. 9+ segmentos → recorte a 8 con advertencia.
7. `addMovements` con un fallo de saldo → 4 guardados, 1 reportado.

Manual: dictado real con Deepgram y con voz del navegador (la puntuación difiere).

---

## 5. Casos límite y decisión

| Caso | Decisión |
|---|---|
| "5 y 10 dólares" (dos montos, mismo movimiento) | No se corta: "y" solo corta si sigue un verbo. |
| "cincuenta y tres" | Seguro: números convertidos antes de cortar. |
| "uno a Vivian" (ordinal) | Se descarta el candidato sin marcador de moneda si otro lo tiene. |
| Dicción sin conectores: "gasté 5 compré 30" | Corte por verbos funciona. |
| Sin verbos ni comas | 1 segmento; aviso "no pude separar, revisa el texto". |
| Gasto sin saldo por orden | Se aplica tras el cambio o se marca en rojo con explicación. |
| Abono que supera el restante | Falla ese segmento; los demás continúan. |
| Cambio fallido con gastos dependientes | Dependientes quedan "en espera", no se intentan. |
| Puntuación distinta de Deepgram | El corte por verbos manda. |

---

## 6. Lo que NO se puede hacer

1. **Vincular un gasto a un cambio concreto**: no existe (ni se creará) esa relación; el modelo solo mueve saldos.
2. **Inventar la causalidad**: si no dices la cuenta, se deduce por moneda, no por historia.
3. **Convertir personas en deudas**: "Vivian" y "Celina" son notas. Si es deuda, hay que decirlo ("aboné a la deuda de Vivian").
4. **Garantizar parseo de frases largas y desordenadas**: a partir de ~6 operaciones el error crece aunque el splitter sea perfecto.
5. **Deshacer el lote de un clic** en v1: se anula movimiento por movimiento (ya existe `voidMovement`).

## 7. Lo que el usuario DEBE hacer

1. Dictar por operaciones cerradas: verbo + monto + entidad en cada una.
2. Nombrar la moneda cuando no sea obvia ("dólares BCV" ≠ "USDT" ≠ "bolívares").
3. Usar el verbo exacto para deudas ("aboné a la deuda de…").
4. Máximo ~5 operaciones por frase.
5. Poner pausas o comas.
6. Revisar la pantalla de confirmación antes de guardar.
7. No encadenar "y" + monto dentro del mismo movimiento.

---

## 8. Esfuerzo

| Fase | Horas |
|---|---|
| 1. Splitter + `parseVoiceCommands` + tests | 3–4 |
| 2. Notas / dependencias | 2 |
| 3. `addMovements` | 1 |
| 4. UI `VoiceBatchReview` | 4–5 |
| 5. Pruebas manuales navegador/nube | 2 |
| **Total** | **~1,5 jornadas** |

Riesgos: reconocedor sin comas (mitigado por corte por verbos), ordinales (mitigado por marcador de moneda), multi-guardado en nube (mitigado por lote).

---

## 9. ¿Vale la pena?

**Sí, por fases y con techo.**

- El caso de uso es real (5 operaciones en un dictado) y el parser se reutiliza casi entero.
- Fase 1 (~4 h) no toca UI: si no convence, se descarta sin daño.
- Techo: ~5–6 operaciones por frase; sigue siendo un borrador que se confirma, no guardado automático.

**Veredicto**: implementar Fase 1 primero y decidir la UI tras probarla con voz real.

---

## 10. Criterios de aceptación

1. La frase del objetivo produce 5 tarjetas con tipo, monto, moneda, entidad y nota correctos.
2. Una frase de un solo movimiento se comporta igual que antes (sin regresiones).
3. Los cambios se aplican antes que los gastos dependientes, con aviso visible.
4. Un fallo de saldo afecta solo a su tarjeta; las demás se guardan.
5. `npm test` en verde con los 7 casos nuevos y `npm run build` sin errores.
6. El dictado funciona tanto con voz del navegador como con Deepgram.

---

## 11. Próximo paso

Implementar **Fase 1** (parser + tests). Requiere cambiar de agente de Plan a implementación.
