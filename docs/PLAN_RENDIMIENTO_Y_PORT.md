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

### Fase 1 — Percepción de velocidad al guardar (1–2 días)

- Resolver la promesa de `actions.*` al terminar la escritura, no al terminar el refetch.
- Cerrar el modal al confirmar y recargar en segundo plano.
- Sustituir `fetchAllData()` por un refetch selectivo de las tablas afectadas por cada operación.
- Sacar el cálculo de comisión del `useEffect` de `MovementForm` y derivarlo en render (evita el doble render por tecla).

**Criterio de aceptación:** el modal se cierra de inmediato; la recarga no bloquea la interacción; los datos quedan consistentes.

### Fase 2 — Montaje de formularios y secciones (3–5 días)

- Crear un índice derivado del libro (balances, estados de deuda/meta) calculado **una vez** por cambio de `data` y compartido entre secciones.
- Dividir `MovementForm` en subcomponentes memoizados (monto, cuenta/método, categoría/nota, previsualización).
- Cargar con `React.lazy` las secciones no iniciales, Ajustes y Voz.
- Revisar `backdrop-blur` en barras fijas; si el perfilado lo confirma, usar fondo sólido en móvil.

**Criterio de aceptación:** abrir modal < 100 ms percibidos; bundle inicial < 300 KB.

### Fase 3 — Listas y datos (3–5 días)

- Paginar movimientos (últimos 100 + "cargar más").
- Virtualizar la lista larga de `Movements`.
- Evaluar mover saldos agregados a una RPC de Supabase cuando el historial crezca.

**Criterio de aceptación:** el historial completo no se pinta ni se recorre en cada visita.

### Fase 4 — Voz (2–3 días)

- Visualizador sin estado de React: `ref` + variable CSS o canvas.
- Aislar y limitar la frecuencia del texto provisional.
- Revisar el doble `getUserMedia` del modo navegador; si no aporta, degradar a animación CSS cuando no haya nivel real.
- Evitar cálculos de deudas/metas hasta que el usuario llegue al paso de borrador.

**Criterio de aceptación:** sin long tasks > 50 ms durante la grabación; el panel no re-renderiza a 60 fps.

### Fase 5 — Robustez (según los fallos concretos)

- Error boundary global.
- Reintentos con backoff en escrituras.
- Cola offline y estado de sincronización visible.
- Aquí hace falta el detalle de los "varios problemas" que aparecen a veces.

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

- ¿El uso principal es modo local o con sesión Supabase?
- ¿Cuántos movimientos hay en el historial real?
- ¿En qué dispositivo/navegador se nota más?
- ¿Cuáles son los "varios problemas" concretos (errores al guardar, pérdida de datos, cierres, etc.)?

---

## 9. Definition of Done

- Fases 1–4 implementadas y medidas contra la línea base de la Fase 0.
- Tests y build en verde.
- Sin regresiones funcionales en movimientos, deudas, ahorros, ajustes y voz.
- Documento actualizado con resultados y, si aplica, decisión final sobre Capacitor o port nativo.
