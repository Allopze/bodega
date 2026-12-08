"use client"

import React from "react"
import { ChartLineUp } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { reportBoundaryError } from "@/lib/observability/sentry-client"

interface Props {
  children: React.ReactNode
  /** Etiqueta del gráfico para el mensaje de error (ej. "Evolución mensual"). */
  chartName?: string
  /** El gráfico trae su propia tabla «Ver datos» dentro del mismo chunk que puede fallar. */
  hasDataTable?: boolean
  /**
   * Se llama al pulsar «Reintentar», justo antes de volver a montar los hijos.
   * Un gráfico diferido (`next/dynamic` → `React.lazy`) guarda la promesa
   * rechazada de su chunk: remontarlo relanza el mismo error sin volver a pedir
   * nada. `lazyChart` usa esto para cambiar el `lazy` por uno nuevo.
   */
  onRetry?: () => void
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ChartErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error) {
    reportBoundaryError(error)
  }

  private retry = () => {
    this.props.onRetry?.()
    this.setState({ hasError: false, error: null })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex h-64 flex-col items-center justify-center border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-6 text-center"
        >
          <ChartLineUp size={24} className="mb-2 text-[var(--color-warning-ink)]" aria-hidden />
          <p className="max-w-64 text-sm leading-5 text-[var(--color-text-muted)]">
            No se pudo dibujar {this.props.chartName ?? "este gráfico"}.
            {this.props.hasDataTable ? " Los datos siguen disponibles en la tabla." : ""}
          </p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={this.retry}>
            Reintentar
          </Button>
        </div>
      )
    }

    return this.props.children
  }
}
