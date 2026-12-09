"use client"

import Link from "next/link"
import { ArrowLeft, Printer } from "@phosphor-icons/react"

/**
 * Barra de la hoja impresa: imprimir (el diálogo del navegador deja guardar
 * como PDF) y volver. La oculta `.print-toolbar` en `@media print`.
 */
export function PrintButton({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <div className="print-toolbar">
      <button type="button" className="print-action print-action-primary" onClick={() => window.print()}>
        <Printer size={15} aria-hidden="true" />
        Imprimir
      </button>
      <Link href={backHref} className="print-action print-action-secondary">
        <ArrowLeft size={15} aria-hidden="true" />
        {backLabel}
      </Link>
    </div>
  )
}
