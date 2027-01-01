import Link from "next/link"
import { EmptyState } from "@/components/ui/empty-state"
import { MetaBadge } from "@/components/states/state-badge"
import type { WorkOrderDetail, WorkOrderEventDetail } from "@/lib/services/mantencion/work-orders/types"
import { formatDate, formatDateTime, formatQty } from "@/lib/utils"
import { RecordStatusBadges } from "../shared/record-badges"
import { SectionCard } from "../shared/section-card"
import { ACTION_TYPE_LABELS, SPECIALTY_LABELS, isActionType, type Specialty } from "@/lib/mantencion/action-type"
import { equipmentSystemsOf, equipmentSystemsText } from "@/lib/mantencion/equipment-systems"
import { RECORD_KIND_LABELS, actionTypeText, canKeepWorkingText, laborHoursText, otEventLabel, OT_STATE_META, specialtiesText } from "./ot-labels"
import { sortEventsNewestFirst } from "./ot-format"

const LINK = "text-sm font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"
/** El folio es la acción de su propio renglón: 44 px de alto en el teléfono (UIUX-236). */
const FOLIO_LINK = `${LINK} inline-flex min-h-11 items-center sm:min-h-0`

/** Qué cambió, en una línea, para los eventos que traen un `changeSet` que importa. */
function changeText(event: WorkOrderEventDetail): string | null {
  const set = event.changeSet
  if (!set) return null
  if (event.type === "estimate_changed") {
    const from = typeof set.from === "string" ? formatDate(set.from) : null
    const to = typeof set.to === "string" ? formatDate(set.to) : null
    if (from && to) return `${from} → ${to}`
    if (to) return `Nueva fecha: ${to}`
  }
  // UI-OT-30: el nombre del mecánico, no su id (`query.ts` lo agrega al leer el evento).
  if (event.type === "assigned" && typeof set.toName === "string") return `Mecánico: ${set.toName}`
  if (event.type === "unassigned" && typeof set.fromName === "string") return `Mecánico retirado: ${set.fromName}`
  return null
}

/**
 * UI-NP-15: una línea de nota de pedido dice qué repuesto y cuánto, con el código de la nota como enlace. Lee el
 * `changeSet` con respaldo: los eventos viejos no traen `itemDescription` ni `quantity`, y entonces sólo queda el código.
 */
function partsNoteLine(event: WorkOrderEventDetail, canOpenNotes: boolean): { text: string; href: string | null } | null {
  if (event.type !== "parts_note_resolved") return null
  const set = event.changeSet ?? {}
  const description = typeof set.itemDescription === "string" ? set.itemDescription : null
  const quantity = typeof set.quantity === "number" && Number.isFinite(set.quantity) ? formatQty(set.quantity) : null
  const code = typeof set.noteCode === "string" ? set.noteCode : typeof set.code === "string" ? set.code : null
  const noteId = typeof set.noteId === "string" ? set.noteId : null
  const what = description ? (quantity ? `${quantity} × ${description}` : description) : null
  const text = [what, code].filter(Boolean).join(" · ")
  return text ? { text, href: canOpenNotes && noteId ? `/mantencion/notas-pedido/${noteId}` : null } : null
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {})

/**
 * Qué cambió en una corrección de clasificación o en «Editar orden», una línea por campo («Tipo de
 * acción: Correctiva → Preventiva»). En la corrección el `changeSet` trae sólo los campos que cambiaron,
 * con la faena también por nombre; en la edición viene la solicitud completa y se dice sólo lo que
 * cambió. Las partes y la detención se dicen en palabras, como en la ficha.
 */
export function classificationChanges(event: WorkOrderEventDetail): string[] {
  const set = event.changeSet
  if (event.type !== "edited" || !set) return []
  const clasificacion = set.scope === "clasificacion"
  const before = record(set.before)
  const after = record(set.after)
  const lines: string[] = []
  if (clasificacion && "actionType" in after) {
    const text = (value: unknown) => (isActionType(value) ? ACTION_TYPE_LABELS[value] : actionTypeText("sin_clasificar"))
    lines.push(`Tipo de acción: ${text(before.actionType)} → ${text(after.actionType)}`)
  }
  if (clasificacion && "specialties" in after) {
    const text = (value: unknown) => specialtiesText(Array.isArray(value) ? (value.filter((item): item is Specialty => typeof item === "string" && item in SPECIALTY_LABELS)) : [])
    lines.push(`Especialidades: ${text(before.specialties)} → ${text(after.specialties)}`)
  }
  if (clasificacion && "executionWorksiteId" in after) {
    const text = (name: unknown, id: unknown) => (typeof name === "string" ? name : typeof id === "string" ? id : "La del equipo")
    lines.push(`Faena de ejecución: ${text(before.executionWorksiteName, before.executionWorksiteId)} → ${text(after.executionWorksiteName, after.executionWorksiteId)}`)
  }
  if (clasificacion && "laborHours" in after) {
    const hours = (value: unknown) => laborHoursText(typeof value === "number" ? value : null)
    lines.push(`Horas hombre: ${hours(before.laborHours)} → ${hours(after.laborHours)}`)
  }
  const systems = (value: unknown) => equipmentSystemsText(equipmentSystemsOf(
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [],
  )) || "—"
  // En «Editar orden» el `after` trae la solicitud entera: se compara con el `before` para no repetir lo que no cambió.
  const changed = (key: "affectedSystems" | "canKeepWorking") => {
    if (!(key in after)) return false
    if (clasificacion) return true
    const normalize = key === "affectedSystems"
      ? (value: unknown) => systems(value)
      : (value: unknown) => (typeof value === "boolean" ? String(value) : "null")
    return normalize(before[key]) !== normalize(after[key])
  }
  if (changed("affectedSystems")) {
    lines.push(`Parte que falla: ${systems(before.affectedSystems)} → ${systems(after.affectedSystems)}`)
  }
  if (changed("canKeepWorking")) {
    const text = (value: unknown) => (typeof value === "boolean" ? canKeepWorkingText(value) : "—")
    lines.push(`¿Puede seguir trabajando?: ${text(before.canKeepWorking)} → ${text(after.canKeepWorking)}`)
  }
  return lines
}

/**
 * «Movimientos» de la OT, con TODOS sus eventos (asignaciones, cambios de fecha,
 * rechazos…), no sólo las transiciones de estado: por eso no usa
 * `EntityTimeline`, que sólo dibuja `from → to` de un estado. El motivo de un
 * rechazo o de una anulación se ve siempre.
 */
export function OtTimeline({ events, canOpenNotes = false }: { events: WorkOrderEventDetail[]; canOpenNotes?: boolean }) {
  const sorted = sortEventsNewestFirst(events)
  return (
    <SectionCard title="Movimientos">
      {sorted.length === 0 ? (
        <EmptyState compact align="start" className="px-0 py-1" title="Sin movimientos todavía." />
      ) : (
        <ol aria-label="Movimientos de la orden de trabajo" className="relative ml-3 space-y-5 border-l border-[var(--color-border)] pl-6">
          {sorted.map((event) => {
            const change = changeText(event)
            const classification = classificationChanges(event)
            const partsNote = partsNoteLine(event, canOpenNotes)
            return (
              <li key={event.id} className="relative">
                <span aria-hidden className="absolute -left-[31px] top-1.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-[var(--color-border)] bg-[var(--color-surface)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-text-subtle)]" />
                </span>
                {/* UI-OT-19: la hora y el nombre van como texto; los íconos sólo repetían lo que ya se lee. */}
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--color-text-muted)]">
                  <time className="font-mono tabular-nums" dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time>
                  <span aria-hidden>·</span>
                  <span>{event.actorName}</span>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
                  {otEventLabel(event)}
                  {event.toStatus && event.fromStatus !== event.toStatus && (
                    <MetaBadge meta={OT_STATE_META[event.toStatus]} />
                  )}
                </p>
                {change && <p className="mt-0.5 font-mono text-xs tabular-nums text-[var(--color-text-muted)]">{change}</p>}
                {partsNote && (
                  <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                    {partsNote.href ? <Link href={partsNote.href} className={LINK}>{partsNote.text}</Link> : partsNote.text}
                  </p>
                )}
                {classification.length > 0 && (
                  <ul aria-label="Qué cambió" className="mt-0.5 space-y-0.5 text-xs text-[var(--color-text-muted)]">
                    {classification.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                )}
                {event.reason && (
                  <blockquote className="mt-1.5 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-2 text-xs text-[var(--color-text-muted)]">
                    <span className="sr-only">Motivo: </span>&ldquo;{event.reason}&rdquo;
                  </blockquote>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </SectionCard>
  )
}

/** Registros firmados enlazados (la correctiva o preventiva que el mecánico firmó contra esta OT) y el hallazgo de origen. */
export function OtLinks({ detail }: { detail: WorkOrderDetail }) {
  const records = detail.linkedRecords
  // SIM-OT-2: sin registros ni hallazgo no hay nada que decir; la tarjeta no se dibuja.
  if (records.length === 0 && !detail.inspectionFinding) return null
  return (
    <SectionCard title="Registros y origen">
      <div className="flex flex-col gap-4">
        {records.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-sm font-semibold text-[var(--color-text)]">Registros firmados</h3>
            <ul className="divide-y divide-[var(--color-border)]">
              {records.map((record) => {
                const label = record.folio ?? "Sin folio"
                return (
                  <li key={record.id} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="min-w-0 text-sm">
                      {record.canOpen
                        ? <Link href={`/mantencion/registros/${record.id}`} className={`${FOLIO_LINK} font-mono`}>{label}</Link>
                        : <span className="font-mono font-semibold">{label}</span>}
                      <span className="block text-xs text-[var(--color-text-muted)]">
                        {RECORD_KIND_LABELS[record.kind]} · {formatDate(record.workDate)}
                        {record.status === "anulado" && <span className="ml-1.5"><RecordStatusBadges status="anulado" review="pendiente" /></span>}
                        {!record.canOpen && " · sin acceso para abrirlo"}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {detail.inspectionFinding && (
          <div>
            <h3 className="mb-1.5 text-sm font-semibold text-[var(--color-text)]">Hallazgo de inspección</h3>
            <p className="text-sm">
              <Link href={`/prevencion/inspecciones/${detail.inspectionFinding.runId}`} className={LINK}>Ver la inspección de origen</Link>
            </p>
            {detail.inspectionFinding.capaActionId && (
              <p className="mt-1 text-sm">
                <Link href={`/prevencion/capa/${detail.inspectionFinding.capaActionId}`} className={LINK}>Ver la acción correctiva (CAPA)</Link>
              </p>
            )}
            {/* El aviso de que la conformidad acredita la CAPA vive en el diálogo de conformidad (UI-OT-4), no aquí. */}
          </div>
        )}
      </div>
    </SectionCard>
  )
}

export function OtAside({ detail, canOpenNotes = false }: { detail: WorkOrderDetail; canOpenNotes?: boolean }) {
  return (
    <aside aria-label="Movimientos y registros enlazados" className="flex min-w-0 flex-col gap-4">
      <OtTimeline events={detail.events} canOpenNotes={canOpenNotes} />
      <OtLinks detail={detail} />
    </aside>
  )
}
