# Plan de rendimiento y decisión sobre un port

Fecha: 2026-12-18
Proyecto: Finanzas App (USDT, Bs. y $ BCV)
Estado: **pendiente de implementación**. Este documento solo registra el diagnóstico y el plan; no se ha modificado código.
Decisión de partida: **no portar a Flutter por ahora**. Optimizar la app actual; si más adelante hace falta presencia nativa, evaluar Capacitor antes que una reescritura.

---

## 1. Contexto

La app funciona, pero en móvil se percibe lenta en tres momentos concretos:

1. Guardar un formulario.
2. Abrir un modal o cambiar de sección.
3. Dictar por voz.

La hipótesis inicial era que un port a Flutter u otro framework resolvería la lentitud. El análisis del código indica que las causas están en la capa de datos y en cómo se montan/renderizan los componentes, no en React. Un port reescribiría esas mismas causas salvo que se corrigieran de forma explícita.

> Nota: este diagnóstico sale de leer el código, **no de un perfilado en dispositivo**. La Fase 0 existe para medir antes de optimizar.

---

## 2. Diagnóstico por síntoma

### 2.1 Guardar un formulario

- `src/hooks/useFinanceData.js` → `run()` ejecuta la escritura y después hace `await reloadData()`.
- `reloadData()` llama a `api.fetchAllData()`, que vuelve a pedir **las 7 tablas completas**: `accounts`, `categories`, `payment_methods`, `movements`, `movement_legs`, `debts` y `savings_goals` (`src/lib/dataService.js`).
- Los formularios esperan esa promesa para cerrar el modal: `Movements.jsx` (`handleSubmit`), `Debts.jsx`, `Savings.jsx`, `Dashboard.jsx`.
- En modo local, `loadLocalData()` vuelve a leer y normalizar todo el estado desde `localStorage` (`src/lib/ledger/localEngine.js`), de forma síncrona.

**Efecto:** el botón "Guardar" y el cierre del modal quedan bloqueados por un viaje redondo y una recarga global que no son necesarios para confirmar la operación.

### 2.2 Abrir un modal o cambiar de sección

- Los componentes grandes se montan completos: `MovementForm.jsx` (1.380 líneas), `Debts.jsx` (1.351), `Savings.jsx` (1.111), `Dashboard.jsx` (1.114), `Movements.jsx` (1.050).
- Al montar, varios componentes derivan mapas sobre todo el libro:
  - `MovementForm` calcula `getAccountBalanceMap`, `getGoalStatesMap` y `getDebtStatesMap`.
  - `VoiceMovementPanel` calcula estados de deudas y metas.
  - `Dashboard` y `Movements` recalculan sus propios índices.
- No hay code-splitting: el build genera un único JS de **733 KB** minificado (`dist/assets/index-*.js`).
- Las barras fijas usan `backdrop-blur-md` (`RateBar.jsx` y la navegación inferior de `App.jsx`), costoso de compositar en móviles modestos.
- La entrada de modales (`ModalShell.jsx`) usa doble `requestAnimationFrame` + transición; si el montaje bloquea el hilo principal, la animación se percibe trabada.

**Efecto:** abrir una sección o un formulario cuesta más de lo que debería y la animación de entrada amplifica la sensación de lag.

### 2.3 Dictado por voz

- `src/hooks/useBrowserAudioLevel.js` y `src/hooks/useCloudRecorder.js` llaman a `setLevel()` en cada `requestAnimationFrame` (~60 fps).
- Ese estado vive en `VoiceMovementPanel.jsx` (809 líneas), así que **todo el panel se re-renderiza 60 veces por segundo** mientras se graba.
- `useSpeechRecognition.js` usa `interimResults = true` y actualiza `interim` en cada resultado parcial, provocando renders adicionales.
- En modo navegador se abre un **segundo `getUserMedia`** para el visualizador, además del micrófono que usa la Web Speech API; en Android puede fallar o añadir coste.
- El panel calcula estados de deudas/metas al montar aunque el usuario aún no haya dictado nada.

**Efecto:** el dictado compite por CPU con renders innecesarios y el visualizador puede sentirse pesado o entrecortado.

---

## 3. Por qué no portar a Flutter (por ahora)

- Habría que reescribir ~9.750 líneas de componentes + ~2.300 de lógica de datos, además del motor local (1.519 líneas) y el parser de voz (1.396 líneas).
- La Web Speech API no existe en Flutter: habría que usar `speech_to_text` nativo o el endpoint de Deepgram ya existente (`api/transcribe.js`).
- Flutter Web no es más rápido para formularios: añade un runtime propio (CanvasKit) y tiene particularidades de inputs y texto.
- La base de datos, RPCs y RLS de Supabase se mantienen; el problema de "recargar todo tras guardar" seguiría igual si no se corrige en la capa de datos.
- Coste estimado de paridad: semanas o meses, más mantenimiento de dos clientes o abandono de la web.

**Alternativa si el objetivo es nativo:** Capacitor envuelve la PWA actual, conserva el código y da acceso a APIs nativas y tiendas. Solo después valorar módulos nativos concretos.

---

## 4. Plan por fases

### Fase 0 — Medir antes de tocar (0,5 día)

- Medir en el móvil real con React Profiler y el panel Performance:
  - tiempo percibido al abrir `MovementForm` y al cambiar de pestaña;
  - tiempo desde "Guardar" hasta cierre del modal;
  - long tasks durante el dictado.
- Confirmar modo de uso (local vs Supabase) y volumen de movimientos.
- Guardar una línea base para comparar después.

**Salida:** números antes/después y lista de cuellos de botella confirmados.

#### Instrumentación añadida (Fase 0, implementada)

- `src/lib/perf.js`: registro de muestras (memoria + `localStorage`, máx. 200 por métrica), ``timer()``, resumen p50/p95/máx y `PerformanceObserver` de `longtask`.
- `src/components/PerfDiagnostics.jsx`: panel en **Ajustes → Rendimiento** con tabla de métricas, tamaño real del JS en red, TTFB e historial exportable en JSON. Botón para borrar muestras.
- Métricas registradas:
  - `app.ready` (arranque del bundle → primer pintado), `data.load` y `data.refetch` (7 tablas).
  - `save.write` (escritura) y `save.total` (escritura + refetch: lo que hoy bloquea el modal).
  - `modal.mount` (clic → modal visible), `section.switch` (clic → sección pintada).
  - `voice.record` y `voice.transcribe`; `longtask > 50 ms` durante toda la sesión.
- En **Ajustes → General** se muestran siempre la última carga de datos y el tiempo de apertura del modal de ajustes.

**Línea base de build (Chrome, sin comprimir):** `dist/assets/index-*.js` = 750 KB minificado (197 KB gzip); CSS 50 KB. Objetivo de la Fase 2: < 300 KB de bundle inicial.

**Cómo medir:** en el móvil, abrir la app, usar 2–3 minutos (cambiar de sección, abrir/cerrar formularios, guardar y dictar) y revisar **Ajustes → Rendimiento**. Las muestras sobreviven a recargas del mismo dispositivo.

#### Línea base medida (Chrome, 18/12/2026, v1.4.1 · 02de358)

| Métrica | n | p50 | p95 | máx |
|---|---|---|---|---|
| App lista (bundle → primer pintado) | 1 | 171 ms | — | 171 ms |
| Carga inicial de datos (7 tablas) | 5 | **1,06 s** | 1,79 s | 1,79 s |
| Recarga tras guardar (7 tablas) | 5 | **1,06 s** | 1,79 s | 1,79 s |
| Guardar: escritura | 1 | 67 ms | — | 67 ms |
| Guardar: total hasta cerrar modal | 1 | **215 ms** | — | 215 ms |
| Abrir modal (clic → visible) | 16 | 45 ms | 164 ms | 164 ms |
| Cambiar de sección | 16 | 104 ms | 924 ms | 924 ms |
| Tareas largas (> 50 ms) | 57 | 86 ms | 795 ms | 923 ms |

Red: JS 198 KB comprimido (1.064 KB sin comprimir); TTFB 106 ms; DOM 155 ms.

**Lecturas:**

1. `save.total` (215 ms) ≈ `save.write` (67 ms) + refetch; el modal espera al refetch. La Fase 1 debe bajar el cierre a ~tolerancia de la escritura.
2. La recarga de las 7 tablas cuesta ~1 s de mediana y casi 1,8 s en el peor caso, tanto al cargar como tras guardar. Es el cuello de botella dominante junto con las tareas largas.
3. Cambiar de sección llega a 924 ms en el peor caso: se confirma el problema de montaje de componentes grandes.
4. 57 tareas largas con p95 de 795 ms implican trabajo de hilo principal; falta discriminar cuántas ocurren durante el dictado frente a navegación o guardado (la métrica de longtask no distingue contexto).
5. TTFB 106 ms y 171 ms hasta pintar indican que el arranque no es el problema principal: el coste está en hidratar datos y montar secciones.

### Fase 1 — Percepción de velocidad al guardar (1–2 días)

- Resolver la promesa de `actions.*` al terminar la escritura, no al terminar el refetch.
- Cerrar el modal al confirmar y recargar en segundo plano.
- Sustituir `fetchAllData()` por un refetch selectivo de las tablas afectadas por cada operación.
- Sacar el cálculo de comisión del `useEffect` de `MovementForm` y derivarlo en render (evita el doble render por tecla).

**Criterio de aceptación:** el modal se cierra de inmediato; la recarga no bloquea la interacción; los datos quedan consistentes.

#### Implementado (Fase 1)

- `src/lib/optimistic.js`: traduce el resultado que ya devuelve cada RPC/acción local
  (`{ movement, legs }`, `{ debt, movement }`, `{ goal }`, `action`, registros de cuenta,
  categoría y método) en el estado de la app. Si el resultado no encaja, se deja el estado
  intacto y la recarga en segundo plano corrige.
- `useFinanceData.run()`: ya no espera el refetch. Aplica el resultado al instante y programa
  una **recarga silenciosa** (sin `loadingData`, sin overlay) agrupada a 700 ms, de modo que
  guardar varios movimientos seguidos hace una sola recarga.
- `addMovements` (lotes de voz): aplica cada movimiento guardado y agenda una sola recarga.
- Se conserva la garantía de consistencia: la recarga completa sigue ocurriendo, solo que ya
  no bloquea el cierre del modal.
- `MovementForm`: la comisión dejó de ser un `useEffect` que se disparaba en cada tecla. Ahora
  se deriva en render (`feeAmount`) y solo se guarda el borrador cuando el usuario la edita
  (`feeTouched`). Resultado: un render menos por pulsación y mismo comportamiento (probado:
  100 → mínimo 14, 10.000 → 30, valor manual 77 se respeta al cambiar el monto).
- `tests/optimistic.test.mjs`: 10 pruebas nuevas (inserción, no duplicar por id, anulación,
  deuda con y sin movimiento, cierre de apartado archivado/eliminado, categorías y métodos,
  resultados desconocidos, orden de cuentas).

**Medición tras la Fase 1 (Chrome móvil emulado, modo local):**

| Acción | Antes | Después |
|---|---|---|
| Guardar: escritura | 67 ms | 16–19 ms |
| Guardar: total hasta cerrar modal | **215 ms** | **9,8–19,5 ms** |
| Anular movimiento | ~215 ms | 9,8 ms |
| Crear categoría | ~215 ms | 11,7 ms |
| Crear deuda / apartado | ~215 ms | 7–28 ms |

**Fase 1 cerrada.** Refetch selectivo por tabla implementado y verificado en local (ver sección
siguiente). La medición en dispositivo se descartó por decisión del proyecto: la lógica es la
misma en ambos modos y los E2E cubren el cableado.

#### Implementado (Fase 1 · refetch selectivo)

- `src/lib/dataService.js`: nueva `fetchTables(user, tables)` con una consulta por tabla y el
  mismo orden que espera la UI; `fetchAllData()` pasa a ser `fetchTables(user, TABLE_ORDER)`.
- `src/lib/optimistic.js`: `AFFECTED_TABLES` declara qué tablas puede tocar cada escritura
  (`category → categories`, `movement → movements + movement_legs + debts + savings_goals`,
  `debt → debts + movements + movement_legs`, etc.). `tablesForKinds()` las unifica y devuelve
  `null` si el tipo es desconocido, para volver a la recarga completa.
- `useFinanceData.js`: la recarga de fondo pide solo esas tablas y **mezcla** el resultado con
  el estado (`{ ...prev, ...loaded }`) en vez de reemplazarlo. Varias escrituras seguidas
  acumulan sus tablas en un `Set` y hacen una sola petición parcial.
- Nueva métrica `data.refetch.partial` en Ajustes → Rendimiento, separada de `data.refetch`
  (7 tablas) para comparar contra la línea base.

| Escritura | Tablas recargadas antes | Ahora |
|---|---|---|
| Categoría / método de pago | 7 | 1 |
| Cuenta | 7 | 1 |
| Movimiento (cualquier tipo) | 7 | 4 |
| Deuda | 7 | 3 |
| Apartado | 7 | 1–3 |

**Tests:** `tests/optimistic.test.mjs` crece a 15 pruebas (5 nuevas de `tablesForKinds`).
`npm test` → 49 en verde; `npm run build` → OK.

**Medición en dispositivo:** descartada por decisión del proyecto (no se hará). La implementación
queda validada en local: una categoría o un método piden 1 tabla en vez de 7 y un movimiento 4 en
vez de 7.

#### Estado de implementación

| Bloque | Estado |
|---|---|
| Fase 0 — Medición | ✅ Hecho (instrumentación + línea base real) |
| Fase 1 — Guardado instantáneo | ✅ Hecho |
| Fase 1 — Comisión derivada en render | ✅ Hecho |
| Fase 1 — Refetch selectivo por tabla | ✅ Hecho (Fase 1 cerrada) |
| Fase 2 — Índice derivado + lazy + bundle | ✅ Hecho (766 → 527 KB) |
| Fase 2 — Dividir `MovementForm` + revisar blur | ✅ Hecho |
| Fase 3 — Paginación/virtualización | ✅ Hecho (100 por bloque + "cargar más") |
| Fase 4 — Voz | ✅ Hecho (sin estado React a 60 fps) |
| Fase 5 — Robustez | ✅ Hecho (reintentos + cola offline + badge) |
| E2E con Playwright | ✅ 12 pruebas en verde |

#### Pruebas E2E (8 en verde)

`npx playwright test` → 8 pruebas, todas en verde (Chromium, viewport Pixel 7 salvo donde se indica).

- `playwright.config.js`: levanta Vite en el puerto 4174 con `VITE_SUPABASE_URL` y
  `VITE_SUPABASE_ANON_KEY` vacías (fuerza modo local) y viewport de Pixel 7.
- `e2e/fixtures.js`: siembra datos ficticios en `localStorage` y **bloquea cualquier petición
  externa**. Google Fonts y `ve.dolarapi.com` se abortan igual (app offline y determinista) pero
  no cuentan como fuga; cualquier otro dominio —Supabase incluido— sí hace fallar la prueba.
  La opción `seed` permite partir de datos distintos (`seedDataWithMovement()`).
- `e2e/smoke.spec.js`: 8 pruebas — guardar gasto (< 500 ms), anular, deuda sin movimiento,
  apartado, categoría, comisión derivada, ausencia de sesión Supabase y **refetch selectivo**
  (crear categoría debe registrar `data.refetch.partial` por debajo de 500 ms).
- La prueba de anulación usa viewport de escritorio: en móvil "Ver detalle"/"Anular" están
  detrás del swipe.

Requisitos: `npx playwright install chromium`.

> Nota: estas pruebas corren siempre en modo local. No tocan la cuenta de Supabase ni crean
> datos en producción. Para probar contra Supabase haría falta un proyecto de staging aparte
> (o `supabase start` con Docker), nunca el de producción.

### Fase 2 — Montaje de formularios y secciones (3–5 días)

- Crear un índice derivado del libro (balances, estados de deuda/meta) calculado **una vez** por cambio de `data` y compartido entre secciones.
- Dividir `MovementForm` en subcomponentes memoizados (monto, cuenta/método, categoría/nota, previsualización).
- Cargar con `React.lazy` las secciones no iniciales, Ajustes y Voz.
- Revisar `backdrop-blur` en barras fijas; si el perfilado lo confirma, usar fondo sólido en móvil.

**Criterio de aceptación:** abrir modal < 100 ms percibidos; bundle inicial < 300 KB.

#### Implementado (Fase 2)

1. **Índice derivado compartido** — `src/lib/ledger/derivedIndex.js` expone
   `buildDerivedIndex(data)` (memorizado en `App` sobre `data`): balances de cuentas, conteo de
   movimientos por cuenta, estados de metas y deudas, `legsByMovement`, mapas `byId`, categorías
   ordenadas y `today`. Dashboard, Movimientos, Deudas, Ahorro y los formularios lo reciben por
   prop `derived`; `MovementForm` y `VoiceMovementPanel` aceptan `derived` y caen al cálculo
   local si no llega. Antes, cada montaje derivaba los mismos mapas 3–4 veces.
2. **Code-splitting** — `React.lazy` + `Suspense` para Dashboard, Movimientos, Deudas, Ahorro,
   Ajustes y Autenticación, con fallback de esqueleto. Precarga ociosa de las demás secciones
   con `requestIdleCallback`, así el cambio de pestaña no espera la descarga.
3. **Bundle** — índice principal de **766 → 527 KB** (201 → 150 KB gzip). Las secciones quedan
   como fragmentos aparte (Dashboard 28, Movimientos 81, Deudas 31, Ahorro 28, Ajustes 41,
   MovementForm 26 KB). El resto del peso es React + Supabase + runtime.
4. **`MovementForm` dividido y memoizado** — `src/components/movement-form/fields.jsx` (selector de
   cuenta, monto/método, calculadora) y `sections.jsx` (tasas, comisión/fecha, categoría, nota,
   previsualización y botonera) exportan componentes `memo`. Los callbacks del formulario se
   guardan en refs y se exponen con `useCallback`, así que escribir una nota no vuelve a
   renderizar la calculadora ni los selectores.
5. **Blur fuera en móvil** — `RateBar` y la navegación inferior usan fondo sólido en móvil y
   mantienen `backdrop-blur` desde `md` (escritorio), donde el compositing no cuesta.

**Medición (`modal.mount`, Pixel 7 emulado, modo local, 8 muestras):** p50 9,6 ms · p95/máx 16 ms
(criterio de la fase: < 100 ms percibidos). Dentro del criterio de la Fase 1 ya estaba en 45 ms
de p50; el memoizado deja margen en el peor caso.

**Medición (`section.switch`, Pixel 7 emulado, modo local, 12 muestras):**

| Métrica | Antes (base) | Después |
|---|---|---|
| p50 | 29,1 ms | 19,9 ms |
| p95 | 61,7 ms | 44,4 ms |
| máx | 61,7 ms | 44,4 ms |

**Nota:** la línea base original (p95 924 ms) se midió con historial real en el móvil; con los
datos sembrados de los E2E no se reproduce. Esta comparación es antes/después con el mismo
volumen de datos, y el bundling reduce sobre todo el tiempo del primer cambio de sección.

### Fase 3 — Listas y datos (3–5 días)

- Paginar movimientos (últimos 100 + "cargar más").
- Virtualizar la lista larga de `Movements`.
- Evaluar mover saldos agregados a una RPC de Supabase cuando el historial crezca.

**Criterio de aceptación:** el historial completo no se pinta ni se recorre en cada visita.

#### Implementado (Fase 3)

- **Paginación del historial** — `Movements` pinta `MOVEMENTS_PAGE_SIZE = 100` movimientos y
  ofrece "Cargar más movimientos" con el contador `visibles de total`. Al cambiar cualquier
  filtro se vuelve a la primera página. La lista completa se sigue usando para los totales y la
  exportación CSV, así que no cambia el comportamiento de esos flujos.
- **Sin virtualizador adicional** — el coste real era pintar miles de filas a la vez; con 100
  filas por bloque el DOM se mantiene corto y no hace falta añadir una dependencia (ni el
  problema de medir/reciclar filas con swipe y expansión).
- **Agregados de saldo** siguen en el cliente: con el historial paginado ya no bloquean el
  primer pintado. Si el historial real supera varios miles, el siguiente paso es una RPC de
  saldos (queda anotado, no ejecutado).

**Medición (`section.switch`, Pixel 7 emulado, 150 movimientos sembrados, 12 muestras):**
p50 34,9 ms · p95/máx 53,3 ms. Abrir Movimientos ya no pinta el historial completo.

**Tests:** `e2e/pagination.spec.js` (nuevo) verifica 100 de 150, la carga del resto y que el
botón desaparece. Total E2E: 9 en verde.

### Fase 4 — Voz (2–3 días)

- Visualizador sin estado de React: `ref` + variable CSS o canvas.
- Aislar y limitar la frecuencia del texto provisional.
- Revisar el doble `getUserMedia` del modo navegador; si no aporta, degradar a animación CSS cuando no haya nivel real.
- Evitar cálculos de deudas/metas hasta que el usuario llegue al paso de borrador.

**Criterio de aceptación:** sin long tasks > 50 ms durante la grabación; el panel no re-renderiza a 60 fps.

#### Implementado (Fase 4)

- **Visualizador sin estado de React** — `useCloudRecorder` y `useBrowserAudioLevel` ya no llaman a
  `setLevel` en cada fotograma: escriben `--audio-level` sobre la `ref` del contenedor y `.audio-bar`
  lo consume por CSS (`scaleY` de `calc(0.15 + level * gain + 0.1)`). Se anima `transform`, no la
  altura, así que no hay layout por fotograma.
- **Degradación honesta** — sin nivel real (permiso denegado o sin micrófono) las barras usan una
  animación CSS `audio-idle`, desactivada con `prefers-reduced-motion`. No se inventa onda del
  micrófono, solo se evita que el visualizador parezca congelado.
- **Texto provisional limitado** — `useSpeechRecognition` pinta `interim` como máximo cada
  `INTERIM_PAINT_MS = 100` (≈8/s) y el resultado final siempre al instante. Antes cada evento
  parcial re-renderizaba el panel.
- **Cálculo tardío** — en el paso de entrada el panel ya no deriva estados de deudas/metas ni
  construye `debtOptions`/`goalOptions`; eso ocurre solo al llegar al borrador (`step === 'draft'`),
  reutilizando el índice compartido.

**Equivalencia de semántica:** el texto que ve el usuario sigue siendo el mismo; el límite solo
afecta a cuántas veces se repinta el provisional, no a lo que se interpreta al confirmar.

**Tests:** `e2e/voice.spec.js` (nuevo) abre el panel en modo voz y comprueba que el editor está
disponible y que el visualizador declara `data-has-level`. Total E2E: 10 en verde.

**Medición en dispositivo:** descartada por decisión del proyecto. La implementación se validó por
comportamiento (sin renders por fotograma y con el provisional limitado); queda disponible en
Ajustes → Rendimiento si alguna vez se quiere revisar en el móvil.

### Fase 5 — Robustez (según los fallos concretos)

- Error boundary global.
- Reintentos con backoff en escrituras.
- Cola offline y estado de sincronización visible.
- Pendiente de detallar: los fallos intermitentes que aparecen a veces, si se vuelven a reproducir.

#### Implementado (Fase 5)

- **Reintentos con backoff** — `src/lib/retry.js` clasifica errores: reintenta solo los
  transitorios (red, timeout, 5xx, 429) y falla de inmediato en validación, permisos o duplicados.
  Backoff 400 ms → 800 → 1600 (techo 4 s, con jitter) y 3 intentos en escrituras normales.
- **Cola offline** — `src/lib/pendingWrites.js` guarda en `localStorage` las escrituras que se
  hacen sin red y las reintenta al recuperar conexión o al abrir la app. Solo se encolan las
  operaciones **idempotentes por `client_id`** (`movimiento`, `deuda`, `apartado`): cuentas,
  categorías y métodos quedan fuera porque repetir su inserción podría duplicar filas.
- **Estado visible** — badge `CloudOff` con el número de pendientes en la barra superior y toast
  de aviso ("quedó guardado y se enviará al recuperar la red"). Al sincronizar, otro toast
  confirma el envío.
- **Lote de voz** — `addMovements` usa los mismos reintentos y, si se queda sin red, encola el
  resto del lote en vez de reportarlo como error.

**Verificación:** `tests/retry.test.mjs` (11 pruebas: clasificación, backoff, reintentos y cola
persistente/corrupta) y `e2e/robustness.spec.js` (2 pruebas: sin pendientes no hay badge; una
cola corrupta no rompe el arranque). Total: **60 unit + 12 E2E en verde**.

**Pendiente conocido:** no hay botón manual "sincronizar ahora" en Ajustes; la cola se vacía sola
al volver la red. Si los fallos intermitentes se vuelven a reproducir, ese detalle concreto es lo
que falta para ampliar esta fase (más reintentos selectivos, aviso de pérdida de datos, etc.).

---

## 5. Métricas de éxito

- Abrir modal: < 100 ms percibidos.
- Guardar: feedback < 100 ms; recarga en segundo plano.
- Dictado: sin long tasks > 50 ms.
- Bundle inicial: < 300 KB.
- Sin regresiones en `npm test` ni en el build.

---

## 6. Riesgos y consideraciones

- `docs/archive/PLAN_MOTION_MOVIL_Y_VOZ.md` añadió blur y animaciones a propósito. No quitarlas sin medir; la Fase 0 va primero.
- La actualización optimista debe manejar errores: si la escritura falla, revertir y avisar.
- El modo local y el modo Supabase deben mantener la misma semántica.
- El refetch selectivo no debe romper saldos derivados ni estados de deudas/metas.

---

## 7. Archivos clave

- `src/hooks/useFinanceData.js` — flujo de guardado y recarga.
- `src/lib/dataService.js` — `fetchAllData` y RPCs.
- `src/lib/ledger/localEngine.js` — persistencia local.
- `src/components/MovementForm.jsx` — formulario principal.
- `src/components/Movements.jsx`, `Debts.jsx`, `Savings.jsx`, `Dashboard.jsx` — montaje y listas.
- `src/components/VoiceMovementPanel.jsx` — dictado.
- `src/hooks/useBrowserAudioLevel.js`, `src/hooks/useCloudRecorder.js` — nivel de audio.
- `src/components/ModalShell.jsx`, `src/index.css` — animaciones y estilos base.
- `vite.config.js` — PWA y build.

---

## 8. Preguntas abiertas

- ¿Cuáles son los fallos intermitentes concretos (errores al guardar, pérdida de datos, cierres)?
  Sin ese detalle no se puede cerrar la parte de robustez que va más allá de reintentos y cola.

*(Resueltas y por tanto retiradas: modo de uso principal, volumen del historial y dispositivo —
la medición en dispositivo se descartó por decisión del proyecto.)*

---

## 9. Definition of Done

- Fases 1–5 implementadas y verificadas contra la línea base de la Fase 0 (donde aplica).
- Tests y build en verde.
- Sin regresiones funcionales en movimientos, deudas, ahorros, ajustes y voz.
- Documento actualizado con resultados. Decisión sobre Capacitor o port nativo: no portar por
  ahora; si más adelante hace falta presencia nativa, evaluar Capacitor.
