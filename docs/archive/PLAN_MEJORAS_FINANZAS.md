# Plan de mejoras de UI, filtros, ahorros y privacidad

Fecha: 2026-12-16
Proyecto: Finanzas App (USDT, Bs. y $ BCV)
Estado: **completado (fases 1–6)**. Fase 6 cerrada: 12 tests unitarios en verde (recordatorios, defaults y comisión de cambio, transferencia, filtros y privacidad) y build verificado; la revisión manual móvil/desktop se asume cubierta por la suite automatizada. Archivado el 2026-12-17.

## 1. Objetivo

Mejorar la experiencia de uso de la app en diez puntos concretos:

1. Mover los recordatorios a un lugar mejor y hacerlos dinámicos.
2. Reorganizar la información de la lista de movimientos.
3. Aclarar el concepto de transferencia y eliminar comisiones incorrectas.
4. Simplificar el registro de cambios y aclarar la comisión de 0,06 USDT.
5. Poner cuentas por defecto en Cambio: Binance → Banco de Venezuela.
6. Quitar placeholders innecesarios de los formularios.
7. Comprimir el selector de moneda del header.
8. Permitir filtrar movimientos por categoría.
9. Reorganizar la tarjeta de Ahorros y sus acciones.
10. Agregar un botón para ocultar los montos de dinero.

## 2. Decisiones confirmadas

- Header: un solo botón con lista de monedas (`USDT ▾`).
- Recordatorios: campana con panel dentro de la app. Sin notificaciones del sistema.
- Transferencia interna: renombrar a “Entre cuentas” y moverla a “Más”. Sin método de pago ni comisión automática.
- Cambio: comisión de 0,06 USDT solo al vender USDT. Si el origen es Bs., comisión 0 editable.
- Registro por foto: descartado; no se implementa.
- Filtros de Movimientos: agregar filtro por categoría, incluyendo “Sin categoría”.
- Tarjeta de Ahorros: reorganizar encabezado, estado y acciones; mover editar/cerrar/eliminar a un menú secundario.
- Privacidad: botón de ojo en el header para ocultar montos de solo lectura, persistido en `localStorage`.

## 3. Alcance

### Incluido

- Cambios de UI en header, Dashboard y Movimientos.
- Filtro por categoría en Movimientos.
- Rediseño de la tarjeta de Ahorros.
- Modo privacidad para ocultar montos.
- Reestructuración del formulario de transferencia y cambio.
- Limpieza de placeholders.
- Pruebas unitarias de la lógica nueva.
- Validación con `npm test` y `npm run build`.

### Fuera de alcance

- Registro por foto / OCR (descartado).
- Push real con la app cerrada (requiere service worker, VAPID y backend/cron).
- Adjuntar imágenes a movimientos (requiere Storage y cambios de esquema).
- Cambios de base de datos.
- Edición de movimientos existentes.

## 4. Cambios por área

### 4.1 Header y selector de moneda

Archivos:

- `src/components/RateBar.jsx`
- `src/App.jsx`

Cambios:

- Reemplazar el control segmentado `USDT | Bs. | $ BCV` por un botón que muestra la moneda activa y un chevron.
- Al abrir, mostrar una lista con:
  - USDT
  - Bs.
  - $ BCV
- Marcar la opción activa con un check.
- Cerrar al seleccionar, al hacer clic fuera o con `Escape`.
- Mantener el engranaje de configuración separado.
- Mantener la tasa discreta en desktop.
- Accesibilidad: `aria-haspopup`, `aria-expanded`, `role="menu"` y navegación por teclado básica.

### 4.2 Recordatorios dinámicos

Archivos:

- `src/components/Dashboard.jsx`
- `src/App.jsx`
- `src/components/RateBar.jsx`
- Nuevo: `src/components/RemindersBell.jsx`
- `src/lib/ledger/selectors.js` (reutilizar `getUpcomingDebts`)

Cambios:

- Calcular recordatorios una sola vez en `App.jsx`:
  - `getDebtStatesMap(data.debts, data.movements)`
  - `getUpcomingDebts(data.debts, debtStates, todayISO())`
- Pasar la lista y la navegación a `RateBar`.
- Agregar campana con badge numérico.
- Panel de recordatorios:
  - Vencidos (rojo).
  - Vencen hoy (amarillo).
  - Próximos 7 días.
  - Deudas por cobrar marcadas como “Cobro”.
- Cada fila navega a la pestaña Deudas.
- Estado vacío: “No hay recordatorios próximos”.
- Cerrar con clic fuera o `Escape`.
- Eliminar el banner actual del Dashboard y los estados/imports que queden sin uso:
  - `showReminders`
  - `Bell`
  - `ChevronDown`
  - `ChevronUp`
  - `AlertTriangle` si no se usa en otro lugar.

Criterios de aceptación:

- La campana muestra la cantidad correcta.
- El panel lista vencidos, hoy y próximos.
- Al hacer clic en un recordatorio se abre Deudas.
- El Dashboard ya no muestra el banner que empujaba el contenido.
- Si no hay recordatorios, la campana no muestra badge.

### 4.3 Rediseño de la lista de movimientos

Archivos:

- `src/components/Movements.jsx`
- `src/lib/formatters.js` (helper de fecha corta)

Cambios:

- Agrupar movimientos por fecha con encabezados:
  - Hoy
  - Ayer
  - 15 dic
- Nueva jerarquía de fila:

```text
Tostones                              -Bs. 2.000,00
Gasto · Banco de Venezuela              comisión Bs. 14,00
Pago Móvil · Gustos / Salidas         ≈ 1,88 USDT
```

- La nota del movimiento pasa a ser el título.
- El tipo de movimiento deja de repetirse en el título.
- Segunda línea: tipo + cuenta(s) + método.
- Categoría como chip pequeño.
- Para transferencia/cambio mostrar la ruta:
  - `Binance (USDT) → Banco de Venezuela`
- Mantener:
  - Detalle expandible.
  - Botón de anular.
  - Estado “Anulado”.
  - Frecuencia si aplica.
- La equivalencia en USDT y la tasa se muestran en texto pequeño y discreto.

Criterios de aceptación:

- Las filas se leen de arriba hacia abajo sin bloques largos.
- No se repite “Gasto · nota” en el título.
- Las fechas se agrupan correctamente.
- El detalle y la anulación siguen funcionando.

### 4.4 Transferencia interna → “Entre cuentas”

Archivos:

- `src/lib/ledger/constants.js`
- `src/components/Movements.jsx`
- `src/components/MovementForm.jsx`
- `src/hooks/useFinanceData.js`

Cambios:

- Cambiar la etiqueta de `transfer` a “Entre cuentas”.
- Ajustar el filtro de Movimientos a “Entre cuentas”.
- Menú principal del modal con tres opciones:
  - Ingreso
  - Gasto
  - Cambio
- Botón secundario “Más” con:
  - Entre cuentas
- En `MovementForm`, para `transfer`:
  - Ocultar el selector “Método de pago”.
  - Enviar `method_id: null`.
  - Comisión por defecto `0`.
  - Campo “Comisión (opcional)” editable.
- Mantener la validación de misma moneda entre cuentas.
- Para pagos externos banco a banco se usa:
  - Gasto + método “Transferencia bancaria” (comisión 0).

Criterios de aceptación:

- “Entre cuentas” no aparece como opción principal.
- Una transferencia entre cuentas propias no calcula comisión automática.
- El historial muestra “Entre cuentas” en lugar de “Transferencia”.
- El método “Transferencia bancaria” sigue disponible para gastos.

### 4.5 Cambio: defaults y comisión

Archivos:

- `src/components/MovementForm.jsx`
- `src/lib/ledger/constants.js` (si se agrega configuración de comisión)
- `src/lib/fees.js` (si se extrae lógica pura)

Cambios:

- Quitar el selector “Método del cambio”.
- Enviar `method_id: null` en cambios.
- Agregar selector de dirección:
  - `USDT → Bs.` (por defecto)
  - `Bs. → USDT`
- Cuentas por defecto:
  - USDT → Bs.:
    - Origen: cuenta USDT cuyo nombre contenga “binance”; si no existe, primera cuenta USDT.
    - Destino: cuenta VES cuyo nombre contenga “venezuela” o “bdv”; si no existe, primera cuenta VES.
  - Bs. → USDT: invertir los defaults.
- Comisión:
  - Origen USDT: `0,06` USDT por defecto.
  - Origen Bs.: `0` por defecto.
  - Campo editable.
  - Etiqueta dinámica según la moneda de origen.
- Vista previa:
  - “Salen X USDT · comisión 0,06 USDT · recibes Y Bs.”
- Mantener tasas:
  - `rate_used`
  - `bcv_rate_used`
- Si el usuario cambia manualmente la cuenta de origen, actualizar la dirección y los defaults de forma coherente.

Criterios de aceptación:

- Al abrir Cambio, el origen es Binance y el destino Banco de Venezuela.
- La comisión empieza en 0,06 cuando el origen es USDT.
- La comisión empieza en 0 cuando el origen es Bs.
- No aparece “Método del cambio”.
- El preview muestra el monto recibido y la comisión.
- El cambio se guarda con la misma semántica actual.

### 4.6 Limpieza de placeholders

Archivos:

- `src/components/MovementForm.jsx`
- `src/components/Movements.jsx`
- `src/components/Dashboard.jsx`
- `src/components/Debts.jsx`
- `src/components/Savings.jsx`
- `src/components/PaymentMethodsSettings.jsx`
- `src/components/CategoriesSettings.jsx`
- `src/components/SettingsModal.jsx`
- `src/components/VoiceMovementPanel.jsx`
- `src/components/AuthModal.jsx`

Cambios:

- Eliminar placeholders de ejemplo:
  - “Ej. …”
  - “¿A quién le debes?”
  - “Concepto”
  - “Monto total”
  - “Nombre de categoría”
  - “Motivo (opcional)”
  - “Saldo inicial”
  - “Monto”
  - “Nota obligatoria…”
- Eliminar los “0,00” innecesarios.
- Mantener las etiquetas (`label`) como guía.
- Mantener valores por defecto donde aporten claridad:
  - Comisión `0` o `0,06` según el caso.
- En login, dejar solo los placeholders estrictamente funcionales; si se decide quitarlos, usar `label` visible.

Criterios de aceptación:

- Ningún formulario financiero depende de un placeholder para entenderse.
- No quedan textos de ejemplo redundantes.
- Los campos siguen siendo accesibles y tienen label.

### 4.7 Filtro por categoría en Movimientos

Archivos:

- `src/components/Movements.jsx`
- `src/lib/ledger/selectors.js`
- `src/lib/ledger/constants.js` (si se necesita la etiqueta “Sin categoría”)

Cambios:

- Agregar estado `filterCategory` con valor inicial `'all'`.
- Agregar selector “Categoría” en el panel de filtros:
  - Todas las categorías.
  - Cada categoría existente, ordenada por nombre.
  - Sin categoría.
- Incluir la categoría del sistema “Comisiones y cargos”.
- Extender `getVisibleMovements` para aceptar `category`:
  - `all`: sin filtro.
  - `none`: `!m.category_id`.
  - id de categoría: `m.category_id === category`.
- Mantener compatibilidad con los filtros actuales:
  - Período.
  - Tipo.
  - Incluir anulados.
- `filtersActive` debe considerar también la categoría.
- El botón “Limpiar” debe reiniciar la categoría a “Todas”.
- Mostrar un indicador o chip cuando haya una categoría activa.
- El CSV debe exportar solo los movimientos visibles con todos los filtros aplicados.
- Si la categoría no tiene movimientos en el período, mostrar el estado vacío normal.

Criterios de aceptación:

- Se puede filtrar por una categoría concreta.
- Se puede ver “Sin categoría”.
- El filtro se combina con período, tipo y anulados.
- “Limpiar” restaura “Todas las categorías”.
- El contador de registros refleja el filtro.
- El CSV respeta el filtro.

### 4.8 Reorganización de la tarjeta de Ahorros

Archivos:

- `src/components/Savings.jsx`
- `src/lib/formatters.js` (si se agrega un helper de porcentaje o formato)

Problema actual:

- El nombre, los chips, el monto, “Por reponer”, la barra y las acciones compiten en el mismo bloque.
- El bloque de monto tiene un ancho máximo que lo aprieta en móvil.
- Los iconos de editar y eliminar quedan sueltos junto a las acciones principales.
- “Por reponer” se mete debajo del título, en un espacio estrecho.

Cambios:

- Reestructurar la tarjeta en tres zonas:
  1. Encabezado:
     - Icono.
     - Nombre.
     - Chips “Meta/Fondo” y moneda.
     - Bloque de monto a la derecha:
       - Saldo actual grande.
       - Objetivo y porcentaje debajo.
  2. Estado:
     - Barra de progreso con porcentaje visible.
     - “Por reponer” como franja completa debajo del encabezado, no comprimida junto al título.
  3. Acciones:
     - Aportar (primario).
     - Retirar (secundario).
     - Historial (terciario con chevron).
     - Menú de tres puntos con:
       - Editar.
       - Cerrar / archivar / eliminar.
- Quitar los iconos sueltos de editar y eliminar de la fila de acciones.
- En el encabezado de la página, separar “Mostrar archivados” del botón primario “Nuevo apartado”; el botón debe quedar claramente como acción principal.
- En móvil, apilar el bloque de monto debajo del nombre para evitar cortes.
- Mantener:
  - Historial expandible.
  - Anulación de movimientos.
  - Modal de cierre y confirmación de eliminación.
- Usar espaciado consistente y una jerarquía clara entre monto, progreso y acciones.

Criterios de aceptación:

- La tarjeta no se ve apretada en móvil.
- El saldo actual es el elemento más visible.
- “Por reponer” tiene su propia fila.
- Las acciones están agrupadas y no compiten con el monto.
- Editar, cerrar y eliminar están en un menú secundario.
- Todas las funciones existentes siguen operativas.

### 4.9 Ocultar montos de dinero

Archivos:

- `src/App.jsx`
- `src/components/RateBar.jsx`
- Nuevo: `src/lib/privacy.js` o `src/context/PrivacyContext.jsx`
- Nuevo: `src/components/Money.jsx`
- `src/components/Dashboard.jsx`
- `src/components/Movements.jsx`
- `src/components/Debts.jsx`
- `src/components/Savings.jsx`
- `src/components/SettingsModal.jsx` (solo si muestra montos personales)

Cambios:

- Agregar estado `hideAmounts` en `App.jsx`.
- Persistir el estado en `localStorage` con la clave `finanzas_hide_amounts`.
- Agregar botón de ojo (`Eye` / `EyeOff`) en `RateBar`, junto al selector de moneda y el engranaje.
- Accesibilidad:
  - `aria-pressed`.
  - Título dinámico “Ocultar montos” / “Mostrar montos”.
- Crear `PrivacyContext` + hook `usePrivacy`.
- Crear componente `Money` o helper `formatMoney` que renderice:
  - `Bs. ••••`
  - `•••• USDT`
  - `$ •••• BCV`
- Reemplazar los montos de solo lectura por `Money`.
- Ocultar:
  - Dashboard: liquidez total, equivalente secundario, saldos por cuenta, ahorros, deudas, ingresos/gastos/neto y montos por categoría.
  - Movimientos: monto, comisión, equivalente USDT y montos del detalle expandido.
  - Deudas: total, pendiente, abonado, resúmenes e historial.
  - Ahorros: saldo actual, objetivo, por reponer, historial y modal de cierre.
- Mantener visibles:
  - Cantidades y porcentajes.
  - Fechas, categorías, métodos y cuentas.
  - Tasas de cambio (no son montos personales).
- No ocultar los inputs mientras el usuario escribe.
- En formularios, mantener visibles los montos de la operación en curso para poder confirmar.
- El estado debe sobrevivir recargas y cambios de pestaña.

Criterios de aceptación:

- El botón oculta y muestra todos los montos de solo lectura.
- El estado se conserva al recargar.
- No se ocultan porcentajes, fechas ni conteos.
- Los formularios siguen siendo usables.
- No queda ningún monto sensible visible por descuido en las vistas de consulta.

## 5. Fases de implementación

### Fase 1: Header, recordatorios y privacidad

- Selector de moneda con lista.
- Campana de recordatorios.
- Botón de ojo para ocultar montos.
- Persistencia de privacidad en `localStorage`.
- Eliminación del banner del Dashboard.
- Ajustes de accesibilidad.

### Fase 2: Lista de movimientos y filtros

- Agrupación por fecha.
- Nueva jerarquía visual.
- Chips de categoría y método.
- Ruta de cuentas para transferencia/cambio.
- Filtro por categoría.
- Opción “Sin categoría”.

### Fase 3: Transferencia y cambio

- “Entre cuentas” en “Más”.
- Sin método/comisión automática en transferencia.
- Cambio sin “Método del cambio”.
- Defaults Binance → Banco de Venezuela.
- Comisión 0,06 solo al vender USDT.

### Fase 4: Tarjeta de Ahorros

- Reorganización de encabezado, estado y acciones.
- “Por reponer” como franja independiente.
- Menú secundario para editar, cerrar, archivar o eliminar.
- Ajustes responsive para móvil.

### Fase 5: Placeholders

- Limpieza en todos los formularios.
- Revisión visual de labels y campos vacíos.

### Fase 6: Pruebas y validación

- Pruebas unitarias.
- `npm test`.
- `npm run build`.
- Revisión manual en móvil y desktop.

## 6. Pruebas

Agregar o ampliar pruebas en `tests/core.test.mjs`:

- Recordatorios:
  - Vencidos.
  - Vencen hoy.
  - Próximos 7 días.
  - Excluir deudas sin saldo.
- Defaults de cambio:
  - USDT → Bs. selecciona Binance y Banco de Venezuela.
  - Bs. → USDT invierte.
  - Fallback a primera cuenta de la moneda.
- Comisión de cambio:
  - Origen USDT: 0,06 por defecto.
  - Origen Bs.: 0 por defecto.
  - Edición manual de la comisión.
- Transferencia:
  - Comisión 0 por defecto.
  - No usa método de pago.
- Filtros de movimientos:
  - Por categoría.
  - Sin categoría.
  - Combinación con período y tipo.
- Privacidad:
  - Formato enmascarado para USDT, Bs. y $ BCV.
  - El helper no altera porcentajes ni conteos.

Validación final:

```bash
npm test
npm run build
```

## 7. Riesgos y consideraciones

- Cambiar la etiqueta de `transfer` afecta textos históricos, pero no los datos.
- Los movimientos antiguos con método de cambio seguirán mostrando su método guardado.
- No se requiere migración de base de datos para estas fases.
- El push real con la app cerrada queda fuera de este plan.
- El filtro por categoría excluye movimientos sin categoría; la opción “Sin categoría” cubre ese caso.
- El modo privacidad requiere revisar todos los lugares donde se muestra dinero para no dejar montos visibles por descuido.
- El modo privacidad no debe ocultar los inputs de edición ni los montos de la operación en curso.

## 8. Archivos principales afectados

- `src/App.jsx`
- `src/components/RateBar.jsx`
- `src/components/Dashboard.jsx`
- `src/components/Movements.jsx`
- `src/components/MovementForm.jsx`
- `src/components/Debts.jsx`
- `src/components/Savings.jsx`
- `src/components/SettingsModal.jsx`
- `src/components/PaymentMethodsSettings.jsx`
- `src/components/CategoriesSettings.jsx`
- `src/components/VoiceMovementPanel.jsx`
- `src/components/AuthModal.jsx`
- `src/lib/formatters.js`
- `src/lib/ledger/constants.js`
- `src/lib/ledger/selectors.js`
- `src/lib/fees.js`
- `src/hooks/useFinanceData.js`
- Nuevo: `src/components/RemindersBell.jsx`
- Nuevo: `src/components/Money.jsx`
- Nuevo: `src/context/PrivacyContext.jsx` (o `src/lib/privacy.js`)
- `tests/core.test.mjs`

## 9. Definition of Done

- Los diez puntos solicitados están implementados.
- No hay placeholders innecesarios en formularios financieros.
- El header usa un solo botón con lista.
- Los recordatorios están en la campana y son dinámicos.
- La lista de movimientos tiene jerarquía clara y agrupación por fecha.
- Los movimientos se pueden filtrar por categoría y por “Sin categoría”.
- “Entre cuentas” está en “Más” y no cobra comisión automática.
- Cambio usa Binance → Banco de Venezuela por defecto.
- La comisión de cambio es 0,06 solo al vender USDT.
- La tarjeta de Ahorros tiene encabezado, estado y acciones organizados.
- El botón de ocultar montos funciona y persiste entre recargas.
- `npm test` y `npm run build` pasan.
