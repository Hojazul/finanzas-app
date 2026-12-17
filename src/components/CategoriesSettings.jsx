import { useState } from 'react'
import { Plus, Pencil, Trash2, Loader2, X, Check, Lock } from 'lucide-react'
import TagVisibilitySwitch from './TagVisibilitySwitch'
import { usePreferences } from '../context/PreferencesContext'

const emptyForm = { name: '', type: 'expense', color: '#b54708' }

export default function CategoriesSettings({ data, actions }) {
  const { showCategoryTag, setShowCategoryTag } = usePreferences()
  const categories = [...(data.categories || [])].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'income' ? -1 : 1
    return String(a.name || '').localeCompare(String(b.name || ''), 'es')
  })

  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState(emptyForm)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState({ name: '', color: '#10b981' })
  const [savingId, setSavingId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [error, setError] = useState('')

  const handleAdd = async (e) => {
    e.preventDefault()
    if (adding) return
    if (!addForm.name.trim()) {
      setError('El nombre es requerido')
      return
    }
    setError('')
    setAdding(true)
    try {
      const res = await actions.addCategory({
        name: addForm.name.trim(),
        type: addForm.type,
        color: addForm.color,
      })
      if (res.ok) {
        setAddForm(emptyForm)
        setShowAdd(false)
      }
    } finally {
      setAdding(false)
    }
  }

  const startEdit = (cat) => {
    setDeleteId(null)
    setShowAdd(false)
    setEditingId(cat.id)
    setEditForm({ name: cat.name || '', color: cat.color || '#10b981' })
    setError('')
  }

  const handleSaveEdit = async (e, cat) => {
    e.preventDefault()
    if (savingId) return
    if (!editForm.name.trim()) {
      setError('El nombre es requerido')
      return
    }
    setError('')
    setSavingId(cat.id)
    try {
      const res = await actions.updateCategory(cat.id, {
        name: editForm.name.trim(),
        color: editForm.color,
      })
      if (res.ok) setEditingId(null)
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] text-ink-subtle">
          Organiza tus categorías de ingreso y gasto. La categoría de sistema
          &quot;Comisiones y cargos&quot; no se puede editar ni eliminar.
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
          Nueva
        </button>
      </div>

      <TagVisibilitySwitch
        label="Mostrar categoría en las tarjetas"
        description="Añade el chip de categoría a cada movimiento del historial."
        checked={showCategoryTag}
        onChange={setShowCategoryTag}
        ariaLabel="Mostrar chip de categoría en movimientos"
      />

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/60 p-3"
        >
          <p className="text-xs font-semibold text-ink">Nueva categoría</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Nombre
              </label>
              <input
                type="text"
                required
                value={addForm.name}
                onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Tipo
              </label>
              <select
                value={addForm.type}
                onChange={(e) => setAddForm({ ...addForm, type: e.target.value })}
                className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
              >
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                Color
              </label>
              <input
                type="color"
                value={addForm.color}
                onChange={(e) => setAddForm({ ...addForm, color: e.target.value })}
                className="h-8 w-full cursor-pointer rounded-lg border border-border-strong bg-surface px-1"
              />
            </div>
          </div>
          {error && <p className="text-[11px] font-medium text-negative">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={adding}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
            >
              {adding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {adding ? 'Creando...' : 'Crear categoría'}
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
        {categories.map((cat) => (
          <div key={cat.id} className="p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-black/10"
                  style={{ backgroundColor: cat.color || '#667085' }}
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink">{cat.name}</p>
                  <p className="mt-0.5 text-[11px] text-ink-subtle">
                    {cat.type === 'income' ? 'Ingreso' : 'Gasto'}
                    {cat.is_system ? ' · Sistema' : ''}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {cat.is_system ? (
                  <span
                    className="rounded-lg p-1.5 text-ink-subtle"
                    title="Categoría del sistema (protegida)"
                  >
                    <Lock className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => startEdit(cat)}
                      aria-label={`Editar ${cat.name}`}
                      className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteId(deleteId === cat.id ? null : cat.id)}
                      aria-label={`Eliminar ${cat.name}`}
                      className="rounded-lg p-1.5 text-ink-subtle hover:bg-negative-soft hover:text-negative"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {editingId === cat.id && (
              <form
                onSubmit={(e) => handleSaveEdit(e, cat)}
                className="mt-3 space-y-2 rounded-lg border border-border bg-surface-subtle/60 p-3"
              >
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                      Nombre
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      className="w-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-ink-muted">
                      Color
                    </label>
                    <input
                      type="color"
                      value={editForm.color}
                      onChange={(e) => setEditForm({ ...editForm, color: e.target.value })}
                      className="h-8 w-full cursor-pointer rounded-lg border border-border-strong bg-surface px-1"
                    />
                  </div>
                  <p className="self-end text-[11px] text-ink-subtle">
                    Tipo: {cat.type === 'income' ? 'Ingreso' : 'Gasto'}
                  </p>
                </div>
                {error && <p className="text-[11px] font-medium text-negative">{error}</p>}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingId === cat.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
                  >
                    {savingId === cat.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    {savingId === cat.id ? 'Guardando...' : 'Guardar'}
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

            {deleteId === cat.id && (
              <div className="mt-2 rounded-lg border border-negative/30 bg-negative-soft p-2.5 text-[11px]">
                <p className="text-ink-muted">
                  ¿Eliminar <strong className="text-ink">{cat.name}</strong>? Los movimientos que
                  la usen quedarán como &quot;Sin categoría&quot;.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={deletingId === cat.id}
                    onClick={async () => {
                      setDeletingId(cat.id)
                      try {
                        const res = await actions.deleteCategory(cat.id)
                        if (res.ok) setDeleteId(null)
                      } finally {
                        setDeletingId(null)
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-negative px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {deletingId === cat.id && <Loader2 className="h-3 w-3 animate-spin" />}
                    {deletingId === cat.id ? 'Eliminando...' : 'Sí, eliminar'}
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
