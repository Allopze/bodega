"use client"

import * as React from "react"
import Link from "next/link"
import { ReleaseHoldDialog } from "./release-hold-dialog"
import { NO_OPERAR_BANNER_TITLE, NO_OPERAR_STILL_HELD_TEXT, type VitalFailure } from "@/lib/prevention/inspection-no-operar"
import { formatDateTime } from "@/lib/utils"

export interface EquipmentHoldInfo {
  id: string
  reason: string
  heldAt: string
  /** Inspección que lo originó, si nació de un hallazgo. */
  runId: string | null
  runCode: string | null
  openWorkOrders: { id: string; folio: string }[]
}

/**
 * «NO OPERAR ESTE EQUIPO»: banner rojo fijo, sin botón para descartarlo.
 *
 * Aparece en dos momentos. Mientras se captura, en cuanto un ítem vital queda en
 * «No cumple» (`vitalFailures`): avisa que al declarar ejecutada el equipo queda
 * detenido. Y mientras el equipo tiene un paro abierto (`hold`), en esta y en
 * cualquier inspección del mismo equipo: con quién lo detuvo, desde cuándo y el
 * botón para liberarlo con firma. Si la inspección que se está mirando sale
 * conforme pero el paro sigue abierto, lo dice: el paro sólo lo cierra una
 * liberación firmada, no una inspección conforme.
 */
export function NoOperarBanner({ runId, vehicleLabel, hold, vitalFailures, canRelease, canReview, signerName }: {
  runId: string
  vehicleLabel: string
  hold: EquipmentHoldInfo | null
  vitalFailures: VitalFailure[]
  canRelease: boolean
  canReview: boolean
  signerName: string
}) {
  if (!hold && vitalFailures.length === 0) return null
  const failing = vitalFailures.length > 0
  return (
    <section
      role="alert"
      aria-label={NO_OPERAR_BANNER_TITLE}
      className="sticky top-2 z-20 rounded-[var(--radius-lg)] border-2 border-[var(--color-danger)] bg-[var(--color-danger-tint)] p-4 text-[var(--color-danger-ink)] shadow-sm"
    >
      <p className="text-lg font-bold">{NO_OPERAR_BANNER_TITLE}</p>
      <div className="mt-1 space-y-1 text-sm">
        {failing && (
          <p>
            Falla vital: {vitalFailures.map((failure) => failure.label.replace(/\.$/, "")).join("; ")}.
            {hold ? "" : " Al declarar ejecutada la inspección, el equipo queda detenido y se avisa a la jefatura de la faena, a Mantención y a Prevención."}
          </p>
        )}
        {hold && (
          <>
            <p>
              {vehicleLabel} está detenido desde el {formatDateTime(hold.heldAt)}. {hold.reason}
              {hold.runId && hold.runId !== runId && hold.runCode && (
                <> Origen: <Link href={`/prevencion/inspecciones/${hold.runId}`} className="font-semibold underline">{hold.runCode}</Link>.</>
              )}
            </p>
            {!failing && <p className="font-semibold">{NO_OPERAR_STILL_HELD_TEXT}</p>}
          </>
        )}
      </div>
      {hold && canRelease && (
        <div className="mt-3">
          <ReleaseHoldDialog holdId={hold.id} vehicleLabel={vehicleLabel} openWorkOrders={hold.openWorkOrders} canReview={canReview} signerName={signerName} />
        </div>
      )}
    </section>
  )
}
