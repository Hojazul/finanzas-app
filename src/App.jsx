import { useEffect, useState, useCallback } from 'react'
import { LayoutDashboard, ArrowLeftRight, CreditCard, PiggyBank } from 'lucide-react'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import { fetchAutoRates } from './lib/exchangeRate'
import { convertCurrency } from './lib/formatters'
import {
  fetchAllData,
  insertRecord,
  updateRecord,
  deleteRecord,
  loadLocalData,
  saveLocalData,
} from './lib/dataService'
import RateBar from './components/RateBar'
import AuthModal from './components/AuthModal'
import SettingsModal from './components/SettingsModal'
import ToastContainer from './components/Toast'
import Dashboard from './components/Dashboard'
import Movements from './components/Movements'
import Debts from './components/Debts'
import Savings from './components/Savings'

const TABS = [
  { id: 'dashboard', label: 'Resumen', icon: LayoutDashboard },
  { id: 'movements', label: 'Movimientos', icon: ArrowLeftRight },
  { id: 'debts', label: 'Deudas', icon: CreditCard },
  { id: 'savings', label: 'Ahorros', icon: PiggyBank },
]

export default function App() {
  const [tab, setTab] = useState('dashboard')
  const [user, setUser] = useState(null)
  const [showAuth, setShowAuth] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [data, setData] = useState(() => loadLocalData())
  const [loadingData, setLoadingData] = useState(isSupabaseConfigured)
  const [toasts, setToasts] = useState([])

  const [theme, setTheme] = useState(() => localStorage.getItem('finanzas_theme') || 'light')
  const [displayCurrency, setDisplayCurrency] = useState(
    () => localStorage.getItem('finanzas_display_currency') || 'USDT'
  )

  const [rates, setRates] = useState({ paralelo: 50, bcv: 45 })
  const [manualRate, setManualRate] = useState(null)
  const [loadingRate, setLoadingRate] = useState(false)

  // La valoración real de Bolívares a USDT siempre usa la tasa de mercado (manual o Paralelo)
  const activeRate = manualRate ?? rates.paralelo ?? 50
  const bcvRate = rates.bcv || activeRate

  const addToast = useCallback((message, type = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev, { id, message, type }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 3500)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('finanzas_theme', theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('finanzas_display_currency', displayCurrency)
  }, [displayCurrency])

  const refreshRates = useCallback(async () => {
    setLoadingRate(true)
    try {
      const r = await fetchAutoRates()
      setRates(r)
    } finally {
      setLoadingRate(false)
    }
  }, [])

  const reloadData = useCallback(async (currentUser) => {
    setLoadingData(true)
    try {
      const loaded = await fetchAllData(currentUser)
      setData(loaded)
    } finally {
      setLoadingData(false)
    }
  }, [])

  useEffect(() => {
    refreshRates()
  }, [refreshRates])

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoadingData(false)
      return
    }

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null
      setUser(u)
      reloadData(u)
    })

    return () => listener.subscription.unsubscribe()
  }, [reloadData])

  // --- Handlers ---
  const handleAddAccount = async (account) => {
    try {
      const res = await insertRecord('accounts', account, user, data)
      if (res.updated) setData(res.updated)
      else await reloadData(user)
      addToast('Cuenta creada')
    } catch {
      addToast('No se pudo crear la cuenta', 'error')
    }
  }

  const handleUpdateAccount = async (accountId, patch) => {
    try {
      const updated = await updateRecord('accounts', accountId, patch, user, data)
      if (updated) setData(updated)
      else await reloadData(user)
      addToast('Cuenta actualizada')
    } catch {
      addToast('No se pudo actualizar la cuenta', 'error')
    }
  }

  const handleDeleteAccount = async (accountId) => {
    try {
      const updated = await deleteRecord('accounts', accountId, user, data)
      if (updated) setData(updated)
      else await reloadData(user)
      addToast('Cuenta eliminada')
    } catch {
      addToast('No se pudo eliminar la cuenta', 'error')
    }
  }

  const handleReassignOrphans = async (targetAccountId) => {
    if (!targetAccountId) return
    try {
      if (user && isSupabaseConfigured && supabase) {
        const { error: txErr } = await supabase
          .from('transactions')
          .update({ account_id: targetAccountId })
          .is('account_id', null)
          .eq('user_id', user.id)
        if (txErr) throw txErr

        const { error: dpErr } = await supabase
          .from('debt_payments')
          .update({ account_id: targetAccountId })
          .is('account_id', null)
          .eq('user_id', user.id)
        if (dpErr) throw dpErr

        await reloadData(user)
      } else {
        const next = {
          ...data,
          transactions: data.transactions.map((t) =>
            t.account_id ? t : { ...t, account_id: targetAccountId }
          ),
          debt_payments: data.debt_payments.map((p) =>
            p.account_id ? p : { ...p, account_id: targetAccountId }
          ),
        }
        saveLocalData(next)
        setData(next)
      }
      addToast('Movimientos vinculados a la cuenta')
    } catch {
      addToast('No se pudieron vincular los movimientos', 'error')
    }
  }

  const handleAddCategory = async (category) => {
    try {
      const res = await insertRecord('categories', category, user, data)
      if (res.updated) setData(res.updated)
      else await reloadData(user)
      addToast('Categoría creada')
      return res.created
    } catch {
      addToast('No se pudo crear la categoría', 'error')
      return null
    }
  }

  const adjustAccountBalance = async (accountId, delta, currentData) => {
    if (!accountId || !delta) return currentData
    const acc = currentData.accounts.find((a) => a.id === accountId)
    if (!acc) return currentData
    const nextBalance = Number(acc.balance) + Number(delta)
    const updated = await updateRecord('accounts', acc.id, { balance: nextBalance }, user, currentData)
    return updated || currentData
  }

  const convertToAccountCurrency = (amount, fromCurrency, accCurrency, rateUsed) => {
    return convertCurrency(amount, fromCurrency, accCurrency, rateUsed, bcvRate)
  }

  const handleAddTransaction = async (tx) => {
    try {
      let workingData = data
      const res = await insertRecord('transactions', tx, user, workingData)
      if (res.updated) workingData = res.updated

      if (tx.type === 'income' && tx.account_id) {
        const acc = workingData.accounts.find((a) => a.id === tx.account_id)
        const delta = convertToAccountCurrency(tx.amount, tx.currency, acc?.currency || tx.currency, tx.rate_used)
        workingData = await adjustAccountBalance(tx.account_id, delta, workingData)
      } else if (tx.type === 'expense' && tx.account_id) {
        const acc = workingData.accounts.find((a) => a.id === tx.account_id)
        const delta = convertToAccountCurrency(tx.amount, tx.currency, acc?.currency || tx.currency, tx.rate_used)
        workingData = await adjustAccountBalance(tx.account_id, -delta, workingData)
      } else if (tx.type === 'exchange') {
        workingData = await adjustAccountBalance(tx.account_id, -Number(tx.amount), workingData)
        workingData = await adjustAccountBalance(tx.target_account_id, Number(tx.target_amount), workingData)
      }

      if (user && isSupabaseConfigured) await reloadData(user)
      else setData(workingData)

      const label =
        tx.type === 'income'
          ? 'Ingreso guardado'
          : tx.type === 'expense'
          ? 'Gasto guardado'
          : 'Cambio registrado'
      addToast(label)
    } catch {
      addToast('Error al guardar el movimiento', 'error')
    }
  }

  const handleDeleteTransaction = async (tx) => {
    try {
      let workingData = data
      const updated = await deleteRecord('transactions', tx.id, user, workingData)
      if (updated) workingData = updated

      if (tx.type === 'income' && tx.account_id) {
        const acc = workingData.accounts.find((a) => a.id === tx.account_id)
        const delta = convertToAccountCurrency(tx.amount, tx.currency, acc?.currency || tx.currency, tx.rate_used)
        workingData = await adjustAccountBalance(tx.account_id, -delta, workingData)
      } else if (tx.type === 'expense' && tx.account_id) {
        const acc = workingData.accounts.find((a) => a.id === tx.account_id)
        const delta = convertToAccountCurrency(tx.amount, tx.currency, acc?.currency || tx.currency, tx.rate_used)
        workingData = await adjustAccountBalance(tx.account_id, delta, workingData)
      } else if (tx.type === 'exchange') {
        workingData = await adjustAccountBalance(tx.account_id, Number(tx.amount), workingData)
        workingData = await adjustAccountBalance(tx.target_account_id, -Number(tx.target_amount), workingData)
      }

      if (user && isSupabaseConfigured) await reloadData(user)
      else setData(workingData)
      addToast('Movimiento eliminado')
    } catch {
      addToast('No se pudo eliminar el movimiento', 'error')
    }
  }

  const handleAddDebt = async (debt, sourceAccountId = null) => {
    try {
      let workingData = data
      const res = await insertRecord('debts', debt, user, workingData)
      if (res.updated) workingData = res.updated

      if (debt.direction === 'receivable' && sourceAccountId) {
        const acc = workingData.accounts.find((a) => a.id === sourceAccountId)
        const delta = convertToAccountCurrency(
          debt.total_amount,
          debt.currency,
          acc?.currency || debt.currency,
          activeRate
        )
        workingData = await adjustAccountBalance(sourceAccountId, -delta, workingData)
      }

      if (user && isSupabaseConfigured) await reloadData(user)
      else setData(workingData)
      addToast(debt.direction === 'receivable' ? 'Préstamo registrado' : 'Deuda registrada')
    } catch {
      addToast('Error al registrar', 'error')
    }
  }

  const handlePayDebt = async (debt, payment) => {
    try {
      let workingData = data
      const res = await insertRecord('debt_payments', { ...payment, debt_id: debt.id }, user, workingData)
      if (res.updated) workingData = res.updated

      const newPaid = Number(debt.paid_amount) + Number(payment.amount_in_debt_currency)
      const newStatus = newPaid >= Number(debt.total_amount) - 0.005 ? 'paid' : 'partial'
      const debtUpd = await updateRecord(
        'debts',
        debt.id,
        { paid_amount: newPaid, status: newStatus },
        user,
        workingData
      )
      if (debtUpd) workingData = debtUpd

      if (payment.account_id) {
        const acc = workingData.accounts.find((a) => a.id === payment.account_id)
        const delta = convertToAccountCurrency(
          payment.amount,
          payment.currency,
          acc?.currency || payment.currency,
          payment.rate_used
        )
        const sign = debt.direction === 'receivable' ? 1 : -1
        workingData = await adjustAccountBalance(payment.account_id, sign * delta, workingData)
      }

      if (user && isSupabaseConfigured) await reloadData(user)
      else setData(workingData)
      addToast(debt.direction === 'receivable' ? 'Cobro registrado' : 'Abono registrado')
    } catch {
      addToast('Error al registrar el pago', 'error')
    }
  }

  const handleUpdateDebt = async (debtId, patch) => {
    try {
      const updated = await updateRecord('debts', debtId, patch, user, data)
      if (updated) setData(updated)
      else await reloadData(user)
      addToast('Cambios guardados')
    } catch {
      addToast('No se pudo actualizar', 'error')
    }
  }

  const handleDeleteDebt = async (debtId) => {
    try {
      const updated = await deleteRecord('debts', debtId, user, data)
      if (updated) setData(updated)
      else await reloadData(user)
      addToast('Registro eliminado')
    } catch {
      addToast('No se pudo eliminar', 'error')
    }
  }

  const handleAddGoal = async (goal) => {
    try {
      const res = await insertRecord('savings_goals', goal, user, data)
      if (res.updated) setData(res.updated)
      else await reloadData(user)
      addToast('Apartado creado')
    } catch {
      addToast('No se pudo crear el apartado', 'error')
    }
  }

  const handleMoveSavings = async (goal, move) => {
    try {
      let workingData = data
      const res = await insertRecord('savings_movements', { ...move, goal_id: goal.id }, user, workingData)
      if (res.updated) workingData = res.updated

      const current = Number(goal.current_amount || 0)
      const replenish = Number(goal.to_replenish || 0)

      let nextAmount = current
      let nextReplenish = replenish

      if (move.type === 'deposit') {
        nextAmount = current + Number(move.amount)
        nextReplenish = Math.max(0, replenish - Number(move.amount))
      } else {
        nextAmount = Math.max(0, current - Number(move.amount))
        if (move.mark_replenish) {
          nextReplenish = replenish + Number(move.amount)
        }
      }

      const goalUpd = await updateRecord(
        'savings_goals',
        goal.id,
        { current_amount: nextAmount, to_replenish: nextReplenish },
        user,
        workingData
      )
      if (goalUpd) workingData = goalUpd

      if (user && isSupabaseConfigured) await reloadData(user)
      else setData(workingData)
      addToast(move.type === 'deposit' ? 'Aporte registrado' : 'Retiro registrado')
    } catch {
      addToast('Error al registrar movimiento de ahorro', 'error')
    }
  }

  const handleDeleteGoal = async (goalId) => {
    try {
      const updated = await deleteRecord('savings_goals', goalId, user, data)
      if (updated) setData(updated)
      else await reloadData(user)
      addToast('Apartado eliminado')
    } catch {
      addToast('No se pudo eliminar el apartado', 'error')
    }
  }

  return (
    <div className="min-h-screen bg-bg pb-24 text-ink sm:pb-12">
      <RateBar
        rate={activeRate}
        displayCurrency={displayCurrency}
        onChangeDisplayCurrency={setDisplayCurrency}
        loadingData={loadingData}
        onOpenSettings={() => setShowSettings(true)}
      />

      {/* Navegación Desktop */}
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <nav
          aria-label="Secciones principales"
          className="mb-6 hidden gap-6 border-b border-border pt-2 sm:flex"
        >
          {TABS.map((t) => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative flex items-center gap-2 border-b-2 pb-3 pt-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active
                    ? 'border-accent text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-accent' : 'text-ink-subtle'}`} />
                {t.label}
              </button>
            )
          })}
        </nav>

        {/* Contenido principal */}
        <main className="pt-5 sm:pt-0">
          {tab === 'dashboard' && (
            <Dashboard
              data={data}
              rate={activeRate}
              bcvRate={bcvRate}
              displayCurrency={displayCurrency}
              loadingData={loadingData}
              onAddAccount={handleAddAccount}
              onUpdateAccount={handleUpdateAccount}
              onDeleteAccount={handleDeleteAccount}
              onReassignOrphans={handleReassignOrphans}
              onNavigate={setTab}
            />
          )}
          {tab === 'movements' && (
            <Movements
              data={data}
              rate={activeRate}
              bcvRate={bcvRate}
              loadingData={loadingData}
              onAddTransaction={handleAddTransaction}
              onDeleteTransaction={handleDeleteTransaction}
              onAddCategory={handleAddCategory}
            />
          )}
          {tab === 'debts' && (
            <Debts
              data={data}
              rate={activeRate}
              bcvRate={bcvRate}
              loadingData={loadingData}
              onAddDebt={handleAddDebt}
              onUpdateDebt={handleUpdateDebt}
              onPayDebt={handlePayDebt}
              onDeleteDebt={handleDeleteDebt}
            />
          )}
          {tab === 'savings' && (
            <Savings
              data={data}
              loadingData={loadingData}
              onAddGoal={handleAddGoal}
              onMoveSavings={handleMoveSavings}
              onDeleteGoal={handleDeleteGoal}
            />
          )}
        </main>
      </div>

      {/* Navegación Móvil Inferior */}
      <nav
        aria-label="Navegación móvil"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden"
      >
        {TABS.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition ${
                active ? 'text-accent' : 'text-ink-subtle'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{t.label}</span>
            </button>
          )
        })}
      </nav>

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          rates={rates}
          manualRate={manualRate}
          onManualRate={(val) => {
            setManualRate(val)
            addToast(val === null ? 'Tasa automática restaurada' : `Tasa manual: ${val.toFixed(2)} Bs.`)
          }}
          onRefreshRate={async () => {
            setManualRate(null)
            await refreshRates()
            addToast('Tasas actualizadas')
          }}
          loadingRate={loadingRate}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          user={user}
          onOpenAuth={() => setShowAuth(true)}
          onSignOut={() => {
            supabase?.auth.signOut()
            addToast('Sesión cerrada')
          }}
        />
      )}

      {showAuth && <AuthModal onClose={() => setShowAuth(false)} />}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
