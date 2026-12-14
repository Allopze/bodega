import Link from "next/link"
import { Warning } from "@phosphor-icons/react/dist/ssr"
import { Callout } from "@/components/ui/callout"
import type { SyncRejectionRow } from "@/lib/mantencion/sync-rejections"
import { formatDateTime } from "@/lib/utils"
import { SectionCard } from "../shared/section-card"
import { SyncRejectionReviewButton } from "./sync-rejection-review-button"

/**
 * Envíos del teléfono que la plataforma no aceptó (MEC-REJ-1, F8). La app del mecánico los deja «Rechazado» en el teléfono y ahí
 * se quedaban: la jefatura veía la OT «En taller» sin saber por qué no avanzaba. Aquí están, con quién, qué equipo, el motivo y
 * cuándo, y se marcan «Revisado» cuando ya se habló con el mecánico o se resolvió desde el PC.
 *
 * Dos usos, con las mismas filas: la ficha de la OT (`OtSyncRejectionsSection`, todos los de esa orden) y la lista de órdenes
 * (`SyncRejectionsCallout`, los pendientes de todas las órdenes y de los envíos que no tenían OT). Componentes de servidor; sólo el
 * botón de revisar es de cliente.
 */

const WHEN = "whitespace-nowrap font-mono text-xs tabular-nums text-[var(--color-text-muted)]"

/** «Javier Roa · 14-12-2026 10:32 · 2 veces». */
function RowMeta({ row }: { row: SyncRejectionRow }) {
  return (
    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
      {row.userName}
      {" · "}
      <span className={WHEN}>{formatDateTime(row.lastRejectedAt)}</span>
      {row.attempts > 1 && ` · llegó ${row.attempts} veces`}
    </p>
  )
}

/** El envío rechazado, en una fila: qué era, el motivo del servidor y, si ya se revisó, por quién. */
function RejectionRow({ row, showTarget, canReview }: { row: SyncRejectionRow; showTarget: boolean; canReview: boolean }) {
  const target = [row.equipment, row.workOrderFolio].filter(Boolean).join(" · ")
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-t border-[var(--color-border)] py-2.5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-[var(--color-text)]">
          {showTarget && target && (
            row.workOrderId
              ? <Link href={`/mantencion/ot/${row.workOrderId}`} className="text-[var(--color-primary-ink)] underline-offset-2 hover:underline">{target}</Link>
              : <span>{target}</span>
          )}
          {showTarget && target && <span className="text-[var(--color-text-muted)]"> · </span>}
          {row.title}
        </p>
        <p className="mt-0.5 break-words text-sm text-[var(--color-text)] [overflow-wrap:anywhere]">«{row.message}»</p>
        <RowMeta row={row} />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {row.reviewed
          ? <span className="text-xs font-medium text-[var(--color-success-ink)]">Revisado{row.reviewedByName ? ` por ${row.reviewedByName}` : ""}</span>
          : canReview && <SyncRejectionReviewButton id={row.id} />}
      </div>
    </li>
  )
}

/**
 * En la ficha de la OT: todo lo que el teléfono intentó mandar para esta orden y la plataforma no aceptó. Sin filas no se dibuja:
 * una orden sin rechazos no necesita una tarjeta que lo diga.
 */
export function OtSyncRejectionsSection({ rows, canReview }: { rows: readonly SyncRejectionRow[]; canReview: boolean }) {
  if (rows.length === 0) return null
  const open = rows.filter((row) => !row.reviewed).length
  return (
    <SectionCard
      title={open > 0 ? "El teléfono no pudo enviar esto" : "Envíos del teléfono que no se aceptaron"}
      description="La app guarda lo que la plataforma no acepta y lo deja «Rechazado» en el teléfono del mecánico. Aquí está el motivo, por si la orden no avanza por eso."
    >
      <ul>
        {rows.map((row) => <RejectionRow key={row.id} row={row} showTarget={false} canReview={canReview} />)}
      </ul>
    </SectionCard>
  )
}

/** Cuántas filas se muestran en la lista de órdenes; el resto se cuenta. */
const CALLOUT_ROWS = 5

/**
 * En la lista de órdenes, sobre las pestañas: los envíos del teléfono pendientes de revisar, de todas las órdenes y también los
 * que no traían OT (un registro preventivo, el estado del taller). Sin pendientes no se dibuja.
 */
export function SyncRejectionsCallout({ rows, openCount, canReview }: { rows: readonly SyncRejectionRow[]; openCount: number; canReview: boolean }) {
  if (openCount === 0 || rows.length === 0) return null
  const shown = rows.slice(0, CALLOUT_ROWS)
  const rest = openCount - shown.length
  return (
    <Callout
      tone="warning"
      className="mb-3"
      icon={<Warning size={16} weight="fill" />}
      title={openCount === 1 ? "1 envío del teléfono no se aceptó" : `${openCount} envíos del teléfono no se aceptaron`}
    >
      <p className="mb-2 text-sm">La app del mecánico los dejó «Rechazado». Habla con quien lo envió o hazlo desde el PC, y márcalo revisado.</p>
      <ul>
        {shown.map((row) => <RejectionRow key={row.id} row={row} showTarget canReview={canReview} />)}
      </ul>
      {rest > 0 && <p className="mt-2 text-xs">Y {rest} más. Marca revisados los de arriba para verlos.</p>}
    </Callout>
  )
}
