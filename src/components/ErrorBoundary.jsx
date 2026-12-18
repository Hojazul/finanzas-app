import { Component } from 'react'

/**
 * Red de seguridad global.
 *
 * Sin esto, cualquier error de render desmonta todo el árbol y React deja la
 * página en blanco/negro sin explicación. Aquí se muestra un aviso recuperable
 * con el detalle técnico, para no perder el acceso a la app.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    // Queda en consola para diagnóstico; no se envía a ningún servidor.
    console.error('Error de render:', error, info?.componentStack)
  }

  handleReload = () => {
    this.setState({ error: null })
    if (typeof window !== 'undefined') window.location.reload()
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    const message = error?.message || String(error)

    return (
      <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-auto bg-bg px-4 py-6 text-ink">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-lg">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-negative-soft text-lg font-bold text-negative">
            !
          </div>
          <h1 className="mt-4 text-base font-bold text-ink">Algo falló al dibujar la app</h1>
          <p className="mt-1 text-xs text-ink-subtle">
            Tus datos siguen guardados. Recarga para volver a entrar.
          </p>

          <button
            type="button"
            onClick={this.handleReload}
            className="press mt-5 w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-accent-ink hover:bg-accent-hover"
          >
            Recargar app
          </button>

          <details className="mt-4 text-left">
            <summary className="cursor-pointer text-[11px] text-ink-muted">Detalle técnico</summary>
            <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-surface-subtle p-2 font-mono text-[10px] text-ink-muted">
              {message}
            </pre>
          </details>
        </div>
      </div>
    )
  }
}
