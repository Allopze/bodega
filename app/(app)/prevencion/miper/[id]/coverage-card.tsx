"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { CaretDown, CheckCircle } from "@phosphor-icons/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { REVIEW_TRIGGER_LABEL, daysUntil, type CoverageAction, type CoverageItem, type CoverageRowResult, type MiperClocks, type MiperCoverage } from "@/lib/prevention/miper/coverage"
import { hrefToTab } from "@/lib/prevention/miper/workspace-url"
import { countOf, formatDate, todayInChile } from "@/lib/utils"
import type { NewTaskPrefill } from "./new-task-dialog"
import { WorkspaceLink } from "./workspace-nav"

const FALTAN = (count: number) => (count === 1 ? "Falta 1" : `Faltan ${count}`)

/**
 * «Cobertura de la MIPER» (RIE-01 y RIE-02), en Inicio bajo «Datos completos por actividad».
 *
 * «Datos completos» dice que cada fila trae sus campos; esta tarjeta dice si la
 * MIPER alcanza a la faena: sus puestos, los factores del art. 7 DS 44, las
 * actividades de Chome (referencia [BP]) y los accidentes del período. No es una
 * quinta cifra de la franja (A1): es una tarjeta con cuatro filas, cada una con
 * «Faltan N» y su detalle desplegable.
 *
 * Con `editable` falso (MIPER en revisión, reemplazada o de sólo lectura) no
 * ofrece crear tareas: los faltantes se resuelven en la próxima versión.
 */
export function CoverageCard({ coverage, editable, incidentDetailHidden = false, onCreateTask }: {
  coverage: MiperCoverage
  editable: boolean
  /** La persona no puede abrir incidentes: se muestra la cifra y no el detalle. */
  incidentDetailHidden?: boolean
  onCreateTask?: (prefill: NewTaskPrefill) => void
}) {
  return (
    <Card as="section" aria-labelledby="miper-cobertura" className="p-4">
      <h2 id="miper-cobertura" className="text-sm font-semibold">Cobertura de la MIPER</h2>
      {coverage.allCovered ? (
        <p className="mt-3 flex items-center gap-2 text-sm">
          <CheckCircle size={16} weight="fill" className="shrink-0 text-[var(--color-success-ink)]" aria-hidden />
          La MIPER cubre los puestos de la nómina, los factores del art. 7 y las actividades de Chome de referencia.
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            El art. 7 del DS 44 pide considerar todos los puestos y todos los factores de riesgo de la faena.
            {!editable && " Esta MIPER está en solo lectura: lo que falta se resuelve en la próxima versión."}
          </p>
          <ul className="mt-3 divide-y divide-[var(--color-border)]">
            {coverage.rows.map((row) => (
              <li key={row.key}><CoverageRow row={row} editable={editable} incidentDetailHidden={incidentDetailHidden} onCreateTask={onCreateTask} /></li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

function actionLabel(row: CoverageRowResult): string {
  return row.key === "incidents" ? "Abrir el incidente" : "Crear la tarea"
}

function CoverageRow({ row, editable, incidentDetailHidden, onCreateTask }: {
  row: CoverageRowResult; editable: boolean; incidentDetailHidden: boolean; onCreateTask?: (prefill: NewTaskPrefill) => void
}) {
  if (row.missing === 0) {
    return (
      <div className="flex items-center justify-between gap-3 py-2 text-sm">
        <span>{row.label}</span>
        <span className="inline-flex items-center gap-1 text-xs text-[var(--color-text-muted)]">
          <CheckCircle size={16} weight="fill" className="text-[var(--color-success-ink)]" aria-hidden />Sin faltantes
        </span>
      </div>
    )
  }
  return (
    <details className="group py-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm sm:min-h-0">
        <span className="font-medium">{row.label}</span>
        <span className="flex items-center gap-2">
          <Badge variant="signal">{FALTAN(row.missing)}</Badge>
          <CaretDown size={14} aria-hidden className="transition-transform group-open:rotate-180" />
        </span>
      </summary>
      {row.items.length === 0
        ? <p className="mt-2 text-xs text-[var(--color-text-muted)]">{incidentDetailHidden && row.key === "incidents" ? "Tu perfil no incluye el detalle de los incidentes. Pide a Prevención que lo revise." : "Sin detalle."}</p>
        : (
          <ul className="mt-2 space-y-2">
            {row.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <span className="min-w-0 text-sm">
                  <span className="block break-words font-medium">{item.label}</span>
                  {item.detail && <span className="block text-xs text-[var(--color-text-muted)]">{item.detail}</span>}
                </span>
                <ItemAction item={item} label={actionLabel(row)} editable={editable} onCreateTask={onCreateTask} />
              </li>
            ))}
          </ul>
        )}
    </details>
  )
}

function ItemAction({ item, label, editable, onCreateTask }: { item: CoverageItem; label: string; editable: boolean; onCreateTask?: (prefill: NewTaskPrefill) => void }) {
  const action: CoverageAction = item.action
  if (action.kind === "incident") {
    return <Button asChild size="sm" variant="secondary" className="min-h-11 sm:min-h-0"><Link href={`/prevencion/incidentes/${action.incidentId}`} aria-label={`${label} ${item.label}`}>{label}</Link></Button>
  }
  if (action.kind === "new-task" && editable && onCreateTask) {
    return <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0" aria-label={`${label}: ${item.label}`}
      onClick={() => onCreateTask({ templateCode: action.templateCode, position: action.position })}>{label}</Button>
  }
  return null
}

/**
 * Revisiones abiertas (RIE-09): los disparadores de revisión de la MIPER —accidente,
 * cambio de proceso, riesgo grave, revisión anual— con «Iniciar nueva versión».
 * La nueva versión no tiene un botón propio en el sistema: se corrige la matriz y se
 * envía a revisión, y al aprobarse Legal y RRHH se sella la versión siguiente. Por eso
 * la acción lleva a «Riesgos», donde se edita; sólo para quien puede editar.
 */
export function ReviewTriggersCard({ triggers, editable }: { triggers: MiperClocks["triggers"]; editable: boolean }) {
  const pathname = usePathname()
  const params = useSearchParams()
  if (triggers.length === 0) return null
  const today = todayInChile()
  return (
    <Card as="section" aria-labelledby="miper-revisiones" className="p-4">
      <h2 id="miper-revisiones" className="text-sm font-semibold">Revisiones abiertas</h2>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">El art. 7 del DS 44 exige revisar la MIPER al menos una vez al año y cuando hay un accidente, una enfermedad profesional o un riesgo grave e inminente.</p>
      <ul className="mt-3 space-y-3">
        {triggers.map((trigger) => {
          const days = daysUntil(trigger.dueAt, today)
          return (
            <li key={trigger.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <span className="min-w-0 text-sm">
                <span className="block font-medium">{REVIEW_TRIGGER_LABEL[trigger.type] ?? "Revisión pendiente"}</span>
                <span className="block break-words text-xs text-[var(--color-text-muted)]">{trigger.description}</span>
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                  Plazo {formatDate(trigger.dueAt)}
                  {days < 0 ? <Badge variant="danger">{`Vencida hace ${countOf(-days, "día")}`}</Badge> : <span>{days === 0 ? "vence hoy" : `quedan ${countOf(days, "día")}`}</span>}
                </span>
              </span>
              {editable && (
                <Button asChild size="sm" variant="secondary" className="min-h-11 sm:min-h-0">
                  <WorkspaceLink href={hrefToTab(pathname, params, "matriz")} aria-label={`Iniciar nueva versión: ${REVIEW_TRIGGER_LABEL[trigger.type] ?? "revisión pendiente"}`}>Iniciar nueva versión</WorkspaceLink>
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
