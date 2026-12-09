"use client"

/**
 * Entrega de la versión vigente del RIOHS a la dotación, faena por faena (PDTP
 * N°18; art. 56 DS 44: gratis y con constancia). La entrega se cierra sola
 * cuando cada trabajador activo acusó recibo o tiene su constancia de entrega
 * (GOB-03): a quien no tiene cuenta se le registra la entrega con su firma o con
 * el archivo de la constancia, persona por persona, en la pestaña Distribución.
 * Una exención sin constancia (las anteriores) no prueba la entrega.
 */
import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import { assignSstDocumentToWorkforceAction } from "../actions"
import { Card } from "@/components/ui/card"

export type RiohsRolloutRow = {
  worksiteId: string
  worksiteName: string
  active: number
  acknowledged: number
  /** Exentos con medio y archivo de constancia. */
  exemptWithConstancy: number
  /** Exentos antiguos, sin constancia: no prueban la entrega. */
  exemptWithoutConstancy: number
  /** Dotación cerrada, pero alguna exención no tiene constancia. */
  notEvidenced: boolean
  pending: number
  unassigned: number
  complete: boolean
  /** Asignaciones pendientes de la faena. */
  pendingTargetIds: string[]
  obligation: { status: string; dueAt: string | null; overdue: boolean } | null
}

const OBLIGATION_LABEL: Record<string, { label: string; variant: "success" | "info" | "warning" | "danger" | "neutral" }> = {
  pending: { label: "Entrega abierta", variant: "info" },
  overdue: { label: "Entrega vencida", variant: "danger" },
  reported: { label: "Reportada, por aprobar", variant: "info" },
  completed: { label: "Entrega cerrada", variant: "success" },
  cancelled: { label: "Cancelada", variant: "neutral" },
}

export function RiohsRolloutCard({
  documentId,
  versionId,
  versionNumber,
  rows,
  canDistribute,
}: {
  documentId: string
  versionId: string
  versionNumber: number
  rows: RiohsRolloutRow[]
  canDistribute: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()

  function assign(row: RiohsRolloutRow) {
    startTransition(async () => {
      const result = await assignSstDocumentToWorkforceAction({
        documentId,
        versionId,
        worksiteId: row.worksiteId,
        assignmentReason: `Nueva versión del Reglamento Interno (v${versionNumber}): entrega a toda la dotación (PDTP N°18).`,
        dueAt: row.obligation?.dueAt ?? null,
      })
      if (result.ok) toast.success(result.message ?? "Dotación asignada.")
      else toast.error(result.message ?? "No se pudo asignar la dotación.")
      router.refresh()
    })
  }

  return (
    <Card variant="floating" as="section"
      aria-labelledby="riohs-rollout-title"
      className="mb-4 p-4 sm:p-5"
    >
      <h2 id="riohs-rollout-title" className="text-h3 text-[var(--color-text)]">Entrega de la versión v{versionNumber} a la dotación</h2>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        Programa preventivo N°18: la entrega de cada faena se cierra cuando toda su dotación activa acusó recibo o tiene su constancia de entrega (firma de quien recibe, o medio y archivo).
        Este plazo es el de entrega a la dotación (art. 56 DS 44), distinto de la remisión para observaciones del art. 57.
        A quien no tiene cuenta se le registra la entrega en la pestaña Distribución.
      </p>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">
          No hay faenas del programa preventivo activo en tu alcance. La entrega se abre cuando el programa está activo.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">Avance de la entrega por faena</caption>
            <thead>
              <tr className="text-left text-xs text-[var(--color-text-muted)]">
                <th scope="col" className="py-2 pr-3 font-medium">Faena</th>
                <th scope="col" className="py-2 pr-3 font-medium">Dotación</th>
                <th scope="col" className="py-2 pr-3 font-medium">Acusados</th>
                <th scope="col" className="py-2 pr-3 font-medium">Exentos con constancia</th>
                <th scope="col" className="py-2 pr-3 font-medium">Exentos sin constancia</th>
                <th scope="col" className="py-2 pr-3 font-medium">Pendientes</th>
                <th scope="col" className="py-2 pr-3 font-medium">Estado</th>
                <th scope="col" className="py-2 font-medium"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {rows.map((row) => {
                const obligation = row.notEvidenced
                  ? { label: "No evidenciado", variant: "warning" as const }
                  : row.obligation
                    ? (row.obligation.overdue ? OBLIGATION_LABEL.overdue : OBLIGATION_LABEL[row.obligation.status]) ?? { label: row.obligation.status, variant: "neutral" as const }
                    : { label: row.complete ? "Dotación completa" : "Sin entrega abierta", variant: row.complete ? "success" as const : "neutral" as const }
                const outstanding = row.pending + row.unassigned
                return (
                  <tr key={row.worksiteId}>
                    <th scope="row" className="py-2 pr-3 text-left font-medium text-[var(--color-text)]">{row.worksiteName}</th>
                    <td className="py-2 pr-3 tabular-nums">{row.active}</td>
                    <td className="py-2 pr-3 tabular-nums">{row.acknowledged}</td>
                    <td className="py-2 pr-3 tabular-nums">{row.exemptWithConstancy}</td>
                    <td className="py-2 pr-3 tabular-nums">{row.exemptWithoutConstancy}</td>
                    <td className="py-2 pr-3 tabular-nums">
                      {outstanding}
                      {row.unassigned > 0 ? <span className="ml-1 text-xs text-[var(--color-text-muted)]">({row.unassigned} sin asignar)</span> : null}
                    </td>
                    <td className="py-2 pr-3">
                      <MetaBadge meta={obligation} size="sm" />
                      {row.obligation?.dueAt ? (
                        <span className="ml-2 text-xs text-[var(--color-text-muted)]">plazo {formatDate(row.obligation.dueAt)}</span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right">
                      {canDistribute && row.unassigned > 0 && (
                        <div className="flex justify-end gap-2">
                          <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" disabled={pending} onClick={() => assign(row)}>
                            Asignar pendientes
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

    </Card>
  )
}
