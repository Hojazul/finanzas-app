import { useMemo, useState } from 'react'
import { BarChart3, RefreshCw, Trash2 } from 'lucide-react'
import { getSamples, resetSamples, summarize } from '../lib/perf'

function fmtMs(value) {
  if (!Number.isFinite(value)) return '—'
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`
  return `${Math.round(value)} ms`
}

function fmtKb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  return `${Math.round(bytes / 1024)} KB`
}

const METRIC_LABELS = {
  'app.ready': 'App lista (bundle → primer pintado)',
  'bundle.js': 'JS descargado (red)',
  'bundle.js.decoded': 'JS ejecutado (sin comprimir)',
  'nav.ttfb': 'Respuesta del servidor (TTFB)',
  'nav.dom': 'DOM interactivo',
  'data.load': 'Carga inicial de datos (7 tablas)',
  'data.refetch': 'Recarga tras guardar (7 tablas)',
  'data.refetch.partial': 'Recarga tras guardar (solo tablas afectadas)',
  'save.write': 'Guardar: escritura',
  'save.total': 'Guardar: total hasta cerrar modal',
  'modal.mount': 'Abrir modal (clic → visible)',
  'section.switch': 'Cambiar de sección',
  'voice.record': 'Dictado (grabación → pendiente)',
  'voice.transcribe': 'Dictado (transcripción)',
  'longtask > 50 ms': 'Tareas largas (> 50 ms)',
}

function networkSnapshot() {
  if (typeof performance === 'undefined') return { js: 0, jsDecoded: 0 }
  const resources = performance.getEntriesByType('resource') || []
  let js = 0
  let jsDecoded = 0
  for (const entry of resources) {
    if (!/\.js(\?|$)/.test(entry.name)) continue
    if (entry.transferSize) js += entry.transferSize
    if (entry.decodedBodySize) jsDecoded += entry.decodedBodySize
  }
  return { js, jsDecoded }
}

function navigationSnapshot() {
  if (typeof performance === 'undefined') return {}
  const nav = performance.getEntriesByType('navigation')?.[0]
  if (!nav) return {}
  return {
    ttfb: nav.responseStart,
    dom: nav.domInteractive,
  }
}

export default function PerfDiagnostics() {
  const [version, setVersion] = useState(0)

  const rows = useMemo(() => {
    // `version` fuerza el recálculo tras actualizar o borrar muestras.
    void version
    return summarize()
  }, [version])

  const network = useMemo(() => {
    void version
    return networkSnapshot()
  }, [version])

  const nav = useMemo(() => {
    void version
    return navigationSnapshot()
  }, [version])

  const totalSamples = rows.reduce((acc, row) => acc + row.count, 0)

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <BarChart3 className="h-4 w-4 text-ink-subtle" aria-hidden="true" />
          Rendimiento
        </h3>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setVersion((v) => v + 1)}
            className="rounded-lg border border-border bg-surface-subtle px-2 py-1 text-[11px] font-medium text-ink hover:border-border-strong"
          >
            <RefreshCw className="mr-1 inline h-3 w-3" />
            Actualizar
          </button>
          <button
            type="button"
            onClick={() => {
              resetSamples()
              setVersion((v) => v + 1)
            }}
            title="Borrar mediciones"
            aria-label="Borrar mediciones"
            className="rounded-lg border border-border bg-surface-subtle px-2 py-1 text-[11px] text-ink-muted hover:border-border-strong hover:text-ink"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      <p className="text-[11px] text-ink-subtle">
        Mediciones en este dispositivo (no se envían a ningún lado).{' '}
        {totalSamples > 0
          ? `${totalSamples} muestras guardadas.`
          : 'Aún no hay muestras: usa la app y vuelve aquí.'}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-border bg-surface-subtle/60 p-3">
          <p className="text-[11px] font-medium text-ink-subtle">JS en red</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
            {fmtKb(network.js)}
          </p>
          <p className="text-[10px] text-ink-subtle">{fmtKb(network.jsDecoded)} sin comprimir</p>
        </div>
        <div className="rounded-xl border border-border bg-surface-subtle/60 p-3">
          <p className="text-[11px] font-medium text-ink-subtle">Servidor (TTFB)</p>
          <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
            {fmtMs(nav.ttfb)}
          </p>
          <p className="text-[10px] text-ink-subtle">DOM: {fmtMs(nav.dom)}</p>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-[11px] text-ink-subtle">
          Sin datos todavía.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-[11px] tabular-nums">
            <thead className="bg-surface-subtle text-ink-subtle">
              <tr>
                <th className="px-2.5 py-1.5 font-medium">Métrica</th>
                <th className="px-2 py-1.5 text-right font-medium">n</th>
                <th className="px-2 py-1.5 text-right font-medium">p50</th>
                <th className="px-2 py-1.5 text-right font-medium">p95</th>
                <th className="px-2.5 py-1.5 text-right font-medium">máx</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.metric} className="border-t border-border">
                  <td className="px-2.5 py-1.5 text-ink">
                    {METRIC_LABELS[row.metric] || row.metric}
                  </td>
                  <td className="px-2 py-1.5 text-right text-ink-muted">{row.count}</td>
                  <td className="px-2 py-1.5 text-right font-semibold text-ink">
                    {fmtMs(row.p50)}
                  </td>
                  <td className="px-2 py-1.5 text-right text-ink">{fmtMs(row.p95)}</td>
                  <td className="px-2.5 py-1.5 text-right text-ink-muted">{fmtMs(row.max)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <details className="rounded-xl border border-border bg-surface px-3 py-2 text-[11px]">
        <summary className="cursor-pointer text-ink-muted">Exportar mediciones</summary>
        <textarea
          readOnly
          className="mt-2 h-40 w-full resize-y rounded-lg border border-border bg-surface-subtle p-2 font-mono text-[10px] text-ink"
          value={JSON.stringify({ samples: getSamples(), summary: rows }, null, 1)}
          aria-label="Mediciones en JSON"
        />
      </details>
    </section>
  )
}
