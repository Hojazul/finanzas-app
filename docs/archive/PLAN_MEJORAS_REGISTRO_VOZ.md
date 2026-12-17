# Plan de mejoras del registro de movimientos por voz

Fecha: 2026-12-16
Proyecto: Finanzas App (USDT, Bs. y $ BCV)
Estado: archivado (2026-12-17). Fases 1–7 completadas; pendiente solo la matriz manual en dispositivos.
Relación: complementa `docs/archive/PLAN_MEJORAS_FINANZAS.md` (ya completado), enfocándose solo en el registro por voz. Se implementa **después** de ese plan.

## Decisiones acordadas

- **Secuencia:** se implementa después de `docs/archive/PLAN_MEJORAS_FINANZAS.md`; el parser debe alinearse con las etiquetas y comisiones de ese plan.
- **Idioma:** usar `es-419` por defecto y `es-ES` como fallback; `es-VE` queda como opción a medir. En esta iteración el idioma es una constante en `constants.js`, sin exponerlo en Ajustes. La medición posterior es validación opcional, no bloquea la implementación.
- **Modo de escucha:** botón toggle (tocar para iniciar / tocar para detener), no “pulsar y mantener”. Usar `continuous = true` como mejor esfuerzo; el flujo no depende de que el navegador lo respete: si corta la sesión, el texto se conserva y “Seguir dictando” acumula la siguiente frase.
- **Sin disparo automático:** el borrador solo se abre al tocar “Interpretar comando”.
- **Alternativas:** `maxAlternatives = 3`, sin selección automática; se muestran como sugerencias si el parseo principal tiene advertencias o faltantes y el usuario elige una.
- **Sesión tardía:** ignorar eventos de una sesión cancelada o limpiada mediante un id de sesión, para que `reset()`/`Limpiar` no sea sobrescrito por un resultado final tardío.
- **Privacidad:** nota discreta en el panel: el audio lo procesa el servicio de voz del navegador y la app no guarda grabaciones.
- **Pruebas:** enfoque pragmático, sin agregar dependencias pesadas ni complicar la app. Parser y helpers puros con `node:test`; el hook y el comportamiento del navegador con la matriz manual.
- **Parser:** auditar antes de ampliar; ya existen `bolos`, `ves`, `pago movil`, números en palabras, “a 52 con 30” y varios verbos. Corregir el conflicto de `me pagaron` (ingreso vs abono a deuda), reconocer “entre cuentas” y respetar las comisiones por defecto del plan de finanzas, agregando solo lo faltante.
- **Nube:** descartada por ahora; no forma parte de este plan.

## 1. Objetivo

Hacer que el registro de movimientos por voz sea más confiable, predecible y fácil de corregir, reduciendo los fallos de escucha y evitando que se abra un borrador incompleto por una pausa o una transcripción parcial.

La voz debe seguir siendo una ayuda: nunca guarda automáticamente y siempre pasa por revisión y confirmación del usuario.

## 2. Funcionamiento actual

Archivos involucrados:

- `src/components/Movements.jsx`
- `src/components/VoiceMovementPanel.jsx`
- `src/hooks/useSpeechRecognition.js`
- `src/lib/ledger/voiceParser.js`
- `src/components/MovementForm.jsx`

Flujo actual:

1. En **Movimientos → Registrar movimiento → Por voz** se muestra `VoiceMovementPanel`.
2. El usuario toca el micrófono y `useSpeechRecognition` crea un `SpeechRecognition` o `webkitSpeechRecognition` del navegador con:
   - `lang: 'es-VE'`
   - `interimResults: true`
   - `continuous: false`
   - `maxAlternatives: 1`
3. Mientras escucha, el texto parcial se muestra solo como “Transcripción en vivo”.
4. Cuando llega el primer resultado final (`onFinal`), el panel:
   - copia el texto al campo `text`,
   - ejecuta automáticamente `parseVoiceCommand`,
   - abre el borrador con `MovementForm` prellenado.
5. El parser determinista intenta extraer tipo, monto, moneda, cuenta, categoría, método, fecha y comisión.
6. El usuario corrige el borrador y confirma con **“Confirmar movimiento”**.
7. Solo al confirmar se guarda mediante `actions.addMovement`.

## 3. Problemas detectados

### 3.1 Dependencia del navegador

- Usa la Web Speech API del navegador, no un motor propio.
- Funciona principalmente en Chrome/Edge de escritorio y Chrome de Android.
- Firefox no lo soporta; Safari/iOS y algunos WebViews/PWA tienen soporte parcial o comportamiento distinto.
- Si el navegador no lo soporta, el micrófono queda deshabilitado y solo queda el modo texto.

### 3.2 Dependencia de red y servicio externo

- En Chrome/Edge el reconocimiento suele usar el servicio de voz del navegador por internet.
- Con VPN, conexión lenta o inestable, firewall, servicio bloqueado o modo offline aparece el error `network`.
- La app solo muestra el error; no reintenta ni ofrece una alternativa automática.

### 3.3 Idioma poco común

- `es-VE` puede no estar disponible o tener peor precisión que `es-419` o `es-ES`; el navegador puede ignorarlo y usar otro modelo sin avisar.
- El reconocedor suele confundir términos como “USDT”, “Binance”, “Pago Móvil” y montos dichos con acento venezolano.
- Decisión: `es-419` por defecto por ser español latinoamericano con mejor soporte que `es-VE` y más cercano al acento local que `es-ES`; fallback a `es-ES`.

### 3.4 Corte prematuro por `continuous = false`

- El navegador escucha una frase y termina con la primera pausa.
- Si el usuario dicta una frase larga con pausas, se corta y se abre un borrador incompleto.
- Como el parser se ejecuta automáticamente en el primer resultado final, no hay oportunidad de seguir dictando antes de revisar.
- No se adopta “pulsar y mantener” (press-to-hold): es incómodo en móvil y no resuelve los cortes. Se usa toggle (tocar para iniciar / detener) y texto acumulable.

### 3.5 Una sola alternativa de reconocimiento

- `maxAlternatives = 1` descarta otras interpretaciones del navegador.
- Si la primera opción confunde una palabra clave, el parser recibe el texto equivocado.

### 3.6 Resultados parciales no sincronizados

- Si el navegador devuelve solo texto `interim` y luego termina o falla, el texto visible en “Transcripción en vivo” no se copia al campo editable.
- El botón “Interpretar comando” usa `text`, que queda vacío, y responde que no hay comando aunque el usuario vio texto en pantalla.

### 3.7 Manejo insuficiente de errores y estados

- El error `aborted` se mapea a texto vacío; la escucha se detiene sin explicación.
- No hay botón de reintento dentro del panel.
- Un doble toque rápido en el micrófono puede iniciar dos instancias antes de que `listening` cambie en `onstart`.
- No se informa que la voz requiere HTTPS/localhost o permiso de micrófono.
- En móvil/PWA la escucha puede detenerse al bloquear la pantalla o cambiar de app.

### 3.8 Parser sensible a errores de transcripción

- `voiceParser.js` es determinista y basado en reglas/palabras clave.
- Tolera números en palabras y algunos sinónimos, pero no cubre todas las variantes que produce el reconocedor.
- Una palabra mal transcrita puede cambiar el tipo de movimiento o dejar campos vacíos.

## 4. Alcance

### Incluido

- Refactorizar el hook de reconocimiento para exponer estados y transcripción de forma confiable.
- Cambiar el flujo para que el texto no se pierda y el borrador no se abra automáticamente con el primer resultado final.
- Sincronizar la transcripción con el campo editable en tiempo real.
- Mejorar el manejo de errores, permisos y reintentos.
- Evitar doble inicio.
- Permitir seguir dictando o editar el texto antes de interpretar.
- Usar `es-419` por defecto con fallback a `es-ES`.
- Mejorar el parser con variantes comunes de transcripción.
- Agregar pruebas unitarias y matriz de pruebas manuales.
- Mantener el modo texto como respaldo.

### Fuera de alcance

- Guardar automáticamente movimientos desde voz.
- Guardar audio o transcripciones en la base de datos.
- Reconocimiento de voz offline propio.
- Transcripción en la nube (descartada por ahora, no se implementa en este plan).
- Cambios a la lógica financiera o de saldos.

## 5. Propuesta de solución

### 5.1 Flujo de voz propuesto

1. El usuario entra a **Por voz**.
2. Toca el micrófono.
3. Mientras escucha:
   - Se muestra el texto confirmado y el texto parcial en el mismo campo/área de transcripción.
   - El campo editable se actualiza con el texto confirmado; el texto parcial se muestra como vista previa.
   - El botón de micrófono cambia a “Detener”.
4. Al terminar la escucha (por silencio, error o acción del usuario):
   - **No se interpreta automáticamente**.
   - El texto queda en el campo editable.
   - El usuario puede:
     - **Interpretar comando**.
     - **Seguir dictando** (agrega texto al existente).
     - **Reintentar**.
     - **Limpiar**.
5. Al tocar “Interpretar comando”:
   - Se ejecuta `parseVoiceCommand`.
   - Se abre el borrador con `MovementForm`.
   - Se muestran advertencias y campos faltantes.
6. El usuario revisa, corrige y confirma. La app nunca guarda sola.

### 5.2 Estado de la sesión de voz

Refactorizar `useSpeechRecognition` para manejar:

- `supported`: si el navegador ofrece Web Speech API.
- `listening`: si está escuchando.
- `starting`: si está iniciando (evita doble toque).
- `transcript`: texto confirmado.
- `interim`: texto parcial actual.
- `alternatives`: alternativas devueltas por el navegador.
- `error`: código y mensaje legible.
- `start({ append })`: iniciar escucha; `append` permite continuar sobre el texto existente.
- `stop()`: detener solicitando el resultado final.
- `reset()` / `clear()`: limpiar sesión y texto.
- `lang`: idioma configurable.

Reglas:

- Evitar iniciar dos instancias con un `ref` y el estado `starting`.
- En `stop` usar `rec.stop()` para permitir que el navegador entregue el resultado final; usar `abort()` solo al desmontar o limpiar.
- Asignar un id de sesión a cada escucha e ignorar en `onresult`/`onend`/`onerror` los eventos que no correspondan a la sesión activa; así `reset()`/`Limpiar` no es sobrescrito por un resultado tardío.
- No ejecutar `onFinal` para abrir el borrador; solo notificar el texto.
- Si `onend` ocurre sin error, conservar `transcript` y permitir reintentar o interpretar.
- Si ocurre un error después de haber recibido texto, conservar el texto.
- Si el navegador devuelve solo `interim` y termina, conservarlo como texto editable para que el usuario pueda corregirlo o interpretarlo.
- Limitar o registrar intentos de reinicio para no entrar en bucles.

### 5.3 `continuous` y dictado largo

- El control es toggle (tocar para iniciar / tocar para detener); no se usa “pulsar y mantener”.
- Usar `continuous = true` cuando el navegador lo respete.
- Aun así, como el soporte de `continuous` es inconsistente en móvil, no depender de que una sesión dure indefinidamente.
- Si la sesión termina por pausa:
  - El texto queda conservado.
  - El usuario puede tocar **Seguir dictando** para agregar la siguiente frase.
- No reiniciar automáticamente en bucle si el navegador corta; es preferible un control explícito para evitar duplicados y permisos repetidos.

### 5.4 Idioma de reconocimiento

- Usar `es-419` por defecto y `es-ES` como fallback si el navegador reporta `language-not-supported`.
- Probar también `es-VE` como validación opcional para medir precisión real en los dispositivos; no asumir que es el mejor solo por el país del usuario.
- Dejar el idioma como constante fácil de cambiar en `constants.js`; en esta iteración no se expone en Ajustes.
- Ajustar el valor por defecto solo si la medición real muestra algo diferente; la medición no bloquea la implementación.

### 5.5 Alternativas de reconocimiento

- Configurar `maxAlternatives = 3` si el navegador lo soporta; si solo devuelve una, funcionar igual.
- Mantener la transcripción principal como texto editable.
- No seleccionar alternativas automáticamente.
- Si la interpretación principal tiene advertencias o campos faltantes, mostrar las alternativas como sugerencias para que el usuario elija.
- Al elegir una alternativa, reemplazar el texto editable y volver a interpretar.

### 5.6 Errores y permisos

Mapear y mostrar mensajes específicos para:

- `not-allowed`: permiso de micrófono denegado.
- `service-not-allowed`: servicio de voz no permitido.
- `no-speech`: no se detectó voz.
- `network`: fallo de red al transcribir.
- `audio-capture`: micrófono no disponible u ocupado.
- `language-not-supported`: idioma no soportado.
- `aborted`: distinguir cancelación del usuario de aborto inesperado.

Agregar:

- Verificación de `window.isSecureContext`: si no es seguro, explicar que la voz requiere HTTPS o localhost.
- Aviso discreto si `navigator.onLine === false`.
- Botón **Reintentar** en el panel cuando haya error.
- Botón **Usar texto** para enfocar el campo manual.
- No mostrar errores vacíos.
- No borrar el texto ya transcrito al producirse un error.

### 5.7 Panel de voz

Cambios en `VoiceMovementPanel.jsx`:

- El campo de texto es la fuente de verdad del comando.
- Mientras escucha, mostrar la transcripción en vivo dentro del mismo bloque y mantener el texto confirmado.
- Después de terminar la escucha, no cambiar de paso automáticamente.
- Botones:
  - Micrófono / Detener (toggle: tocar inicia, tocar detiene; no pulsar y mantener).
  - Seguir dictando (si ya hay texto).
  - Interpretar comando.
  - Reintentar (si hubo error).
  - Limpiar.
- Mantener ejemplos de comandos como ayuda opcional.
- Mostrar una nota discreta de privacidad:
  - “El audio es procesado por el servicio de voz de tu navegador; la app no guarda grabaciones.”
- En el paso de borrador:
  - Mantener “Volver a dictar”.
  - No perder el texto original al volver.

### 5.8 Mejoras al parser

Ampliar `voiceParser.js` sin volverlo frágil:

- Auditar primero lo existente: ya cubre `bolos`, `ves`, `pago movil`, números en palabras, “a 52 con 30” y verbos como `gaste`, `compre`, `pague`, `recibi`, `cambie`, `transferi`, `aporte`, `guarde`, `retire`. Ampliar solo lo que falte y agregar pruebas de lo ya cubierto.
- Resolver el conflicto de `me pagaron`: está en `incomeWords` y en `collectWords`; si hay deuda en contexto debe ser abono/cobro, si no, ingreso.
- Normalizar confusiones frecuentes del reconocedor:
  - `usd`, `u ese de`, `u es de`, `t usdt` → variantes de USDT.
  - `bolivares`, `bolos`, `ves` → VES.
  - `pago movi`, `pagomovil`, `pago mobil` → Pago Móvil.
  - `binan`, `binance pay`, `viletera binance` → métodos Binance.
- Aceptar números:
  - Dígitos.
  - Palabras.
  - Mixtos (“ciento veinte”, “120”, “120,50”).
  - Expresiones como “a 52 con 30”.
- Agregar sinónimos de verbos y tipos:
  - “gaste”, “compré”, “pagué”.
  - “recibí”, “me pagaron”, “ingreso”.
  - “cambié”, “convertí”.
  - “transferí”, “pasé”, “entre cuentas”, “entre mis cuentas”.
  - “aporté”, “guardé”, “ahorré”.
  - “retiré”, “saqué”.
- Alinear con el plan de finanzas: transferencia entre cuentas sin comisión automática (0) y cambio con comisión de 0,06 USDT solo al vender USDT.
- Marcar advertencias cuando la confianza sea baja.
- Agregar pruebas con transcripciones reales mal reconocidas.

## 6. Archivos afectados

- `src/hooks/useSpeechRecognition.js`
- `src/components/VoiceMovementPanel.jsx`
- `src/components/Movements.jsx` (si se agregan estados o textos del modal)
- `src/lib/ledger/voiceParser.js`
- `src/lib/ledger/constants.js` (idioma por defecto o etiquetas)
- `tests/core.test.mjs`
- Posibles helpers puros extraídos del hook para poder probarlos con `node:test`
- `docs/archive/PLAN_MEJORAS_REGISTRO_VOZ.md`

No se modifica `src/components/SettingsModal.jsx` en esta iteración (idioma como constante).

## 7. Fases de implementación

Se ejecutan después de completar `docs/archive/PLAN_MEJORAS_FINANZAS.md`.

### Fase 1: Hook de voz robusto

> Completada el 2026-12-17 en `src/hooks/useSpeechRecognition.js`: estados de sesión, doble inicio protegido, eventos tardíos ignorados por id de sesión, `stop()` para pedir el final, `interim`/`alternatives` expuestos y sin interpretación automática. El panel sincroniza el campo editable con `transcript` y muestra el parcial.

- Reestructurar estados: `idle`, `starting`, `listening`, `error`.
- Proteger doble inicio.
- Ignorar eventos de sesiones canceladas/limpiadas con un id de sesión.
- Mantener texto final e intermedio.
- Usar `stop()` en lugar de `abort()` al detener.
- Exponer `transcript`, `interim`, `alternatives`, `error`.
- Eliminar el disparo automático de interpretación desde `onFinal`.

### Fase 2: Flujo y UI del panel

> Completada el 2026-12-17 en `src/hooks/useSpeechRecognition.js` y `src/components/VoiceMovementPanel.jsx`: `continuous = true` como mejor esfuerzo, `start({ append, baseText })` para seguir dictando sobre el texto editable, botones Seguir dictando / Reintentar / Limpiar / Usar texto, chequeo de `isSecureContext`, aviso de `navigator.onLine` y nota de privacidad. El texto nunca se borra al fallar. `npm test` (12) y `npm run build` en verde.

- Sincronizar el campo editable con la transcripción.
- Quitar la interpretación automática al primer resultado final.
- Agregar “Seguir dictando”, “Interpretar comando”, “Reintentar”, “Limpiar”.
- Conservar el texto ante errores o fin de escucha.
- Mejorar mensajes de error y permisos.
- Usar `continuous = true` como mejor esfuerzo, sin depender de que el navegador lo respete.

### Fase 3: Idioma y parser

> Completada el 2026-12-17. Idioma en `constants.js` (`SPEECH_RECOGNITION_LANGS`: `es-419` y fallback `es-ES`); el hook reintenta una vez si el navegador responde `language-not-supported`. `normalizeSpeechText()` corrige confusiones del reconocedor (`u ese de`, `bolos`, `pago movi`, `pagomovil`, `binan`, `viletera`) antes de parsear. Parser: `me pagaron` es ingreso sin deuda en contexto y cobro/abono con deuda; `entre cuentas`/`entre mis cuentas` es transferencia; comisiones por defecto alineadas (transferencia 0; cambio 0,06 USDT solo al vender USDT). Alternativas (`maxAlternatives = 3`) se ofrecen como sugerencias en el borrador solo si hay advertencias o campos faltantes. 14 tests en verde y build OK.

- Usar `es-419` por defecto con fallback `es-ES` como constante en `constants.js` (sin UI de Ajustes).
- Probar `es-VE` como validación opcional; no bloquea.
- Auditar `voiceParser.js`, corregir el conflicto de `me pagaron`, agregar “entre cuentas” y alinear comisiones con el plan de finanzas; ampliar solo sinónimos y normalización faltantes.
- Implementar `maxAlternatives = 3` y mostrar alternativas como sugerencias (sin selección automática).

### Ajustes posteriores (2026-12-17)

- **Tipo detectado visible**: el borrador muestra un badge con el tipo (`Ingreso`, `Gasto`, `Cambio`, `Aporte a ahorro`…) y la entidad reconocida (meta o deuda). Si el tipo es dudoso o falta la entidad, el badge sale en tono de advertencia.
- **Aporte sin apartado reconocido**: se detecta como `savings_deposit` y pide elegir el apartado, en vez de caer en gasto sin avisar.
- **Etiqueta del botón**: se quitó `Confirmar movimiento` fijo; ahora cada tipo usa su etiqueta (`Guardar ingreso`, `Confirmar aporte`, etc.).
- **"Dólares" sin moneda**: se asume `$ BCV`; el aviso de ambigüedad solo queda si la frase menciona Binance/USDT.
- **BCV hablado**: se reconocen `b c v`, `be ce ve`, `be ce uve` y `bese`.
- **Nota del borrador**: ya no copia la transcripción completa; queda vacía (el texto dictado sigue visible arriba).

### Fase 5: Voz precisa en la nube (Deepgram)

> Completada el 2026-12-17. La voz del navegador queda como respaldo; se añade un modo "voz precisa" que graba con `MediaRecorder` y transcribe en el servidor.

- `api/transcribe.js` (función serverless de Vercel): recibe el audio por POST, lo envía a Deepgram (`nova-3`, `language=es-419`, `smart_format`) y devuelve solo el texto. La clave `DEEPGRAM_API_KEY` vive en variables de entorno de Vercel y nunca llega al navegador.
- Protecciones: solo POST, mismo origen, máximo 5 MB y 60 s de grabación, reintento sin `keyterm` si el modelo los rechaza, y mensajes claros para 401/402/429.
- `src/hooks/useCloudRecorder.js`: graba con `MediaRecorder` (corte automático a 60 s), sube el audio y expone `recording`/`uploading`/`error`.
- `src/lib/ledger/voiceKeyterms.js`: arma el vocabulario (USDT, BCV, Pago Móvil, Binance Pay, nombres de cuentas/metas/deudas/métodos) que se envía como `keyterm`.
- `VoiceMovementPanel.jsx`: selector entre "voz del navegador" y "voz precisa", micrófonos excluyentes, texto resultante al mismo campo editable y al mismo parser, nota de privacidad actualizada.
- Pruebas: helper de vocabulario cubierto con `node:test`. La función serverless no se prueba en `npm test` (requiere red y clave); se valida en producción.
- En local `npm run dev` no ejecuta `api/`; para probar la voz precisa hace falta `npx vercel dev`.

### Fase 6: Cuenta por moneda y monto convertido

> Completada el 2026-12-17. Resuelve que el formulario abriera en bolívares un gasto dictado en dólares BCV, y que "abonar" no se reconociera.

- **Verbos en infinitivo**: `abonar`, `aportar`, `guardar`, `ahorrar`, `retirar`, `transferir`, `gastar`, `comprar`, `pagar`, `recibir`, `cobrar`, `cambiar` además de las formas conjugadas.
- **"abonar" con meta** es aporte a ahorro. La deuda tiene prioridad: "abonar a la deuda de Juan" sigue siendo pago de deuda.
- **`$ BCV` es una tasa, no una cuenta**: se paga siempre desde la cuenta en bolívares. Nunca se busca ni se crea una cuenta BCV.
- **Deducción de cuenta por moneda**: si no se nombró la cuenta, se usa la única cuenta de esa moneda. Con varias candidatas no se adivina: se avisa "elige la cuenta".
- **Nuevo `draft.amount_currency`**: la moneda en la que se dictó el monto, distinta de la moneda de la cuenta.
- **`MovementForm`**: si `amount_currency` ≠ moneda del campo, convierte con la tasa (BCV o paralela) y muestra "Dijiste 30 $ BCV ≈ … al tipo de cambio actual".
- **Badge de voz**: añade la moneda dictada ("Gasto · 30 $ BCV").
- **`missing` sin duplicados** (la palabra `deuda` aparece una sola vez).
- **Tests**: cuenta por moneda, BCV desde bolívares, aporte con "abonar", deuda con prioridad, deuda inexistente y dos cuentas en Bs. 17 tests en verde.

### Fase 7: Voz por defecto, versión, Tarjeta, fecha y respaldo

> Completada el 2026-12-17.

- **Voz precisa por defecto**: el panel abre en Deepgram; la preferencia se guarda en `localStorage` (`finanzas_voice_mode`) y la voz del navegador sigue disponible como respaldo.
- **Versión en Configuración**: `vite.config.js` inyecta `__APP_VERSION__` (de `package.json`), `__APP_COMMIT__` (SHA de Vercel/GitHub o `git rev-parse`) y `__APP_BUILT_AT__`. Se muestra al final del modal: `Finanzas App · v1.2.0 · <hash>`.
- **Método Tarjeta**: añadido a `DEFAULT_PAYMENT_METHODS` (`kind: card`, sin moneda fija, sin comisión) y al seed de Supabase. Migración idempotente en `docs/ADD_TARJETA_PAYMENT_METHOD.sql` para usuarios existentes.
- **Fecha dicha en voz**: `dateFromText` entiende "12 de diciembre", "12 de diciembre de 2025", "12/12/2026", "ayer", "anteayer" y "hace N días". Sin año explícito, si la fecha cae en el futuro se usa el año anterior.
- **Ejemplos eliminados** del panel de voz.
- **"Guardado hace X"**: `useFinanceData` expone `lastSavedAt`; Configuración muestra el tiempo transcurrido tras cada guardado.
- **Respaldo**: `src/lib/backup.js` + botones Descargar/Importar copia en Configuración. La importación valida el archivo y muestra cuántos movimientos y cuentas trae (la restauración automática queda pendiente).
- **Tests**: fecha en voz, método Tarjeta y respaldo JSON. 20 tests en verde.

### Aporte con varios movimientos en una frase

Pendiente para el futuro. Requiere cortar la frase por conectores (`y`, `también`, `luego`), parsear cada trozo, mostrarlos en lista y confirmarlos. No forma parte de las fases 1–4.

### Fase 4: Pruebas y validación

> Completada el 2026-12-17 en lo automatizable. `npm test` pasa 14/14 (incluye normalización pura de variantes del reconocedor, `me pagaron` con/sin deuda y comisiones por defecto del cambio/transferencia) y `npm run build` compila sin errores. La matriz manual se deja como checklist abajo; requiere ejecutarse en los dispositivos reales porque depende del micrófono y del servicio de voz de cada navegador.

- Pruebas unitarias del parser y helpers puros con variantes de voz (el hook no tiene pruebas de React en esta iteración).
- Pruebas manuales por navegador y dispositivo.
- Probar permisos, offline, doble toque, toggle, pausas, errores, texto parcial y limpieza con resultado tardío.
- Ejecutar `npm test` y `npm run build`.

#### Matriz manual (marcar al validar)

| Caso | Chrome escritorio | Edge escritorio | Chrome Android | Firefox | Safari/iOS |
|---|---|---|---|---|---|
| Micrófono inicia y transcribe | [ ] | [ ] | [ ] | n/a | [ ] |
| Toggle: tocar inicia, tocar detiene | [ ] | [ ] | [ ] | n/a | [ ] |
| Doble toque rápido no duplica sesión | [ ] | [ ] | [ ] | n/a | [ ] |
| Frase larga con pausas conserva texto | [ ] | [ ] | [ ] | n/a | [ ] |
| “Seguir dictando” acumula la frase | [ ] | [ ] | [ ] | n/a | [ ] |
| Permiso de micrófono denegado muestra error | [ ] | [ ] | [ ] | n/a | [ ] |
| Micrófono ocupado (`audio-capture`) | [ ] | [ ] | [ ] | n/a | [ ] |
| Sin conexión / VPN: aviso y modo texto | [ ] | [ ] | [ ] | [ ] | [ ] |
| Texto parcial conservado al cortar la sesión | [ ] | [ ] | [ ] | n/a | [ ] |
| Limpiar no se repuebla con resultado tardío | [ ] | [ ] | [ ] | n/a | [ ] |
| Interpretar abre borrador sin guardar | [ ] | [ ] | [ ] | [ ] | [ ] |
| Alternativas como sugerencias si faltan campos | [ ] | [ ] | [ ] | n/a | [ ] |
| Confirmar movimiento desde el borrador | [ ] | [ ] | [ ] | [ ] | [ ] |

## 8. Pruebas

### Unitarias

En `tests/core.test.mjs`:

- Parser con frases correctas:
  - “Gasté 120 bolívares en comida con pago móvil”.
  - “Recibí 50 USDT por freelance en Binance Pay”.
  - “Cambié 100 USDT a bolívares a 52,30”.
  - “Aporté 30 USDT a la meta Laptop”.
- Parser con variantes de transcripción:
  - Minúsculas, sin tildes y sin puntuación.
  - “usd”, “bolos”, “pago movi”, “pagomovil”, “pago mobil”, “binan”.
  - Números en palabras y mixtos.
- Normalización y detección de tipo.
- Conflicto de “me pagaron”: con deuda en contexto → abono/cobro; sin deuda → ingreso.
- “Entre cuentas” / “entre mis cuentas” y comisiones por defecto alineadas al plan de finanzas.
- Sugerencia de alternativas sin selección automática (si se implementa la UI).
- Helpers puros de sesión/limpieza si se extraen del hook.

> Fase 3 (2026-12-17): cubierto en `voz: variantes del reconocedor y comisiones por defecto` y `voz: "me pagaron" con deuda en contexto es cobro/abono`. La UI de alternativas no tiene test propio (se valida en la matriz manual).

### Manuales

- Chrome escritorio.
- Edge escritorio.
- Chrome Android.
- Firefox: mensaje de no soporte y uso del modo texto.
- Safari/iOS si está disponible.
- Permiso de micrófono concedido.
- Permiso de micrófono denegado.
- Micrófono ocupado.
- Sin conexión.
- Red lenta o VPN.
- Doble toque rápido en el micrófono.
- Frase larga con pausas.
- Varias frases dictadas por partes.
- Error en medio de la transcripción.
- Texto parcial conservado.
- Limpiar justo al recibir un resultado final y verificar que el texto no reaparece.
- Toggle: tocar inicia, tocar detiene; no requiere mantener pulsado.
- Elegir una alternativa sugerida reemplaza el texto y vuelve a interpretar.
- Cancelar y volver a dictar.
- Editar el texto antes de interpretar.
- Confirmar movimiento desde el borrador.

## 9. Criterios de aceptación

- El texto transcrito nunca se pierde al terminar la escucha o fallar.
- Limpiar o reiniciar no deja que un resultado tardío repueble el texto.
- El borrador no se abre automáticamente con el primer resultado final.
- El usuario puede revisar, editar, seguir dictando o limpiar antes de interpretar.
- El campo de texto refleja la transcripción en vivo.
- El botón de micrófono es toggle (iniciar/detener) y no permite inicios duplicados.
- El idioma por defecto es `es-419` con fallback a `es-ES`.
- Las alternativas se muestran como sugerencias y no se eligen solas.
- Los errores muestran mensajes claros y ofrecen reintento.
- El modo texto sigue disponible como respaldo.
- El parser reconoce las variantes comunes agregadas.
- La voz nunca guarda un movimiento sin confirmación.
- `npm test` y `npm run build` pasan.
- La app no se rompe en navegadores sin soporte de voz.

## 10. Riesgos y consideraciones

- La Web Speech API depende del navegador y de sus servicios; no se puede garantizar disponibilidad total.
- `continuous` puede comportarse distinto en móvil; el flujo debe funcionar aunque la sesión se corte.
- Cambiar el idioma puede mejorar o empeorar la precisión según el dispositivo; se valida con pruebas reales sin bloquear.
- Un parser más tolerante puede aumentar falsos positivos; se deben mantener pruebas y advertencias.
- El audio puede ser procesado por el proveedor del navegador; la app no debe afirmar que el reconocimiento es local.
- La app no guarda grabaciones; la nota de privacidad debe decirlo con claridad.
