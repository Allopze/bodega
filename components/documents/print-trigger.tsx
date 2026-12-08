"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowLeft, DownloadSimple, SpinnerGap } from "@phosphor-icons/react"

export interface PrintTriggerProps {
  /** Ruta del PDF a descargar. */
  pdfHref: string
  /** Nombre con el que se guarda el archivo. */
  suggestedFilename: string
  /** Destino del enlace de vuelta. Ignorado si viene `onBack`. */
  backHref?: string
  /** Rótulo del enlace de vuelta: cada documento nombra su destino. */
  backLabel?: string
  /**
   * Vuelta con lógica propia (historial, pestaña de origen). Se usa como botón en
   * vez de enlace y `backHref` deja de aplicarse.
   */
  onBack?: () => void
}

/**
 * Barra de acciones de una hoja de impresión: descargar el PDF y volver. No se
 * imprime (la oculta `.print-toolbar` en `@media print`).
 *
 * Existía copiada en cinco rutas de `app/(print)/` —OC, entrega, acta SST,
 * acta de TI y guía de despacho— con diferencias accidentales: sólo una
 * variante manejaba el error con `role="alert"`, las demás usaban `status`
 * (educado, y el lector lo anuncia cuando le toca en la cola). Un arreglo del
 * botón había que repetirlo cinco veces (UIUX-138). Las hojas lo usan
 * directo y fijan su rótulo con `backLabel`; sólo quedan dos envoltorios con
 * motivo: el acta de TI (su vuelta usa el historial, y una función no viaja
 * desde un componente de servidor) y el acta SST, que Prevención importa por
 * su ruta.
 */
export function PrintTrigger({
  pdfHref,
  suggestedFilename,
  backHref,
  backLabel = "Volver",
  onBack,
}: PrintTriggerProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDownload() {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(pdfHref)
      if (!response.ok) throw new Error(`Error ${response.status}`)
      const url = URL.createObjectURL(await response.blob())
      const download = document.createElement("a")
      download.href = url
      download.download = suggestedFilename
      document.body.appendChild(download)
      download.click()
      download.remove()
      URL.revokeObjectURL(url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo generar el PDF")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="print-toolbar">
      <button
        type="button"
        onClick={handleDownload}
        disabled={loading}
        className="print-action print-action-primary"
      >
        {loading ? (
          <>
            <SpinnerGap size={15} weight="bold" className="spin" aria-hidden />
            Generando…
          </>
        ) : (
          <>
            <DownloadSimple size={15} weight="bold" aria-hidden />
            Descargar PDF
          </>
        )}
      </button>

      {onBack ? (
        <button type="button" onClick={onBack} className="print-action print-action-secondary">
          <ArrowLeft size={15} weight="bold" aria-hidden />
          {backLabel}
        </button>
      ) : backHref ? (
        <Link href={backHref} className="print-action print-action-secondary">
          <ArrowLeft size={15} weight="bold" aria-hidden />
          {backLabel}
        </Link>
      ) : null}

      <span className="print-filename">Nombre del archivo: {suggestedFilename}</span>

      {error && (
        <span className="print-error" role="alert">
          No se pudo generar el PDF ({error}). Intenta nuevamente.
        </span>
      )}
    </div>
  )
}
