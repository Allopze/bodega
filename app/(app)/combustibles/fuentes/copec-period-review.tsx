"use client"

/**
 * «Cerrar el mes con observaciones» y «Resolver una corrección» en Fuentes de
 * datos (C1 y C2 de la auditoría 2026-11-05).
 *
 * El primero es la salida que faltaba para un mes de Copec con filas inválidas:
 * las válidas ya se proyectaron, así que lo que queda es que una persona lea las
 * inválidas y cierre el mes con su motivo y su nombre (estado terminal
 * `closed_with_issues`, decisión E6). El segundo cierra la revisión de una
 * corrección del proveedor para que la próxima corrida del mes la aplique o la
 * descarte, en vez de volver a marcarla en cada barrido.
 *
 * Las filas se agrupan por causa y tarjeta/patente: las 92 abiertas de la base
 * de producción eran, en su mayoría, nueve cargas de la misma tarjeta sin
 * estanque, y decidirlas de a una obligaba a escribir nueve veces el mismo
 * motivo. La lista siempre dice cuántas filas hay en total.
 *
 * Una corrección del proveedor no se agrupa (M7, revisión 2026-12-08): cada una
 * cambia una carga distinta, así que va sola, con la carga registrada al lado de
 * la propuesta, y se aprueba sabiendo qué cifra reemplaza a cuál.
 */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowSquareOut, CheckCircle, Warning } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Pagination } from "@/components/ui/pagination"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { formatCLP, formatDateTime, formatQty } from "@/lib/utils"
import type { CopecCoverageStatusView, CopecSyncStateView } from "@/lib/combustibles/copec-sync"
import type { CopecPreviousEvidence } from "@/lib/combustibles/fuel-provider-ledger"
import { COPEC_CHANNEL_SHORT_LABELS } from "@/lib/combustibles/source-labels"
import { resolveCopecPeriodWithIssuesAction, resolveCopecRejectionAction } from "./copec-review-actions"

const CHANNEL_LABEL = COPEC_CHANNEL_SHORT_LABELS
const PRODUCT_LABEL: Record<"diesel" | "bluemax", string> = { diesel: "Diésel", bluemax: "BlueMax" }
/** Grupos por página: cada uno trae su decisión y su motivo. */
const GROUPS_PER_PAGE = 8
/** Dónde se corrige la causa más frecuente: la tarjeta de una vasija. */
const STORAGE_CATALOG_HREF = "/admin/flota-catalogos/estanques-combustible"

/** Por qué está abierta una fila, en palabras que no son el código interno. */
const REJECTION_REASON: Record<string, string> = {
  unmapped_tae_card: "sin estanque activo",
  unresolved_mapping: "la patente no tiene equipo asignado",
  source_row_invalid: "la fila del informe trae un dato inválido",
  possible_provider_correction: "el proveedor propone corregir la carga",
  tae_guide_correction_review: "la guía ya existía con otros datos",
  invalid_quantity: "la cantidad no es un número válido",
  negative_quantity: "la cantidad es negativa",
  invalid_amount: "el monto no es un número válido",
  negative_amount: "el monto es negativo",
  invalid_unit_price: "el precio unitario no es válido",
  negative_unit_price: "el precio unitario es negativo",
  invalid_date: "la fecha no es válida",
  date_out_of_range: "la fecha está fuera del período",
  unknown_product: "el producto no está en el catálogo",
  missing_plate: "la fila no trae patente",
  missing_identity: "la fila no trae identidad de origen",
  duplicate_identity: "la fila está repetida en el informe",
}

type Rejection = CopecSyncStateView["openRejections"][number]

/**
 * Un grupo de filas abiertas: misma causa, misma tarjeta o patente y misma
 * cuenta. Una corrección del proveedor es siempre un grupo de una fila.
 */
interface RejectionGroup {
  key: string
  ids: string[]
  code: string
  sourceAccount: string
  label: string | null
  quantity: number
  latest: string | null
  message: string
  isCorrection: boolean
  /** Sólo en una corrección: lo que propone el proveedor y lo que ya estaba registrado. */
  proposed: CopecPreviousEvidence | null
  previous: CopecPreviousEvidence[]
}

function groupRejections(rejections: readonly Rejection[]): RejectionGroup[] {
  const groups = new Map<string, RejectionGroup>()
  for (const item of rejections) {
    // M7: la clave de una corrección es la fila. Con la patente, dos
    // correcciones distintas del mismo equipo se aprobaban juntas sin verse.
    const key = item.isCorrection
      ? `correction:${item.id}`
      : `${item.code}:${item.sourceAccount}:${item.sourcePlate ?? item.sourceRowKey}`
    const current = groups.get(key)
    if (current) {
      current.ids.push(item.id)
      current.quantity += item.quantity ?? 0
      if (item.occurredAt && (!current.latest || item.occurredAt > current.latest)) current.latest = item.occurredAt
      continue
    }
    groups.set(key, {
      key,
      ids: [item.id],
      code: item.code,
      sourceAccount: item.sourceAccount,
      label: item.sourcePlate,
      quantity: item.quantity ?? 0,
      latest: item.occurredAt,
      message: item.message,
      isCorrection: item.isCorrection,
      proposed: item.isCorrection ? { quantity: item.quantity, amount: item.amount, occurredAt: item.occurredAt } : null,
      previous: item.isCorrection ? item.previous : [],
    })
  }
  return [...groups.values()]
}

/** «120 L · $150.000 · 05-10-2026 12:30»: lo que identifica una carga a simple vista. */
function evidenceText(evidence: CopecPreviousEvidence): string {
  const parts = [
    evidence.quantity !== null ? `${formatQty(evidence.quantity)} L` : null,
    evidence.amount !== null ? formatCLP(evidence.amount) : null,
    evidence.occurredAt ? formatDateTime(evidence.occurredAt) : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(" · ") : "sin cifras"
}

/** La diferencia de una corrección en una frase: qué carga registrada reemplaza la propuesta. */
function correctionChange(group: RejectionGroup): string {
  const proposed = group.proposed ? evidenceText(group.proposed) : "sin cifras"
  if (group.previous.length === 0) return `Propone ${proposed}; la carga registrada ya no está a la vista.`
  return `Reemplaza ${group.previous.map(evidenceText).join(" y ")} por ${proposed}.`
}

function monthLabel(monthKey: string): string {
  return new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${monthKey}T00:00:00.000Z`))
}

/** `tct:diesel` → «Tarjetas de equipo · Diésel»: la cuenta nunca se muestra cruda. */
function accountLabel(sourceAccount: string): string {
  const [channel, product] = sourceAccount.split(":")
  const channelLabel = channel === "tct" ? CHANNEL_LABEL.TCT : channel === "tae" ? CHANNEL_LABEL.TAE : null
  const productLabel = product === "diesel" || product === "bluemax" ? PRODUCT_LABEL[product] : null
  return channelLabel && productLabel ? `${channelLabel} · ${productLabel}` : "Copec"
}

/** Una fila de cobertura que se puede cerrar con observaciones. */
function closableRows(coverage: readonly CopecCoverageStatusView[]): CopecCoverageStatusView[] {
  return coverage.filter((row) => row.status !== "closed_with_issues" && (row.canCloseWithIssues || row.status === "incomplete" || row.status === "failed"))
}

export function CopecPeriodReview({ state, canAdministerTanks = false }: { state: CopecSyncStateView; canAdministerTanks?: boolean }) {
  const router = useRouter()
  const [closing, setClosing] = React.useState<CopecCoverageStatusView | null>(null)
  const [resolving, setResolving] = React.useState<RejectionGroup | null>(null)
  const [decision, setDecision] = React.useState<"resolved" | "dismissed">("resolved")
  const [page, setPage] = React.useState(1)
  const closeOp = useOperation()
  const resolveOp = useOperation()
  const rows = closableRows(state.coverage)
  const groups = groupRejections(state.openRejections)
  const firstIndex = (page - 1) * GROUPS_PER_PAGE
  const pageGroups = groups.slice(firstIndex, firstIndex + GROUPS_PER_PAGE)
  const pendingRows = state.openRejectionsTotal

  if (rows.length === 0 && groups.length === 0) return null

  return (
    <section aria-labelledby="copec-revision" className="mt-8">
      <div className="mb-3 max-w-3xl">
        <h2 id="copec-revision" className="text-h2 text-[var(--color-text)]">Revisión de Copec</h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Filas que esperan una decisión. Las válidas ya se importaron; cerrar el mes no las toca.
        </p>
      </div>

      {rows.length > 0 ? (
        <>
        <h3 className="mb-2 text-sm font-semibold text-[var(--color-text)]">Meses por cerrar: {monthLabel(state.coverageMonth)}</h3>
        <ul className="mb-4 space-y-2">
          {rows.map((row) => (
            <li key={`${row.channel}:${row.product}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] p-3">
              <div className="min-w-0">
                <p className="font-medium text-[var(--color-text)]">{CHANNEL_LABEL[row.channel]} · {PRODUCT_LABEL[row.product]}</p>
                <p className="text-sm text-[var(--color-text-muted)]">
                  {row.rowsReceived === 0
                    ? "Sin informe recibido para ese mes."
                    : `${formatQty(row.rowsAccepted)} aceptadas, ${formatQty(row.rowsRejected)} rechazadas y ${formatQty(row.rowsPending)} sin asignar de ${formatQty(row.rowsReceived)} filas.`}
                </p>
                {row.closeWithIssuesBlockedReason ? (
                  <p className="text-xs text-[var(--color-text-muted)]">{row.closeWithIssuesBlockedReason}</p>
                ) : null}
              </div>
              {row.canCloseWithIssues ? (
                <Button type="button" variant="secondary" size="sm" onClick={() => { closeOp.setMessage(""); setClosing(row) }}>
                  <Warning size={14} aria-hidden />Cerrar con observaciones
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        </>
      ) : null}

      {groups.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--color-text)]">Correcciones y filas rechazadas por revisar</h3>
            <p className="text-xs text-[var(--color-text-muted)]">
              {formatQty(pendingRows)} {pendingRows === 1 ? "fila por revisar" : "filas por revisar"}
              {groups.length !== pendingRows ? ` · agrupadas en ${formatQty(groups.length)} ${groups.length === 1 ? "grupo" : "grupos"}` : null}
              {state.openRejections.length < pendingRows ? ` · se listan las ${formatQty(state.openRejections.length)} más recientes` : null}
            </p>
          </div>
          <ul className="space-y-2">
            {pageGroups.map((group) => (
              <li key={group.key} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] p-3">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--color-text)]">
                    {accountLabel(group.sourceAccount)} · {group.label ?? "sin identidad"}
                  </p>
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {group.ids.length === 1 ? "1 carga" : `${formatQty(group.ids.length)} cargas`} · {REJECTION_REASON[group.code] ?? group.message}
                  </p>
                  {group.isCorrection ? (
                    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-xs text-[var(--color-text-muted)]">
                      <dt>Registrada</dt>
                      <dd className="tabular-nums">{group.previous.length > 0 ? group.previous.map(evidenceText).join(" / ") : "ya no está a la vista"}</dd>
                      <dt className="font-medium text-[var(--color-text)]">Propuesta</dt>
                      <dd className="font-medium tabular-nums text-[var(--color-text)]">{group.proposed ? evidenceText(group.proposed) : "sin cifras"}</dd>
                    </dl>
                  ) : group.quantity > 0 ? (
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {formatQty(group.quantity)} L · {group.latest ? formatDateTime(group.latest) : "sin fecha"}
                    </p>
                  ) : null}
                  {canAdministerTanks && group.code === "unmapped_tae_card" ? (
                    <Link
                      href={STORAGE_CATALOG_HREF}
                      className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--color-primary-ink)] underline-offset-2 hover:underline"
                    >
                      Asignar la tarjeta a un estanque<ArrowSquareOut size={12} aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  {/* Sólo una corrección del proveedor reemplaza evidencia; una fila inválida se marca como revisada. */}
                  {group.isCorrection ? (
                    <Button type="button" variant="secondary" size="sm" onClick={() => { resolveOp.setMessage(""); setDecision("resolved"); setResolving(group) }}>
                      <CheckCircle size={14} aria-hidden />Aprobar corrección
                    </Button>
                  ) : null}
                  <Button type="button" variant="ghost" size="sm" onClick={() => { resolveOp.setMessage(""); setDecision("dismissed"); setResolving(group) }}>
                    {group.isCorrection ? "Descartar" : "Marcar revisada"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} total={groups.length} perPage={GROUPS_PER_PAGE} onPage={setPage} />
        </div>
      ) : null}

      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(open) => { if (!open && !closeOp.pending) { setClosing(null); closeOp.setMessage("") } }}
        title="¿Cerrar el mes con observaciones?"
        description={closing
          ? `Se cerrará ${CHANNEL_LABEL[closing.channel]} · ${PRODUCT_LABEL[closing.product]} de ${monthLabel(state.coverageMonth)} como «cerrado con observaciones». Queda cerrado y la sincronización no volverá a pedir ese mes. Las ${formatQty(closing.rowsRejected)} filas rechazadas quedan registradas en la bitácora con tu motivo.`
          : ""}
        reasonLabel="Evidencia revisada"
        reasonPlaceholder="Ej.: el informe trae una fila con volumen negativo; el resto se importó y se verificó contra el portal de Copec."
        confirmLabel="Cerrar el mes"
        variant="warning"
        loading={closeOp.pending}
        error={closeOp.messageTone === "error" ? closeOp.message || undefined : undefined}
        onConfirm={(reason) => {
          if (!closing) return
          closeOp.run(
            () => resolveCopecPeriodWithIssuesAction({ month: state.coverageMonth, channel: closing.channel, product: closing.product, reason }),
            () => {
              toast.success("Mes cerrado con observaciones")
              setClosing(null)
              router.refresh()
            },
          )
        }}
      />

      <ConfirmDialog
        open={resolving !== null}
        onOpenChange={(open) => { if (!open && !resolveOp.pending) { setResolving(null); resolveOp.setMessage("") } }}
        title={decision === "resolved" ? "¿Aprobar la corrección del proveedor?" : resolving && !resolving.isCorrection ? "¿Marcar las filas como revisadas?" : "¿Descartar la observación?"}
        description={decision === "resolved"
          ? `${resolving ? `${correctionChange(resolving)} ` : ""}La próxima sincronización de ese mes reemplaza la carga anterior por la corregida: la original queda como reemplazada y deja de compararse.`
          : resolving && !resolving.isCorrection
            ? `${resolving.ids.length === 1 ? "La fila sigue" : `Las ${formatQty(resolving.ids.length)} filas siguen`} fuera de los consumos importados; queda registrado que alguien las revisó y por qué no se cargan.`
            : "La evidencia original se mantiene y esta observación se cierra sin cambiar ninguna carga."}
        reasonLabel="Motivo de la decisión"
        reasonPlaceholder={decision === "resolved" ? "Ej.: Copec corrigió la guía; el volumen nuevo coincide con el vale de despacho." : "Ej.: se revisó con el vale de despacho y la carga original es la correcta."}
        confirmLabel={decision === "resolved" ? "Aprobar corrección" : resolving && !resolving.isCorrection ? "Marcar revisadas" : "Descartar observación"}
        variant="warning"
        loading={resolveOp.pending}
        error={resolveOp.messageTone === "error" ? resolveOp.message || undefined : undefined}
        onConfirm={(reason) => {
          if (!resolving) return
          resolveOp.run(
            () => resolveCopecRejectionAction({ rejectionIds: resolving.ids, decision, reason }),
            () => {
              toast.success(decision === "resolved"
                ? "Corrección aprobada: se aplicará en la próxima sincronización"
                : resolving.isCorrection ? "Observación descartada" : "Filas marcadas como revisadas")
              setResolving(null)
              router.refresh()
            },
          )
        }}
      />
    </section>
  )
}
