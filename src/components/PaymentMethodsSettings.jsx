import { useState } from 'react'
import { Plus, Pencil, Trash2, Loader2, X, Check } from 'lucide-react'
import AmountInput from './AmountInput'
import TagVisibilitySwitch from './TagVisibilitySwitch'
import { usePreferences } from '../context/PreferencesContext'
import {
  PAYMENT_METHOD_KINDS,
  PAYMENT_METHOD_KIND_LABELS,
  FEE_TYPES,
  CURRENCY_OPTIONS,
  CURRENCY_LABELS,
} from '../lib/ledger/constants'
import { describeMethodFee } from '../lib/fees'

const emptyForm = {
  name: '',
  kind: 'other',
  currency: '',
  fee_type: 'none',
  fee_value: '0',
  min_fee: '0',
  is_active: true,
  sort_order: '100',
}

function methodToForm(m) {
  return {
    name: m.name || '',
    kind: m.kind || 'other',
    currency: m.currency || '',
    fee_type: m.fee_type || 'none',
    fee_value: m.fee_value != null ? String(m.fee_value).replace('.', ',') : '0',
    min_fee: m.min_fee != null ? String(m.min_fee).replace('.', ',') : '0',
    is_active: m.is_active !== false,
    sort_order: String(m.sort_order ?? 0),
  }
}

function formToPayload(form) {
  const toNum = (v) => {
    const n = Number(String(v).replace(',', '.'))
    return Number.isFinite(n) ? Math.max(0, n) : 0
  }
  return {
    name: form.name.trim(),
    kind: form.kind,
    currency: form.currency || null,
    fee_type: form.fee_type,
    fee_value: toNum(form.fee_value),
    min_fee: toNum(form.min_fee),
    is_active: Boolean(form.is_active),
    sort_order: Number(form.sort_order) || 0,
  }
}

export default function PaymentMethodsSettings({ data, actions }) {
  const { showMethodTag, setShowMethodTag } = usePreferences()
  const methods = [...(data.payment_methods || [])].sort(
    (a, b) => (a.sort_order || 0) - (b.sort_order || 0)
  )
  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState(emptyForm)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState(emptyForm)
  const [savingId, setSavingId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [error, setError] = useState('')

  const handleAdd = async (e) => {
    e.preventDefault()
    if (adding) return
    const payload = formToPayload(addForm)
    if (!payload.name) {
      setError('El nombre es requerido')
      return
    }
    setError('')
    setAdding(true)
    try {
      const res = await actions.addPaymentMethod(payload)
      if (res.ok) {
        setAddForm(emptyForm)
        setShowAdd(false)
      }
    } finally {
      setAdding(false)
    }
  }

  const startEdit = (m) => {
    setDeleteId(null)
    setShowAdd(false)
    setEditingId(m.id)
    setEditForm(methodToForm(m))
    setError('')
  }

  const handleSaveEdit = async (e, id) => {
    e.preventDefault()
    if (savingId) return
    const payload = formToPayload(editForm)
    if (!payload.name) {
      setError('El nombre es requerido')
      return
    }
    setError('')
    setSavingId(id)
    try {
      const res = await actions.updatePaymentMethod(id, payload)
      if (res.ok) setEditingId(null)
    } finally {
      setSavingId(null)
    }
  }

  const renderFields = (form, setForm) => (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-ink-muted">Nombre</label>
          <input
            type="text"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-ink-muted">Tipo</label>
          <select
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value })}
            className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
          >
            {PAYMENT_METHOD_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-ink-muted">Moneda</label>
          <select
            value={form.currency}
            onChange={(e) => setForm({ ...form, currency: e.target.value })}
            className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
          >
            <option value="">Cualquiera</option>
            {CURRENCY_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-ink-muted">
            Tipo de comisión
          </label>
          <select
            value={form.fee_type}
            onChange={(e) => setForm({ ...form, fee_type: e.target.value })}
            className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
          >
            {FEE_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {form.fee_type !== 'none' && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-ink-muted">
              {form.fee_type === 'percent' ? 'Porcentaje (%)' : 'Monto fijo'}
            </label>
            <AmountInput
              value={form.fee_value}
              onChange={(e) => setForm({ ...form, fee_value: e.target.value })}
              className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-ink-muted">
              Mínimo (en moneda)
            </label>
            <AmountInput
              value={form.min_fee}
              onChange={(e) => setForm({ ...form, min_fee: e.target.value })}
              className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink outline-none focus:border-accent"
            />
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
          <input
            type="checkbox"
            checked={form.is_active}
            onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            className="rounded border-border-strong accent-accent"
          />
          Activo
        </label>
        <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
          Orden
          <input
            type="number"
            value={form.sort_order}
            onChange={(e) => setForm({ ...form, sort_order: e.target.value })}
            className="w-16 rounded-lg border border-border-strong bg-surface px-2 py-1 text-xs tabular-nums text-ink outline-none focus:border-accent"
          />
        </div>
      </div>
    </div>
  )

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] text-ink-subtle">
          La comisión se calcula con el método elegido al registrar cada movimiento (puedes
          sobrescribirla en el formulario). En porcentual, 0,30 = 0,30 %.
        </p>
        <button
          type="button"
          onClick={() => {
            setEditingId(null)
            setDeleteId(null)
            setShowAdd((v) => !v)
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Plus className="h-3.5 w-3.5" />
          Nuevo
        </button>
      </div>

      <TagVisibilitySwitch
        label="Mostrar método en las tarjetas"
        description="Añade el chip del método usado a cada movimiento del historial."
        checked={showMethodTag}
        onChange={setShowMethodTag}
        ariaLabel="Mostrar chip de método de pago en movimientos"
      />

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/60 p-3"
        >
          <p className="text-xs font-semibold text-ink">Nuevo método de pago</p>
          {renderFields(addForm, setAddForm)}
          {error && <p className="text-[11px] font-medium text-negative">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={adding}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
            >
              {adding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {adding ? 'Creando...' : 'Crear método'}
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      <div className="divide-y divide-border rounded-xl border border-border bg-surface">
        {methods.map((m) => (
          <div key={m.id} className="p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className={`text-xs font-semibold ${m.is_active === false ? 'text-ink-subtle line-through' : 'text-ink'}`}>
                  {m.name}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-subtle">
                  {PAYMENT_METHOD_KIND_LABELS[m.kind] || m.kind} ·{' '}
                  {m.currency ? CURRENCY_LABELS[m.currency] || m.currency : 'Cualquier moneda'} ·{' '}
                  {describeMethodFee(m)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => startEdit(m)}
                  aria-label={`Editar ${m.name}`}
                  className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteId(deleteId === m.id ? null : m.id)}
                  aria-label={`Eliminar ${m.name}`}
                  className="rounded-lg p-1.5 text-ink-subtle hover:bg-negative-soft hover:text-negative"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {editingId === m.id && (
              <form onSubmit={(e) => handleSaveEdit(e, m.id)} className="mt-3 space-y-2.5 rounded-lg border border-border bg-surface-subtle/60 p-3">
                {renderFields(editForm, setEditForm)}
                {error && <p className="text-[11px] font-medium text-negative">{error}</p>}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingId === m.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
                  >
                    {savingId === m.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    {savingId === m.id ? 'Guardando...' : 'Guardar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" /> Cancelar
                  </button>
                </div>
              </form>
            )}

            {deleteId === m.id && (
              <div className="mt-2 rounded-lg border border-negative/30 bg-negative-soft p-2.5 text-[11px]">
                <p className="text-ink-muted">
                  ¿Eliminar <strong className="text-ink">{m.name}</strong>? Los movimientos
                  anteriores conservarán el nombre del método.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={deletingId === m.id}
                    onClick={async () => {
                      setDeletingId(m.id)
                      try {
                        const res = await actions.deletePaymentMethod(m.id)
                        if (res.ok) setDeleteId(null)
                      } finally {
                        setDeletingId(null)
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-negative px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {deletingId === m.id && <Loader2 className="h-3 w-3 animate-spin" />}
                    {deletingId === m.id ? 'Eliminando...' : 'Sí, eliminar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(null)}
                    className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-ink-muted"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
