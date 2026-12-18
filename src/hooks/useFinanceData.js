import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import * as api from '../lib/dataService'
import { loadLocalData } from '../lib/ledger/localEngine'
import { MOVEMENT_TYPE_LABELS } from '../lib/ledger/constants'
import { applyActionResult } from '../lib/optimistic'
import { now, recordSample } from '../lib/perf'

// La recarga en segundo plano se agrupa: guardar varios movimientos seguidos
// hace una sola recarga completa, no una por operación.
const BACKGROUND_RELOAD_MS = 700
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
  const reloadInBackground = useCallback(async () => {
    const started = now()
    try {
      const loaded = await api.fetchAllData(userRef.current)
      setData(loaded)
      setDataReady(true)
      setLastLoadMs(now() - started)
      recordSample('data.refetch', now() - started)
    } catch (err) {
      console.error(err)
      addToast(err.message || 'No se pudo sincronizar; recarga para ver el estado final', 'error')
    }
  }, [addToast])

  // Varias escrituras seguidas comparten una sola recarga completa.
  const backgroundTimerRef = useRef(null)
  const scheduleBackgroundReload = useCallback(() => {
    if (backgroundTimerRef.current) return
    backgroundTimerRef.current = window.setTimeout(() => {
      backgroundTimerRef.current = null
      reloadInBackground()
    }, BACKGROUND_RELOAD_MS)
  }, [reloadInBackground])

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
   */
  const run = useCallback(async (fn, successMessage, options = {}) => {
    const { kind, payload } = options
    try {
      const writeStarted = now()
      const result = await fn()
      recordSample('save.write', now() - writeStarted)

      if (kind) {
        setData((prev) => applyActionResult(prev, kind, result, payload))
        scheduleBackgroundReload()
      } else {
        // Sin resultado aplicable se mantiene la garantía de consistencia.
        await reloadData(userRef.current)
      }

      if (successMessage) addToast(successMessage)
      setLastSavedAt(new Date().toISOString())
      recordSample('save.total', now() - writeStarted)
      return { ok: true, data: result }
    } catch (err) {
      const message = err?.message || 'Ocurrió un error inesperado'
      addToast(message, 'error')
      return { ok: false, error: message }
    }
  }, [addToast, reloadData, scheduleBackgroundReload])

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
        const result = await api.createMovement(payload, userRef.current)
        saved.push({ index: i, result })
        setData((prev) => applyActionResult(prev, 'movement', result, payload))
      } catch (err) {
        failed.push({ index: i, error: err?.message || 'No se pudo guardar' })
      }
    }
    recordSample('save.write', now() - batchStarted)
    if (saved.length > 0) {
      scheduleBackgroundReload()
      setLastSavedAt(new Date().toISOString())
    }
    recordSample('save.total', now() - batchStarted)
    if (failed.length === 0 && saved.length > 0) {
      addToast(
        saved.length === 1 ? 'Movimiento guardado' : `${saved.length} movimientos guardados`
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
  }, [addToast, scheduleBackgroundReload])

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
        { kind: 'movement', payload }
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
        { kind: 'debt', payload }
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
    addToast,
    dismissToast,
    reloadData,
    actions,
  }
}
