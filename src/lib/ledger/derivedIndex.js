import {
  buildLegsByMovement,
  getAccountBalanceMap,
  getAccountMovementCountMap,
  getDebtStatesMap,
  getGoalStatesMap,
} from './selectors.js'
import { todayISO } from '../formatters.js'

/**
 * Índice derivado del libro, calculado **una vez por cambio de `data`**.
 *
 * Antes, cada sección (Dashboard, Movimientos, Deudas, Ahorro) y cada
 * formulario recalculaban los mismos mapas al montarse: abrir una pestaña
 * recorría movimientos y patas 3–4 veces. La Fase 0 midió hasta 924 ms en el
 * peor cambio de sección. Aquí el trabajo se hace una sola vez y se comparte.
 *
 * Todo lo que devuelve es de solo lectura: nadie debe mutar los mapas.
 */
export function buildDerivedIndex(data = {}) {
  const accounts = data.accounts || []
  const movements = data.movements || []
  const legs = data.movement_legs || []
  const debts = data.debts || []
  const goals = data.savings_goals || []
  const categories = data.categories || []
  const methods = data.payment_methods || []

  return {
    today: todayISO(),
    movementsById: new Map(movements.map((m) => [m.id, m])),
    legsByMovement: buildLegsByMovement(legs),
    balances: getAccountBalanceMap(accounts, movements, legs),
    movementCounts: getAccountMovementCountMap(legs),
    goalStates: getGoalStatesMap(goals, movements, legs),
    debtStates: getDebtStatesMap(debts, movements),
    accountById: new Map(accounts.map((a) => [a.id, a])),
    categoryById: new Map(categories.map((c) => [c.id, c])),
    methodById: new Map(methods.map((m) => [m.id, m])),
    debtById: new Map(debts.map((d) => [d.id, d])),
    goalById: new Map(goals.map((g) => [g.id, g])),
    sortedCategories: [...categories].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'es')
    ),
  }
}
