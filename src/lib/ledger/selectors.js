import { toUSDT, convertCurrency, todayISO, daysUntil } from '../formatters.js'

const num = (v) => Number(v) || 0
const r4 = (v) => Number(Number(v).toFixed(4))
const EPS = 0.005

export function buildLegsByMovement(legs = []) {
  const map = new Map()
  for (const leg of legs) {
    if (!leg?.movement_id) continue
    if (!map.has(leg.movement_id)) map.set(leg.movement_id, [])
    map.get(leg.movement_id).push(leg)
  }
  return map
}

export function getPostedMovementIds(movements = []) {
  const set = new Set()
  for (const m of movements) if (m.status !== 'voided') set.add(m.id)
  return set
}

export function getAccountBalanceMap(accounts = [], movements = [], legs = []) {
  const posted = getPostedMovementIds(movements)
  const map = new Map()
  for (const acc of accounts) map.set(acc.id, num(acc.opening_balance))
  for (const leg of legs) {
    if (!leg?.account_id) continue
    if (!posted.has(leg.movement_id)) continue
    map.set(leg.account_id, (map.get(leg.account_id) || 0) + num(leg.delta))
  }
  return map
}

export function getAccountMovementCountMap(legs = []) {
  const map = new Map()
  for (const leg of legs) {
    if (!leg?.account_id) continue
    map.set(leg.account_id, (map.get(leg.account_id) || 0) + 1)
  }
  return map
}

export function getGoalStatesMap(goals = [], movements = [], legs = []) {
  const posted = getPostedMovementIds(movements)
  const state = new Map()
  for (const goal of goals) {
    state.set(goal.id, {
      current: 0,
      pendingReplenish: 0,
      completed: false,
      progress: 0,
      history: [],
    })
  }
  for (const leg of legs) {
    if (!leg?.savings_goal_id) continue
    if (!posted.has(leg.movement_id)) continue
    const s = state.get(leg.savings_goal_id)
    if (s) s.current += num(leg.delta)
  }
  for (const m of movements) {
    if (!m?.savings_goal_id) continue
    const s = state.get(m.savings_goal_id)
    if (!s) continue
    s.history.push(m)
    if (m.status !== 'voided') s.pendingReplenish += num(m.replenish_delta)
  }
  for (const goal of goals) {
    const s = state.get(goal.id)
    if (!s) continue
    s.current = r4(s.current)
    s.pendingReplenish = r4(Math.max(0, s.pendingReplenish))
    if (Math.abs(s.current) < 0.00005) s.current = 0
    const target = num(goal.target_amount)
    s.completed = goal.kind === 'goal' && target > 0 && s.current >= target - EPS
    s.progress = goal.kind === 'goal' && target > 0 ? Math.min(100, (s.current / target) * 100) : 0
    s.history.sort(compareMovementsDesc)
  }
  return state
}

export function getDebtStatesMap(debts = [], movements = []) {
  const state = new Map()
  for (const debt of debts) {
    state.set(debt.id, {
      paid: 0,
      remaining: Math.max(0, num(debt.total_amount)),
      status: 'pending',
      progress: 0,
      history: [],
    })
  }
  for (const m of movements) {
    if (!m?.debt_id) continue
    const s = state.get(m.debt_id)
    if (!s) continue
    s.history.push(m)
    if (
      m.status !== 'voided' &&
      (m.type === 'debt_payment' || m.type === 'debt_collection')
    ) {
      s.paid += num(m.debt_amount)
    }
  }
  for (const debt of debts) {
    const s = state.get(debt.id)
    if (!s) continue
    const total = Math.max(0, num(debt.total_amount))
    s.paid = r4(Math.min(total, Math.max(0, s.paid)))
    s.remaining = r4(Math.max(0, total - s.paid))
    s.status = s.remaining <= EPS ? 'paid' : s.paid > EPS ? 'partial' : 'pending'
    s.progress = total > 0 ? Math.min(100, (s.paid / total) * 100) : 0
    s.history.sort(compareMovementsDesc)
  }
  return state
}

export function compareMovementsDesc(a, b) {
  const da = a.date || ''
  const db = b.date || ''
  if (da !== db) return db.localeCompare(da)
  const ca = a.created_at || ''
  const cb = b.created_at || ''
  return cb.localeCompare(ca)
}

export function getMovementDateRange(period, today = todayISO()) {
  const nowDate = new Date(today + 'T00:00:00')
  return (dateStr) => {
    if (!dateStr) return false
    if (period === 'all') return true
    if (period === 'day') return dateStr === today
    const txDate = new Date(dateStr + 'T00:00:00')
    const diffDays = Math.round((nowDate - txDate) / (1000 * 60 * 60 * 24))
    if (period === 'week') return diffDays >= 0 && diffDays < 7
    return dateStr.slice(0, 7) === today.slice(0, 7)
  }
}

export function getPeriodSummary(movements = [], categories = [], period = 'month', today = todayISO()) {
  const inRange = getMovementDateRange(period, today)
  const postedInRange = movements.filter(
    (m) => m.status !== 'voided' && inRange(m.date)
  )
  let incomeUSDT = 0
  let expenseUSDT = 0
  let feesUSDT = 0
  const totals = new Map()

  for (const m of postedInRange) {
    feesUSDT += num(m.fee_usdt)
    if (m.type === 'income') {
      incomeUSDT += num(m.amount_usdt)
    } else if (m.type === 'expense') {
      const amount = num(m.amount_usdt)
      expenseUSDT += amount
      const catId = m.category_id || 'sin-categoria'
      if (!totals.has(catId)) {
        const cat = categories.find((c) => c.id === m.category_id)
        totals.set(catId, {
          id: catId,
          name: cat?.name || 'Sin categoría',
          color: cat?.color || '#667085',
          amountUSDT: 0,
        })
      }
      totals.get(catId).amountUSDT += amount
    }
  }

  const categoryTotals = Array.from(totals.values())
  if (feesUSDT > EPS) {
    categoryTotals.push({
      id: 'fees',
      name: 'Comisiones y cargos',
      color: '#64748b',
      amountUSDT: feesUSDT,
    })
  }
  categoryTotals.sort((a, b) => b.amountUSDT - a.amountUSDT)
  for (const c of categoryTotals) c.amountUSDT = r4(c.amountUSDT)
  incomeUSDT = r4(incomeUSDT)
  expenseUSDT = r4(expenseUSDT)
  feesUSDT = r4(feesUSDT)
  const totalExpenseUSDT = r4(expenseUSDT + feesUSDT)
  return {
    incomeUSDT,
    expenseUSDT,
    feesUSDT,
    totalExpenseUSDT,
    netUSDT: r4(incomeUSDT - totalExpenseUSDT),
    categoryTotals,
    count: postedInRange.length,
  }
}

export function getLiquidityUSDT(accounts = [], balanceMap, rate, bcvRate) {
  return accounts
    .filter((a) => !a.archived_at)
    .reduce((sum, a) => sum + toUSDT(balanceMap.get(a.id) || 0, a.currency, rate, bcvRate), 0)
}

export function getSavingsUSDT(goals = [], goalStates, rate, bcvRate) {
  return goals
    .filter((g) => !g.archived_at)
    .reduce((sum, g) => sum + toUSDT(goalStates.get(g.id)?.current || 0, g.currency, rate, bcvRate), 0)
}

export function getDebtsSummary(debts = [], debtStates, rate, bcvRate) {
  let payableUSDT = 0
  let receivableUSDT = 0
  let payableCount = 0
  let receivableCount = 0
  for (const d of debts) {
    if (d.archived_at) continue
    const s = debtStates.get(d.id)
    if (!s || s.remaining <= EPS) continue
    const value = toUSDT(s.remaining, d.currency, rate, bcvRate)
    if ((d.direction || 'payable') === 'payable') {
      payableUSDT += value
      payableCount += 1
    } else {
      receivableUSDT += value
      receivableCount += 1
    }
  }
  return { payableUSDT, receivableUSDT, payableCount, receivableCount }
}

export function getUpcomingDebts(debts = [], debtStates, today = todayISO(), maxDays = 3) {
  return debts
    .filter((d) => !d.archived_at && d.due_date)
    .map((d) => {
      const s = debtStates.get(d.id)
      const remaining = s?.remaining || 0
      return { ...d, remaining, daysLeft: daysUntil(d.due_date, today) }
    })
    .filter((d) => d.remaining > EPS && d.daysLeft !== null && d.daysLeft <= maxDays)
    .sort((a, b) => a.daysLeft - b.daysLeft)
}

export function getVisibleMovements(
  movements = [],
  { period = 'all', type = 'all', category = 'all', includeVoided = false } = {},
  today = todayISO()
) {
  const inRange = getMovementDateRange(period, today)
  return movements
    .filter((m) => includeVoided || m.status !== 'voided')
    .filter((m) => inRange(m.date))
    .filter((m) => {
      if (type === 'all') return true
      if (type === 'debt') return ['debt_borrow', 'debt_loan', 'debt_payment', 'debt_collection'].includes(m.type)
      if (type === 'savings') return ['savings_deposit', 'savings_withdrawal'].includes(m.type)
      if (type === 'adjustment') return ['adjustment_in', 'adjustment_out'].includes(m.type)
      return m.type === type
    })
    .filter((m) => {
      if (category === 'all' || !category) return true
      if (category === 'none') return !m.category_id
      return m.category_id === category
    })
    .sort(compareMovementsDesc)
}

export function convertWithRates(amount, fromCurrency, toCurrency, rate, bcvRate) {
  return convertCurrency(amount, fromCurrency, toCurrency, rate, bcvRate)
}
