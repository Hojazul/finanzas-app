# Plan: motion móvil, bottom sheets y nuevo flujo de voz

Fecha: 2026-12-17  
Proyecto: Finanzas App (USDT, Bs. y $ BCV)  
Commit base: `e9c59c5`  
Estado: **completado** (fases 1–8, veredicto `Approve` de `review-animations`). Commits `fdb3a99`…`6e9c99c` y `74bff04`. Pendiente solo el feel-check en teléfono físico.  
Skills usadas como pilares: `.agents/skills/find-animation-opportunities`, `.agents/skills/improve-animations`, `.agents/skills/review-animations` (filosofía de animación de Emil Kowalski)

---

## 0. Objetivo

1. Que la app deje de sentirse como “PC en móvil”: modales como bottom sheets, toasts con entrada/salida real, feedback al tocar y gestos coherentes.
2. Rediseñar el flujo de voz: botón verde con visualizador animado al grabar, cronómetro visible en **ambos** modos (nube y navegador), beep al iniciar, y solo dos botones (**Aceptar** / **Cancelar**).
3. No tocar lógica financiera, Supabase, RPCs ni el parser de voz. Solo UI/motion/estado de presentación.

### Decisiones ya confirmadas con el usuario

| Tema | Decisión |
|---|---|
| Animación del botón de voz | Recrear la idea del Lottie en verde con CSS/SVG (sin IconScout ni `lottie-react`) |
| Inicio de grabación | Tocar para iniciar; luego decidir con Aceptar / Cancelar |
| Alcance móvil | Toda la app, filtrado por las skills (solo feedback, sheets, toasts y gestos) |
| Íconos Aceptar / Cancelar | `Check` y `X` de Lucide con el mismo trazo que los de icons8 (no se descargan assets con licencia) |
| Sonido | Web Audio generado en runtime (sin archivo de audio) |

### Principios de las skills que mandan en este plan

- **Frecuencia primero.** Navegación principal y datos que se leen (100+/día) no se animan. Ocasional (modales, sheets, toasts, flujo de voz) sí.
- **Propósito explícito.** Toda animación debe ser feedback, indicación de estado, consistencia espacial o evitar un cambio brusco. “Queda bonito” no cuenta.
- **Easing:** entradas/salidas `ease-out` o curvas fuertes; movimiento en pantalla `ease-in-out`; color/hover `ease`; movimiento constante `linear`; **nunca `ease-in` en UI**.
- **Duración:** UI < 300 ms; modales/sheets/drawers 200–500 ms; toasts 400 ms `ease`.
- **Física:** nunca `scale(0)`; usar `scale(0.9–0.97)` + `opacity: 0`. Press feedback `scale(0.97)` en `:active`, 160 ms.
- **Interrumpibilidad:** transiciones/springs para UI dinámica (toasts, toggles, gestos); keyframes solo para pulso/loading.
- **Rendimiento:** `transform` y `opacity`; `transition-all` es hallazgo; `width`/`height` solo como excepción documentada (barras de progreso).
- **Accesibilidad:** `prefers-reduced-motion` deja movimiento más suave, **no cero** (conserva opacidad/color). Hover con movimiento solo en `(hover: hover) and (pointer: fine)`.
- **Asimetría:** la respuesta del sistema es rápida; la fase deliberada del usuario puede ser más lenta.

---

## 1. Diagnóstico del código actual

### 1.1 Dónde vive el motion hoy

| Zona | Archivo | Estado actual |
|---|---|---|
| Tokens | `src/index.css` | No existe ningún token de easing/duración; todo usa el `transition` por defecto de Tailwind |
| Loading bar | `src/index.css:96-127` | Único `@keyframes` + único `prefers-reduced-motion` |
| Modales | `Movements.jsx:785,933`, `Debts.jsx:1029,1259`, `Savings.jsx:753,862,911,1006`, `SettingsModal.jsx:146`, `AuthModal.jsx:48`, `Dashboard.jsx:556` | Overlay `fixed inset-0 flex items-center justify-center`; sin entrada/salida; en móvil se ven como ventana centrada de PC |
| Toasts | `src/components/Toast.jsx:17`, `src/hooks/useFinanceData.js:36-45` | Declara `transition` pero no hay estado `leaving`; nacen y mueren de golpe; remoción inmediata en `setTimeout` |
| Barras de progreso | `Dashboard.jsx:539`, `Savings.jsx:381`, `Debts.jsx:594` | `transition-all` (anima propiedades fuera de GPU) |
| Tabs | `App.jsx:154-170, 222-237`, `SettingsModal.jsx:194-210` | Cambio instantáneo; el subrayado de ajustes aparece de golpe |
| Swipe | `src/hooks/useSwipeActions.js:65-77`, `Savings.jsx:321`, `Debts.jsx:499`, `Movements.jsx:547` | Snap fijo 200 ms, sin umbral de velocidad ni fricción en bordes |
| Switch | `TagVisibilitySwitch.jsx:25-31` | `translate-x` sin token de easing |
| Botones | CTAs primarios de todas las vistas + `VoiceMovementPanel.jsx:505-533` | Sin `:active`; se sienten planos en táctil |
| Flujo de voz | `VoiceMovementPanel.jsx:424-586` | Mantener pulsado + candado + 3 botones (Fijar / Usar audio / Descartar); sin cronómetro en modo navegador; sin sonido; sin visualizador |
| Recorders | `src/hooks/useCloudRecorder.js`, `src/hooks/useSpeechRecognition.js` | Nube ya tiene `seconds` (interval 1 s) y límite 60 s; navegador no tiene timer; ninguno expone nivel de audio |

### 1.2 Hallazgos priorizados (`improve-animations`)

| # | Sev. | Categoría | Ubicación | Hallazgo | Arreglo |
|---|---|---|---|---|---|
| 1 | HIGH | Oportunidad perdida / física | Todos los modales (§1.1) | En móvil aparecen de golpe y centrados | Bottom sheet en `<640px`; centrado en `sm:`; entrar/salir con transición |
| 2 | HIGH | Interrumpibilidad / feedback | `Toast.jsx:17`, `useFinanceData.js:36-45` | Toast sin transición real | Estado `leaving` + `@starting-style`, 400 ms `ease` |
| 3 | MEDIUM | Cohesión/tokens | `index.css` | Sin tokens de motion | Añadir `--motion-*` |
| 4 | MEDIUM | Feedback | Botones primarios | Sin press feedback | `:active { transform: scale(0.97) }`, 160 ms |
| 5 | MEDIUM | Rendimiento | 3 barras de progreso | `transition-all` | Animarla solo `width` con `300ms var(--motion-ease-out)` |
| 6 | MEDIUM | Accesibilidad | `index.css:123` | Reduced motion solo cubre loading bar | Bloque global (ver Fase 1) |
| 7 | MEDIUM | Gestos | `useSwipeActions.js` | Snap fijo sin velocidad | Umbral `|dx|/dt > 0.11 px/ms`, 250 ms drawer, fricción en bordes |
| 8 | LOW | Easing | `index.css:120` | Loading `ease-in-out` en movimiento constante | `linear` |
| 9 | LOW | Estado | `SettingsModal.jsx:207` | Subrayado del tab aparece sin transición | `opacity` + `scaleX(0.5→1)`, 150 ms |

**Veredicto de la auditoría: `Block`.** El código actual incumple los estándares 1, 3, 4, 5, 7, 8 y 9 de `review-animations`. Por eso este plan es correctivo, no solo estético.

### 1.3 Oportunidades aprobadas (`find-animation-opportunities`)

| # | Ubicación | Hoy | Propósito | Frecuencia | Motion |
|---|---|---|---|---|---|
| 1 | `VoiceMovementPanel.jsx` | Idle → grabando cambia de golpe | Indicación de estado + feedback | Ocasional | Morph 220 ms; anillos de pulso 2 s `linear`; barras con nivel real del micrófono |
| 2 | Aceptar / Cancelar | No existen como flujo | Feedback | Ocasional | Press `scale(0.97)` 160 ms; sin animación de entrada propia; área táctil ≥ 44 px |
| 3 | Empty states del dashboard | Planos | Delight | Primera vez | `fade-up` 200 ms una sola vez por sesión, máximo 2 tarjetas (opcional, ver Fase 8) |

### 1.4 Descartado explícitamente (restraint)

| Candidato | Motivo del rechazo |
|---|---|
| Transición al cambiar de pestaña | Navegación principal, 100+/día |
| Stagger de tarjetas del dashboard al entrar | Datos que el usuario lee, decenas/día |
| Count-up de saldos | Datos financieros; nunca |
| Hover con escala en móvil | Falso hover al tocar; solo `:active` |
| Animar los dígitos del cronómetro | Datos que se leen; actualización instantánea con `tabular-nums` |
| Halo “respirando” en el botón idle | Atrae atención sin indicar estado |
| Onda decorativa con animación fija | Adorno; la onda debe reflejar el nivel real |
| Usar el Lottie de IconScout | Licencia + peso; se recrea la idea en CSS/SVG |

---

## 2. Tokens y base de motion

**Archivo:** `src/index.css`

Añadir en `:root` (prefijo `motion-` para no chocar con el namespace `--ease-*` de Tailwind v4):

```css
--motion-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
--motion-ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
--motion-ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
```

Reglas base:

```css
html { -webkit-tap-highlight-color: transparent; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
  /* Excepción: mantener opacidad/color informativos con duración corta */
  .motion-fade { transition-duration: 150ms !important; }
}
```

Notas:

- El bloque global apaga movimiento (pulso, barras, desplazamientos) pero las transiciones de opacidad/color siguen siendo percibidas si se declaran con `.motion-fade` (o se hace override por componente).
- No usar `scale(0)` en ningún lado.
- El `@keyframes loading-bar` pasa de `ease-in-out` a `linear` (movimiento constante).
- Alturas de sheets con `dvh` y `env(safe-area-inset-bottom)`.

---

## 3. Fases (orden de ejecución recomendado)

Las fases están numeradas por orden lógico de dependencia (1 es prerrequisito de todas). El orden de ejecución recomendado se detalla en §7: **1 → 6 → 2 → 3 → 4 → 5 → 7 → 8** (voz primero, luego lo global). Cada fase se puede entregar y verificar por separado.

### Fase 1 — Base de motion y accesibilidad

**Archivos:** `src/index.css`

- Tokens `--motion-ease-out`, `--motion-ease-in-out`, `--motion-ease-drawer`.
- Bloque global `prefers-reduced-motion` (arriba).
- Cambiar `loading-bar` a `linear`; quitar el `@media` local que solo ajustaba esa animación.
- Añadir utilidades/clases de apoyo si hacen falta:
  - `.press` → `transition: transform 160ms var(--motion-ease-out)` y `:active { transform: scale(0.97) }`.
  - `.sheet-enter` / `.sheet-leave` (ver Fase 4).
  - `.toast-enter` / `.toast-leave` (ver Fase 5).
  - `@keyframes motion-pulse` (anillos de voz), `@keyframes motion-fade-up` (opcional, Fase 8).
- `html { -webkit-tap-highlight-color: transparent; }`.

**Criterio de aceptación:** build OK; DevTools con reduced-motion activado elimina pulso/desplazamientos pero conserva cambios de opacidad.

---

### Fase 2 — Bottom sheets en móvil (corrige “se ve como PC”)

**Archivos:** `Movements.jsx` (modal registrar y modal anular), `Debts.jsx` (2 modales), `Savings.jsx` (4 modales), `SettingsModal.jsx`, `AuthModal.jsx`, `Dashboard.jsx` (modal gestionar cuentas).

Patrón objetivo (móvil `<640px`):

- Overlay: `fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-xs sm:items-center sm:p-4`.
- Panel: `w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-2xl border border-border bg-surface px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-xl sm:rounded-2xl sm:p-6`.
- Asa visual en móvil (solo `sm:hidden`): barra de `36×4px` centrada arriba, `rounded-full bg-border`.
- **Entrada/salida (transición, no keyframes):**
  - Panel: `transform: translateY(100%)` + `opacity: 0` → `translateY(0)` + `opacity: 1`; duración `300ms`; easing `var(--motion-ease-drawer)`; en `sm:` centrado, `scale(0.97)` + `opacity: 0` → `scale(1)` + `opacity: 1`, `220ms var(--motion-ease-out)`.
  - Backdrop: `opacity: 0 → 1`, `200ms var(--motion-ease-out)` en entrada; salida ligeramente más corta (`180ms var(--motion-ease-out)`) manteniendo `ease-out`.
  - Uso de `@starting-style` para la entrada; salida con estado `closing` en un hook común.
- **Closing controlado:** crear hook `src/hooks/useModalTransition.js` (nuevo) que exponga `{ mounted, closing, requestClose }`: al cerrar marca `closing`, espera la duración de salida (250–300 ms) y desmonta. Todos los modales lo usan para que la salida exista de verdad. Cierre por backdrop, X, Escape y botón Cancelar pasan por `requestClose`.
- Bloqueo de scroll con `useLockBodyScroll` ya existente (mantener). En los modales que no lo usan, verificar que lo tengan (`Dashboard.jsx:89`, `Movements.jsx:79`, `Savings.jsx:96`, `AuthModal.jsx:7`, `SettingsModal.jsx:73` ya lo usan; revisar `Debts.jsx`).
- `transform-origin: center` es correcto en modales; no cambiarlo.
- Reduced motion: sin `translateY`; solo opacidad 150 ms.

**Criterio de aceptación:** en 390×844 cada modal sube desde abajo, se puede cerrar y se ve la salida; en escritorio sigue centrado; sin overflow horizontal; el scroll del fondo no se mueve.

---

### Fase 3 — Toasts con entrada/salida real

**Archivos:** `src/components/Toast.jsx`, `src/hooks/useFinanceData.js`, `src/index.css`.

- `useFinanceData.addToast`: cada toast lleva `id`; al expirar (4 s) o al hacer click en cerrar se marca `leaving: true` y se elimina **después de 400 ms** (no inmediato).
- `dismissToast(id)` hace lo mismo (marca `leaving` y programa la remoción).
- `Toast.jsx`:
  - Contenedor igual (`bottom-20` en móvil, `sm:bottom-6 sm:right-6`).
  - Toast: `transition: transform 400ms ease, opacity 400ms ease` (Sonner-style: 400 ms `ease` es la excepción documentada).
  - Entrada: `@starting-style { opacity: 0; transform: translateY(100%) }` (móvil desde abajo, mismo borde por el que sale).
  - Salida (`leaving`): `opacity: 0; transform: translateY(100%)`.
  - No usar keyframes (debe ser interrumpible si se apilan/descartan rápido).
  - Botón cerrar: área táctil ≥ 32×32 px; `:active` press.
  - Reduced motion: solo opacidad 150 ms.
- Ancho del toast en móvil: `w-full max-w-sm` como hoy; verificar que el texto largo no rompa layout.

**Criterio de aceptación:** dos toasts seguidos se apilan sin saltos; cerrar uno no reinicia la animación del otro; el toast desaparece suave por el mismo borde por el que entró.

---

### Fase 4 — Feedback al tocar y barras de progreso

**Archivos:** `src/index.css` (clase `.press`), CTAs primarios de `App.jsx`, `Movements.jsx`, `Debts.jsx`, `Savings.jsx`, `SettingsModal.jsx`, `AuthModal.jsx`, `VoiceMovementPanel.jsx`, `Dashboard.jsx`, `MovementForm.jsx`, `TagVisibilitySwitch.jsx`, `Toast.jsx`, `RateBar.jsx`, `RemindersBell.jsx`.

- Botones primarios y elementos pulsables principales:
  - `transition: transform 160ms var(--motion-ease-out)` (junto a color de fondo/opacidad actual).
  - `:active { transform: scale(0.97) }`.
  - No añadir hover-scale en móvil. Tailwind v4 ya gatea `hover:` con puntero fino; no meter `hover:scale-*` en táctil.
  - Elementos deshabilitados: no escalar si `disabled` (`active:scale` solo con `enabled:` o clase condicional).
- Barras de progreso (`Dashboard.jsx:539`, `Savings.jsx:381`, `Debts.jsx:594`):
  - Sustituir `transition-all` por `transition-[width] duration-300 ease-[var(--motion-ease-out)]` (o clase CSS `.progress-fill`).
  - Solo se anima `width` (excepción documentada para barras de progreso); el resto de propiedades no.
- Subrayado del tab de `SettingsModal.jsx:207`:
  - `transform-origin: left`; aparecer con `opacity` + `scaleX(0.5 → 1)`, `150ms var(--motion-ease-out)`.
- Switch `TagVisibilitySwitch.jsx:25-31`: `transition: transform 220ms var(--motion-ease-out)` en el pulgar; mantener el color de fondo.
- Eliminar cualquier `transition-all` restante (grep).

**Criterio de aceptación:** en táctil cada CTA responde al tocar; ninguna barra anima propiedades distintas de `width`; no hay `transition-all` en `src/`.

---

### Fase 5 — Swipe con velocidad y tokens

**Archivos:** `src/hooks/useSwipeActions.js`, `Savings.jsx:321`, `Debts.jsx:499`, `Movements.jsx:547`.

- Registrar `lastX`, `lastT` en `handleTouchMove` y calcular velocidad al soltar: `v = Math.abs(dx) / Math.max(1, dt)`.
- Criterio de apertura: `start.offset > actionWidth / 2 || v > 0.11` px/ms (umbral de velocidad de la skill) — con dirección correcta (hacia apertura).
- Snap: transición `transform 250ms var(--motion-ease-drawer)` en las tarjetas (mantener la ausencia de transición mientras `isDragging`).
- Fricción en bordes: si `start.base + dx > actionWidth`, el excedente se multiplica por `0.2` (no pasa de `actionWidth` visible); en negativo igual (se permite un rebote pequeño y vuelve a 0 al soltar) — mínimo: no moverse más allá de `actionWidth` con resistencia, sin rebote elástico complejo.
- Multi-touch: ignorar `touches` extra una vez que `drag` está activo.
- Reduced motion: el gesto sigue funcionando (es funcional), pero el snap no anima desplazamiento; se aplica el estado final.

**Criterio de aceptación:** un flick corto abre la tarjeta; arrastrar apenas un poco y soltar la cierra; no hay saltos al abrir una y cerrar otra; probar en teléfono real.

---

### Fase 6 — Nuevo flujo de voz (la prioridad del usuario)

**Archivos:** `src/components/VoiceMovementPanel.jsx`, `src/hooks/useCloudRecorder.js`, `src/hooks/useSpeechRecognition.js`, `src/lib/audioFeedback.js` (nuevo), `src/index.css`.

#### 6.1 Estado y máquina de estados

Sustituir el bloque de grabación basado en mantener pulsado/candado/deslizar por:

- `idle` → botón circular verde grande (72 px) estático, icono `Mic`, texto “Toca para dictar”; press `scale(0.97)`.
- `starting` → al tocar, feedback inmediato “Preparando micrófono…” (punto/opacidad), botón deshabilitado; si el permiso tarda, el usuario ya vio respuesta.
- `recording` → visualizador + cronómetro + 2 botones.
- `transcribing` (solo modo nube) → “Transcribiendo…” spinner + cronómetro congelado; botones deshabilitados.
- `error` → mensaje claro + Reintentar / volver a idle sin perder el texto previo.

Reglas:

- Eliminar: `holdRef`, `holdActive`, `holdProgress`, `locked`, `discardConfirm`, listeners táctiles de hold, detección `isTouchDevice` para el gesto, botones “Fijar”, “Usar audio”, “Descartar”, “Sí, descartar”.
- Eliminar el flujo de “desliza hacia arriba para cancelar” y el `suppressClickRef`.
- Un toque en el botón inicia la grabación (modo nube o navegador según `useCloud` actual, sin cambiar la preferencia).
- **Cancelar:** aborta y descarta sin transcribir (`cloud.reset()` / `speech.reset()`), vuelve a `idle`, conserva el texto que ya estuviera en el textarea antes de grabar.
- **Aceptar:** en nube, `cloud.stop()` → transcribe → cuando llegue `transcript`, se concatena con el texto previo y se abre el borrador/`handleParse` automáticamente (comportamiento actual al detener). En navegador, `speech.stop()`; el texto de `speech.transcript` se muestra en el textarea y el usuario pulsa “Interpretar comando” (o, si se confirma que en ambos modos debe pasar directo al borrador, usar el mismo `handleParse` al terminar; **decisión por defecto: mantener el comportamiento actual de cada modo**, sin auto-guardar nunca).
- Escape en escritorio = Cancelar (mantener).

#### 6.2 Cronómetro en ambos modos

- Nuevo hook o helper `useElapsedSeconds(active)` con `performance.now()` y `setInterval(250 ms)` solo para refrescar la UI; el valor mostrado se deriva de `Math.floor((now - start)/1000)`. No acumular con `elapsed += 1`.
- Formato `m:ss` (ej. `0:03`, `1:00`), `tabular-nums`, `aria-hidden="true"` (el anuncio accesible es solo “Grabando” al iniciar y “Grabación detenida” al detener, no cada segundo).
- En modo nube respetar el límite de 60 s ya existente (`useCloudRecorder.js:3,211-216`); al llegar, detener y pasar a `transcribing`.
- En modo navegador el timer corre mientras `speech.listening || speech.starting` (o desde el toque hasta Aceptar/Cancelar). Si el reconocimiento del navegador termina solo (`onend`), el timer se detiene y el estado vuelve a idle conservando el texto.
- `useCloudRecorder` ya expone `seconds`; puede quedarse como fuente de verdad o unificarse con el helper. El límite de 60 s y `maxSeconds` se muestran como barra fina opcional o texto `0:12 / 1:00`.

#### 6.3 Visualizador verde + nivel real de audio

- **Sin Lottie, sin dependencias nuevas.**
- Mientras graba, el botón se transforma (morph 220 ms `var(--motion-ease-out)` en tamaño/radio/opacidad; nunca `scale(0)`) en un círculo verde con:
  - **Anillos de pulso:** 2 anillos concéntricos con `@keyframes motion-pulse` (scale 1 → 1.6, opacity 0.5 → 0, `2s linear infinite`, segundo anillo con `animation-delay: 1s`). `transform` + `opacity` únicamente. `prefers-reduced-motion`: sin anillos, queda el círculo y el punto.
  - **Barras de onda:** 5 barras centradas; cada una escala en `scaleY` según el nivel real del micrófono (0.15 → 1). Actualización por `requestAnimationFrame` leyendo `AnalyserNode.getByteTimeDomainData` (o `getByteFrequencyData`) del stream de `getUserMedia`; suavizado exponencial (lerp 0.25) para que no vibre nervioso. En modo nube el stream ya existe en `useCloudRecorder` (`streamRef`); hay que exponer `level` o el `AnalyserNode`. En modo navegador Web Speech API **no** expone el stream: usar un `AnalyserNode` propio con un segundo `getUserMedia({ audio: true })` solo mientras graba (o, si el navegador lo permite compartir, reutilizar; si falla el segundo permiso, degradar a barras con animación mínima `scaleY` estática — nunca fingir onda si no hay nivel). Documentar esta limitación.
  - **Punto de grabación:** punto rojo/verde parpadeando con `opacity` (1 s `ease-in-out infinite alternate`), se detiene con reduced motion.
  - Texto “Grabando” (y “Preparando micrófono…” en `starting`).
- Cronómetro pequeño debajo o al lado del visualizador, `text-xs tabular-nums text-ink-muted`.

#### 6.4 Botones Aceptar / Cancelar

- Solo dos botones visibles durante `recording` (y deshabilitados en `transcribing`):
  - **Cancelar:** botón circular/rounded-xl con icono `X`, `aria-label="Cancelar grabación"`, fondo `bg-surface` borde `border-negative/40`, texto/ícono `text-negative`; área táctil ≥ 44×44 px.
  - **Aceptar:** botón con icono `Check`, `aria-label="Aceptar grabación"`, `bg-accent text-accent-ink`, área táctil ≥ 44×44 px.
- Sin animación de entrada propia para los botones (son controles); solo press feedback `scale(0.97)` 160 ms.
- Mientras `transcribing`, ambos `disabled` con `opacity-50` y spinner en Aceptar.
- El resto de controles del panel (campo de texto editable, “Usar voz precisa / del navegador”, “Interpretar comando”, “Seguir dictando”, “Limpiar”) se mantienen fuera del bloque de grabación como hoy, sin cambios de lógica.

#### 6.5 Sonido (`src/lib/audioFeedback.js` nuevo)

- Web Audio API puro, sin archivos:
  - `playStart()`: beep corto 880 Hz, 90 ms, tipo sine, ganancia con rampa 0 → 0.08 → 0 en 90 ms.
  - `playAccept()`: dos tonos ascendentes cortos (660 → 990 Hz, 70 ms cada uno) o un beep más grave; ganancia ≤ 0.08.
  - `playCancel()`: tono descendente suave (440 → 300 Hz, 100 ms).
- `AudioContext` se crea/desbloquea dentro del gesto del usuario (en el handler del toque inicial) para evitar bloqueo en iOS/Safari; si no está disponible o `resume()` falla, se ignora silenciosamente.
- Respetar `prefers-reduced-motion` no aplica al sonido; opcionalmente ofrecer silencio si el usuario lo pide (no implementar setting por ahora).
- Opcional Android: `navigator.vibrate?.(20)` al iniciar, `(10)` al aceptar; guardar con try/catch.

#### 6.6 `useCloudRecorder` y `useSpeechRecognition` (cambios mínimos)

- `useCloudRecorder`:
  - Exponer `level` (0..1) suavizado por rAF mientras `recording` (o exponer el stream/analyser para que el panel lo lea). Limpiar el analyser/rAF en `cleanup()` y al cambiar de sesión (`sessionRef`).
  - Verificar que `reset()` detiene tracks y limpia timer/rAF.
  - No cambiar el contrato de `start`, `stop`, `reset`, `transcript`, `error`, `uploading`.
- `useSpeechRecognition`:
  - No añadir timer aquí si se usa el helper `useElapsedSeconds` en el panel (más simple). Si se añade, debe limpiarse en `reset()` y `onend`.
  - No cambiar el parser ni el manejo de error/fallback de idioma.
  - Para nivel en modo navegador: NO tocar el hook; el panel abre/cierra su propio `AnalyserNode` en un efecto cuando `isRecording && !cloudActive`.
- Accesibilidad: `aria-live="polite"` en un `<span className="sr-only">` que anuncie “Grabando” al iniciar, “Transcribiendo” al aceptar y “Grabación cancelada” al cancelar; nunca cada segundo.

**Criterio de aceptación:**
- Tocar el micrófono inicia grabación (nube y navegador) con beep y cronómetro contando `0:00, 0:01…`.
- Durante la grabación solo hay 2 botones (X y ✓).
- Cancelar no deja texto nuevo ni llamada a `/api/transcribe`.
- Aceptar en nube transcribe y abre el borrador; en navegador detiene y deja el texto en el campo editable (comportamiento actual).
- Llegar a 60 s detiene y transcribe sin quedar colgado.
- Con reduced motion no hay anillos/barras animadas, pero sí punto, estado y cronómetro.
- En teléfono real el área táctil se siente cómoda y no hay selección de texto/menú contextual al pulsar.

---

### Fase 7 — Empty states (opcional, baja prioridad)

**Archivos:** `Dashboard.jsx` (u componente de empty state si existe), `src/index.css`.

- Solo si el usuario quiere delight en el primer uso: `fade-up` 200 ms `var(--motion-ease-out)` la primera vez por sesión, máximo 2 tarjetas contenedoras; no animar los datos dentro.
- Usar transición/@starting-style, no keyframes para algo que pueda re-renderizarse.
- Reduced motion: solo opacidad.

**Criterio de aceptación:** no compite con la lectura de datos; desaparece en recargas siguientes de la sesión.

---

## 4. Archivos por fase

| Fase | Archivos | Tipo de cambio |
|---|---|---|
| 1 | `src/index.css` | Tokens, reduced motion, loading linear, clases base |
| 2 | `src/hooks/useModalTransition.js` (nuevo), `Movements.jsx`, `Debts.jsx`, `Savings.jsx`, `SettingsModal.jsx`, `AuthModal.jsx`, `Dashboard.jsx` | Sheets, asa, entrada/salida, closing controlado |
| 3 | `Toast.jsx`, `useFinanceData.js`, `index.css` | Estado `leaving`, transición 400 ms, remoción diferida |
| 4 | `index.css`, botones primarios de todas las vistas, 3 barras de progreso, `SettingsModal.jsx`, `TagVisibilitySwitch.jsx` | Press feedback, quitar `transition-all`, subrayado tab, switch |
| 5 | `useSwipeActions.js`, `Savings.jsx`, `Debts.jsx`, `Movements.jsx` | Velocidad, snap 250 ms drawer, fricción |
| 6 | `VoiceMovementPanel.jsx`, `useCloudRecorder.js`, `useSpeechRecognition.js`, `src/lib/audioFeedback.js` (nuevo), `index.css` | Flujo de voz nuevo completo |
| 7 | `Dashboard.jsx`, `index.css` | Empty-state fade opcional |
| 8 | — | Verificación final y revisión con `review-animations` |

---

## 5. Qué NO se toca (límites de alcance)

- Lógica de datos, `dataService.js`, `localEngine.js`, RPCs de Supabase, esquema SQL, `useFinanceData` (salvo el manejo de `leaving` de toasts).
- `voiceParser.js`, `voiceKeyterms.js`, `VoiceBatchReview.jsx`, `MovementForm.jsx` (salvo clases de press feedback).
- El gesto de swipe sigue siendo funcional; solo se ajusta su física.
- No añadir dependencias (ni `lottie-react`, ni `framer-motion`, ni assets de IconScout/icons8).
- No animar navegación principal, datos numéricos ni tarjetas del dashboard.

---

## 6. Verificación

### Mecánica

- `npm test` → tests existentes en verde.
- `npm run build` → sin errores.
- `grep -rn "transition-all" src/` → 0 resultados.
- DevTools Animations panel al 10% para:
  - sheet de voz y de ajustes (entra desde abajo en móvil, centrado en escritorio, sin `scale(0)`);
  - toast entrando/saliendo por el mismo borde;
  - botón de voz: morph 220 ms + pulso `linear` 2 s + barras con nivel;
  - cancelar no dispara red (`/api/transcribe` no aparece en Network); aceptar sí en modo nube.

### Capturas

Levantar `npm run dev` y capturar con Firefox headless a **360×800, 390×844 y 412×915**:

1. Modal de voz idle (botón verde estático).
2. Modal de voz grabando (anillos/barras, cronómetro, solo X y ✓).
3. Bottom sheet de ajustes y de registrar movimiento.
4. Toast visible en móvil.
5. Dashboard en 390×844 (sin overflow horizontal; revisar también el wrap de “Neto: +0,00 USDT” ya detectado antes).

### Feel-check en dispositivo real (obligatorio para gestos)

- Swipe de tarjeta en Deudas/Movimientos/Ahorros: flick corto abre; arrastrar poco no abre; abrir una cierra la otra.
- Bottom sheet: se siente como iOS (curva drawer), cierre fluido por backdrop/X/Escape.
- Flujo de voz en Android/Chrome (nube) y en navegador con Web Speech:
  - beep audible y no molesto;
  - cronómetro arranca en 0 y avanza sin saltos;
  - barras reaccionan al hablar;
  - 60 s corta y transcribe;
  - cancelar descarta de inmediato.
- Toggle `prefers-reduced-motion` en DevTools y en el teléfono (si se puede): se conserva feedback/color/opacidad, se elimina movimiento.

### Compuerta final (`review-animations`)

Al terminar el diff, revisar contra los 10 estándares y emitir veredicto `Approve` o `Block`. Se considera terminado solo con `Approve`, capturas revisadas y feel-check en teléfono.

---

## 7. Orden recomendado y fases

**Orden recomendado (mayor impacto / menor riesgo primero):**

1. **Fase 1 — Base de motion y accesibilidad** (`index.css`). Desbloquea todo lo demás.
2. **Fase 6 — Nuevo flujo de voz.** Es lo que más molesta al usuario y lo que motivó el rediseño.
3. **Fase 2 — Bottom sheets en móvil.** El cambio más grande para dejar de verse como PC.
4. **Fase 3 — Toasts con entrada/salida real.**
5. **Fase 4 — Press feedback, progreso y switch.**
6. **Fase 5 — Swipe con velocidad y tokens.**
7. **Fase 7 — Empty states (opcional).**
8. **Fase 8 — Verificación, capturas y compuerta `review-animations`.**

> Nota: si se prefiere un único flujo lineal sin saltos de prioridad, ejecutar 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8. La única restricción real es que 1 va primero y 8 al final.

### Resumen de fases

| Fase | Nombre | Prioridad | Depende de |
|---|---|---|---|
| 1 | Base de motion y accesibilidad | Alta | — |
| 2 | Bottom sheets en móvil | Alta | 1 |
| 3 | Toasts con entrada/salida | Alta | 1 |
| 4 | Press feedback, progreso, switch y tab | Media | 1 |
| 5 | Swipe con velocidad | Media | 1 |
| 6 | Nuevo flujo de voz | **Máxima** | 1 |
| 7 | Empty states (opcional) | Baja | 1 |
| 8 | Verificación y compuerta final | Alta | 1–7 |

---

## 8. Riesgos y notas

- **Permiso de micrófono en iOS/Safari:** el `AudioContext` debe crearse dentro del handler del toque; el segundo `getUserMedia` del modo navegador puede pedir permiso de nuevo en algunos navegadores — si falla, degradar barras sin fingir onda.
- **Web Speech API no da nivel de audio:** documentado en §6.3; no bloquea el flujo, solo el visualizador en ese modo.
- **Transcripción nube:** al aceptar, el texto llega de forma asíncrona (`cloud.transcript` en `useEffect`); el estado `transcribing` debe permanecer hasta que llegue o falle, y el cronómetro debe congelarse al pisar Aceptar.
- **Toasts apilados:** la remoción diferida de 400 ms debe comprobar que el toast sigue existiendo antes de quitarlo; si entra otro mientras tanto, no reiniciar animaciones existentes.
- **Modales anidados:** Ajustes → Auth; ambos son sheets independientes; al abrir Auth sobre Ajustes, el z-index debe mantener Auth encima (`z-50` ya compartido; valorar `z-[60]` para el segundo).
- **`dvh`:** usar `max-h-[92dvh]` para evitar saltos con la barra de direcciones móvil.
- **Sin cambios de lógica financiera:** cualquier bug descubierto fuera de motion/UI se anota aparte, no se arregla en este plan.
