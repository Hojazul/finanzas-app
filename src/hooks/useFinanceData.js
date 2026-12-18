import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import * as api from '../lib/dataService'
import { loadLocalData } from '../lib/ledger/localEngine'
import { MOVEMENT_TYPE_LABELS } from '../lib/ledger/constants'
import { applyActionResult, tablesForKinds } from '../lib/optimistic'
import { isTransientError, withRetry } from '../lib/retry'
import { canQueueOffline, createPendingWrites } from '../lib/pendingWrites'
import { now, recordSample } from '../lib/perf'

// La recarga en segundo plano se agrupa: guardar varios movimientos seguidos
// hace una sola recarga completa, no una por operación.
const BACKGROUND_RELOAD_MS = 700
// Reintentos de escritura ante fallos transitorios (red, 5xx). Los errores de
// validación o permisos no se reintentan: se avisan de inmediato.
const WRITE_RETRY = { attempts: 3, base: 400, max: 4000 }
const MOVEMENT_SUCCESS = {
  income: 'Ingreso guardado',
  expense: 'Gasto guardado',
  transfer: 'Entre cuentas registrado',
  exchange: 'Cambio registrado',
  debt_borrow: 'Desembolso registrado',
  debt_loan: 'Préstamo registrado',
  debt_payment: 'Abono registrado',
  debt_collection: 'Cobro registrado',
  savings_deposit: 'Aporte registrado',
  savings_withdrawal: 'Retiro registrado',
  adjustment_in: 'Ajuste registrado',
  adjustment_out: 'Ajuste registrado',
}

export function useFinanceData() {
  const [user, setUser] = useState(null)
  const [data, setData] = useState(() => loadLocalData())
  const [loadingData, setLoadingData] = useState(isSupabaseConfigured)
  const [dataReady, setDataReady] = useState(!isSupabaseConfigured)
  const [toasts, setToasts] = useState([])
  const [lastSavedAt, setLastSavedAt] = useState(null)
  const [lastLoadMs, setLastLoadMs] = useState(null)
  const userRef = useRef(null)
  const sessionResolvedRef = useRef(!isSupabaseConfigured)

  // Cola de escrituras pendientes (Fase 5). Vive en el hook y se refleja en
  // estado solo para el indicador de la barra; el detalle está en localStorage.
  const pendingRef = useRef(null)
  if (pendingRef.current === null) {
    const storage = typeof window !== 'undefined' ? window.localStorage : null
    pendingRef.current = createPendingWrites(storage)
  }
  const [pendingCount, setPendingCount] = useState(() => pendingRef.current.size())
  const flushTimerRef = useRef(null)

  useEffect(() => {
    userRef.current = user
  }, [user])

  const addToast = useCallback((message, type = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev, { id, message, type }])
    setTimeout(() => {
      // Marca la salida y desmonta cuando termina la animación (400 ms).
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, leaving: true } : t))
      )
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      }, 400)
    }, 3800)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, leaving: true } : t))
    )
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 400)
  }, [])

  const reloadData = useCallback(async (targetUser) => {
    setLoadingData(true)
    const started = now()
    try {
      const loaded = await api.fetchAllData(targetUser)
      setData(loaded)
      setDataReady(true)
      setLastLoadMs(now() - started)
      recordSample('data.refetch', now() - started)
      recordSample('data.load', now() - started)
    } catch (err) {
      console.error(err)
      addToast(err.message || 'No se pudieron cargar los datos', 'error')
      // Un fallo no debe dejar la UI bloqueada en el overlay.
      setDataReady(true)
    } finally {
      setLoadingData(false)
    }
  }, [addToast])

  // Recarga silenciosa: no toca `loadingData`, así guardar no muestra el
  // indicador de carga ni bloquea el modal. Si falla, se avisa pero el estado
  // optimista ya aplicado sigue en pantalla hasta el próximo intento.
  //
  // Si la escritura tiene tablas conocidas, solo se piden esas. Así la recarga
  // de fondo baja de 7 tablas a 1–2 para el caso común (categoría, método).
  const reloadInBackground = useCallback(
    async (tables = null) => {
      const started = now()
      try {
        const loaded = await api.fetchTables(userRef.current, tables || undefined)
        setData((prev) => ({ ...prev, ...loaded }))
        setDataReady(true)
        setLastLoadMs(now() - started)
        // Se separa la métrica para comparar contra la línea base de 7 tablas.
        recordSample(
          tables ? 'data.refetch.partial' : 'data.refetch',
          now() - started
        )
      } catch (err) {
        console.error(err)
        addToast(err.message || 'No se pudo sincronizar; recarga para ver el estado final', 'error')
      }
    },
    [addToast]
  )

  // Varias escrituras seguidas comparten una sola recarga: se acumulan las
  // tablas que cada una necesita y se unifican en el primer disparo.
  const backgroundTimerRef = useRef(null)
  const pendingTablesRef = useRef(null)
  const scheduleBackgroundReload = useCallback(
    (tables = null) => {
      if (tables === null) {
        // Sin tablas conocidas: se pide todo y se cancela cualquier parcial.
        pendingTablesRef.current = undefined
      } else if (pendingTablesRef.current !== undefined) {
        const merged = new Set([...(pendingTablesRef.current || []), ...tables])
        pendingTablesRef.current = [...merged]
      }
      if (backgroundTimerRef.current) return
      backgroundTimerRef.current = window.setTimeout(() => {
        backgroundTimerRef.current = null
        const pending = pendingTablesRef.current
        pendingTablesRef.current = null
        reloadInBackground(pending ?? null)
      }, BACKGROUND_RELOAD_MS)
    },
    [reloadInBackground]
  )

  const syncPendingCount = useCallback(() => {
    setPendingCount(pendingRef.current.size())
  }, [])

  /**
   * Vuelca la cola pendiente en orden. Si una escritura falla por red, se deja
   * la cola como está y se reintenta en el siguiente intento; si falla por
   * validación, esa entrada se descarta y se avisa (reintentarla no arregla).
   */
  const flushPending = useCallback(async () => {
    const queue = pendingRef.current
    if (!queue || queue.size() === 0) return { ok: true, sent: 0, failed: 0 }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, sent: 0, failed: 0, offline: true }
    }

    let sent = 0
    let failed = 0
    const tables = new Set()
    for (const entry of queue.all()) {
      try {
        const result = await withRetry(entry.run, { ...WRITE_RETRY, attempts: 1 })
        if (entry.kind) {
          setData((prev) => applyActionResult(prev, entry.kind, result, entry.payload))
          for (const table of tablesForKinds(entry.kind) || []) tables.add(table)
        }
        queue.remove(entry.id)
        sent += 1
      } catch (err) {
        if (isTransientError(err)) {
          // Sigue sin red: no se descarta nada.
          break
        }
        queue.remove(entry.id)
        failed += 1
        addToast(
          `${entry.label || 'Guardado pendiente'} no se pudo sincronizar: ${err?.message || 'error'}`,
          'error'
        )
      }
    }
    syncPendingCount()
    if (sent > 0) {
      setLastSavedAt(new Date().toISOString())
      scheduleBackgroundReload(tables.size > 0 ? [...tables] : null)
      addToast(
        sent === 1
          ? 'Guardado pendiente sincronizado'
          : `${sent} guardados pendientes sincronizados`
      )
    }
    return { ok: failed === 0, sent, failed }
  }, [addToast, scheduleBackgroundReload, syncPendingCount])

  // Al recuperar la red (o al arrancar si quedó algo de la sesión anterior) se
  // intenta vaciar la cola. Un pequeño retardo deja que la conexión se estabilice.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    if (pendingRef.current.size() > 0) {
      flushTimerRef.current = window.setTimeout(() => flushPending(), 1500)
    }
    const onOnline = () => {
      flushPending()
    }
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('online', onOnline)
      if (flushTimerRef.current) {
        window.clearTimeout(flushTimerRef.current)
        flushTimerRef.current = null
      }
    }
  }, [flushPending])

  useEffect(
    () => () => {
      if (backgroundTimerRef.current) {
        window.clearTimeout(backgroundTimerRef.current)
        backgroundTimerRef.current = null
      }
    },
    []
  )

  // Carga inicial (modo local si no hay Supabase/sesión)
  useEffect(() => {
    if (sessionResolvedRef.current) reloadData(null)
  }, [reloadData])

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return undefined

    let active = true
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return
      const u = session?.user ?? null
      userRef.current = u
      setUser(u)
      sessionResolvedRef.current = true
      reloadData(u)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return
      const u = session?.user ?? null
      userRef.current = u
      setUser(u)
      reloadData(u)
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [reloadData])

  /**
   * Ejecuta una escritura y devuelve en cuanto termina.
   *
   * El resultado de la RPC ya trae el registro escrito, así que el cambio se
   * pinta al instante (`applyActionResult`) y la recarga de las 7 tablas pasa
   * a segundo plano. Medido antes: cerrar el modal costaba ~215 ms por esperar
   * ese refetch de ~1 s.
   *
   * Fase 5: los fallos transitorios se reintentan con backoff. Si aun así no
   * hay red, las operaciones que pueden encolarse (crear cuenta/movimiento/
   * deuda/apartado/categoría/método) quedan en la cola offline en vez de
   * perderse.
   */
  const run = useCallback(async (fn, successMessage, options = {}) => {
    const { kind, payload, action, label } = options
    const writeStarted = now()
    try {
      const result = await withRetry(fn, WRITE_RETRY)
      recordSample('save.write', now() - writeStarted)

      if (kind) {
        setData((prev) => applyActionResult(prev, kind, result, payload))
        scheduleBackgroundReload(tablesForKinds(kind))
      } else {
        // Sin resultado aplicable se mantiene la garantía de consistencia.
        await reloadData(userRef.current)
      }

      if (successMessage) addToast(successMessage)
      setLastSavedAt(new Date().toISOString())
      recordSample('save.total', now() - writeStarted)
      return { ok: true, data: result }
    } catch (err) {
      // Sin red y con una operación que se puede reintentar luego: se encola.
      if (isTransientError(err) && canQueueOffline(action)) {
        pendingRef.current.enqueue({
          action,
          run: fn,
          payload,
          kind,
          label: label || successMessage || 'Movimiento',
        })
        syncPendingCount()
        addToast('Sin conexión: quedó guardado y se enviará al recuperar la red', 'warning')
        recordSample('save.total', now() - writeStarted)
        return { ok: true, queued: true }
      }

      const message = err?.message || 'Ocurrió un error inesperado'
      addToast(message, 'error')
      return { ok: false, error: message }
    }
  }, [
    addToast,
    reloadData,
    scheduleBackgroundReload,
    syncPendingCount,
  ])

  // Guarda varios movimientos en orden y reporta cuáles fallaron. Es parcial:
  // un fallo de saldo en una tarjeta no descarta las demás.
  const addMovements = useCallback(async (payloads = []) => {
    const list = Array.isArray(payloads) ? payloads : []
    const saved = []
    const failed = []
    const batchStarted = now()
    for (let i = 0; i < list.length; i += 1) {
      const payload = list[i]
      try {
        const result = await withRetry(
          () => api.createMovement(payload, userRef.current),
          WRITE_RETRY
        )
        saved.push({ index: i, result })
        setData((prev) => applyActionResult(prev, 'movement', result, payload))
      } catch (err) {
        // Sin red, el lote se apoya en la cola: no se pierde ninguno.
        if (isTransientError(err) && canQueueOffline('addMovement')) {
          pendingRef.current.enqueue({
            action: 'addMovement',
            run: () => api.createMovement(payload, userRef.current),
            payload,
            kind: 'movement',
            label: 'Movimiento pendiente',
          })
          saved.push({ index: i, queued: true })
        } else {
          failed.push({ index: i, error: err?.message || 'No se pudo guardar' })
        }
      }
    }
    if (pendingRef.current.size() > 0) syncPendingCount()
    recordSample('save.write', now() - batchStarted)
    if (saved.length > 0) {
      scheduleBackgroundReload(tablesForKinds('movements'))
      setLastSavedAt(new Date().toISOString())
    }
    recordSample('save.total', now() - batchStarted)
    const queued = saved.filter((item) => item.queued).length
    if (failed.length === 0 && saved.length > 0) {
      addToast(
        queued > 0
          ? `${queued} sin conexión: se enviarán al recuperar la red`
          : saved.length === 1
          ? 'Movimiento guardado'
          : `${saved.length} movimientos guardados`
      )
    } else if (saved.length > 0) {
      addToast(
        `${saved.length} guardados · ${failed.length} con error`,
        'error'
      )
    } else if (failed.length > 0) {
      addToast(failed[0].error, 'error')
    }
    return { ok: failed.length === 0, saved, failed }
  }, [addToast, scheduleBackgroundReload, syncPendingCount])

  const actions = {
    addAccount: (payload) =>
      run(() => api.createAccount(payload, userRef.current), 'Cuenta creada', {
        kind: 'account',
      }),
    updateAccount: (payload) =>
      run(() => api.updateAccount(payload, userRef.current), 'Cuenta actualizada', {
        kind: 'account',
      }),
    deleteAccount: (accountId) =>
      run(() => api.deleteAccount(accountId, userRef.current), 'Cuenta eliminada', {
        kind: 'deleteAccount',
        payload: accountId,
      }),

    addMovement: (payload) =>
      run(
        () => api.createMovement(payload, userRef.current),
        MOVEMENT_SUCCESS[payload?.type] || MOVEMENT_TYPE_LABELS[payload?.type] || 'Movimiento registrado',
        {
          kind: 'movement',
          payload,
          action: 'addMovement',
          label: `Movimiento ${payload?.note || payload?.type || ''}`.trim(),
        }
      ),
    addMovements,
    voidMovement: (movementId, reason) =>
      run(() => api.voidMovement(movementId, reason, userRef.current), 'Movimiento anulado', {
        kind: 'voidMovement',
        payload: movementId,
      }),

    addDebt: (payload) =>
      run(
        () => api.createDebt(payload, userRef.current),
        payload?.direction === 'receivable' ? 'Préstamo registrado' : 'Deuda registrada',
        {
          kind: 'debt',
          payload,
          action: 'addDebt',
          label: `Deuda ${payload?.creditor || ''}`.trim(),
        }
      ),
    updateDebt: (payload) =>
      run(() => api.updateDebt(payload, userRef.current), 'Deuda actualizada', {
        kind: 'debt',
        payload,
      }),
    deleteDebt: (debtId) =>
      run(() => api.deleteDebt(debtId, userRef.current), 'Deuda eliminada', {
        kind: 'deleteDebt',
        payload: debtId,
      }),

    addGoal: (payload) =>
      run(() => api.createSavingsGoal(payload, userRef.current), 'Apartado creado', {
        kind: 'goal',
        payload,
        action: 'addGoal',
        label: `Apartado ${payload?.name || ''}`.trim(),
      }),
    updateGoal: (payload) =>
      run(() => api.updateSavingsGoal(payload, userRef.current), 'Apartado actualizado', {
        kind: 'goal',
        payload,
      }),
    closeGoal: (payload) =>
      run(() => api.closeSavingsGoal(payload, userRef.current), 'Apartado cerrado', {
        kind: 'closeGoal',
        payload: payload?.goal_id,
      }),

    addCategory: (category) =>
      run(() => api.createCategory(category, userRef.current), 'Categoría creada', {
        kind: 'category',
        payload: category,
      }),
    updateCategory: (categoryId, patch) =>
      run(
        () => api.updateCategory(categoryId, patch, userRef.current),
        'Categoría actualizada',
        { kind: 'category', payload: categoryId }
      ),
    deleteCategory: (categoryId) =>
      run(() => api.deleteCategory(categoryId, userRef.current), 'Categoría eliminada', {
        kind: 'deleteCategory',
        payload: categoryId,
      }),

    addPaymentMethod: (payload) =>
      run(() => api.createPaymentMethod(payload, userRef.current), 'Método creado', {
        kind: 'paymentMethod',
        payload,
      }),
    updatePaymentMethod: (id, patch) =>
      run(
        () => api.updatePaymentMethod(id, patch, userRef.current),
        'Método actualizado',
        { kind: 'paymentMethod', payload: id }
      ),
    deletePaymentMethod: (id) =>
      run(() => api.deletePaymentMethod(id, userRef.current), 'Método eliminado', {
        kind: 'deletePaymentMethod',
        payload: id,
      }),
  }

  return {
    user,
    data,
    loadingData,
    dataReady,
    firstLoad: isSupabaseConfigured && !dataReady,
    toasts,
    lastSavedAt,
    lastLoadMs,
    pendingWrites: pendingCount,
    flushPending,
    addToast,
    dismissToast,
    reloadData,
    actions,
  }
}
