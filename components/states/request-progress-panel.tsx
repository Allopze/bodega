import * as React from "react"
import { CheckCircle, Circle, Clock, Package } from "@phosphor-icons/react/dist/ssr"
import { cn, formatDate, formatDateTime } from "@/lib/utils"
import type { RequestProgress } from "@/lib/work-queue"
import type { WarehouseDeliveryAsk } from "@/lib/services/stock-delivery-request-notify"
import { formatStageNote } from "@/lib/work-queue-labels"

const STAGES = ["Solicitado", "Aprobación", "Compra", "Recepción", "Entrega"]

/** F110: lo que el historial dice del pedido de entrega a bodega, sin prometer un aviso que no llegó a nadie. */
const WAREHOUSE_ASK_TEXT: Record<WarehouseDeliveryAsk["status"], string> = {
  notified: "Se pidió a bodega que entregue lo que ya hay",
  no_stock: "Se pidió la entrega a bodega, pero el stock ya no cubría ninguna línea completa",
  no_recipients: "Se pidió la entrega a bodega, pero nadie de la faena pudo recibir el aviso: avísale por fuera a quien entrega",
  notice_failed: "Se pidió la entrega a bodega, pero no se pudo avisar: avísale por fuera a quien entrega",
}

function warehouseAskLine(ask: WarehouseDeliveryAsk) {
  return [WAREHOUSE_ASK_TEXT[ask.status], ask.byName, formatDateTime(ask.at)].filter(Boolean).join(" · ")
}

const RequestProgressPanelInner = React.memo(function RequestProgressPanelInner({
  progress,
  action,
  warehouseAsk,
}: {
  progress: RequestProgress
  /**
   * CTA del siguiente paso. `nextAction` nombraba el paso sin ofrecerlo ("El
   * módulo de órdenes de compra debe generar la orden de compra") y la página no
   * tenía por dónde continuar (auditoría UI/UX 2026-07-29, A-17).
   */
  action?: React.ReactNode
  /** F110: el pedido de entrega a bodega que quedó en el historial de la solicitud, si lo hay. */
  warehouseAsk?: WarehouseDeliveryAsk | null
}) {
  const currentIndex = Math.max(0, STAGES.indexOf(progress.currentStage))
  const completed = new Set(progress.completedStages)
  // ADQ-08: el chip decía "Recepción" con reloj aunque la etapa ya estuviera
  // completa (solicitud Cerrada, OC recibida): un reloj significa "en espera".
  // Si la etapa actual figura completada, el chip lo dice y lleva el tilde.
  const stageDone = completed.has(progress.currentStage)
  // F42: «¿hace cuánto?» y «¿para cuándo llega?», que antes sólo sabía compras.
  const stageNote = formatStageNote(progress.stageSince, progress.estimatedArrival)

  return (
    <section className="rounded-[var(--radius-2xl)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
      <div className="border-b border-[var(--color-border)] px-4 py-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-h2 text-[var(--color-text)]">Seguimiento del pedido</h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{progress.nextAction}</p>
            {stageNote && <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">{stageNote}</p>}
            {warehouseAsk && (
              <p className="mt-0.5 flex items-start gap-1 text-xs font-medium text-[var(--color-info-ink)]">
                <Package size={13} aria-hidden className="mt-px shrink-0" />
                <span>{warehouseAskLine(warehouseAsk)}</span>
              </p>
            )}
          </div>
          <div className="flex w-fit items-center gap-2">
            <span
              className={cn(
                "inline-flex w-fit items-center gap-1.5 rounded-[var(--radius)] border px-2.5 py-1 text-xs font-medium",
                stageDone
                  ? "border-[var(--color-success-line)] bg-[var(--color-success-tint)] text-[var(--color-success-ink)]"
                  : "border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-text-muted)]",
              )}
            >
              {stageDone ? <CheckCircle size={13} weight="fill" aria-hidden /> : <Clock size={13} aria-hidden />}
              {stageDone ? `${progress.currentStage} completada` : progress.currentStage}
            </span>
            {action}
          </div>
        </div>
      </div>

      <div className="space-y-5 px-4 py-5">
        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5" aria-label="Etapas del pedido">
          {STAGES.map((stage, index) => {
            const isDone = completed.has(stage)
            const isCurrent = index === currentIndex
            const Icon = isDone ? CheckCircle : Circle

            return (
              <li
                key={stage}
                className={cn(
                  "flex items-center gap-2 rounded-[var(--radius)] border px-3 py-2 text-xs",
                  isDone && "border-[var(--color-success-line)] bg-[var(--color-success-tint)] text-[var(--color-success)]",
                  isCurrent && !isDone && "border-[var(--color-primary-line)] bg-[var(--color-primary-tint)] text-[var(--color-primary)]",
                  !isDone && !isCurrent && "border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-text-subtle)]",
                )}
              >
                <Icon size={14} weight={isDone ? "fill" : "regular"} />
                <span className="font-medium">{stage}</span>
              </li>
            )
          })}
        </ol>

        <div className="divide-y divide-[var(--color-border)] rounded-[var(--radius)] border border-[var(--color-border)]">
          {progress.items.map((item) => (
            <div key={item.id} className="grid grid-cols-1 gap-2 px-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <p title={item.productName} className="truncate text-sm font-medium text-[var(--color-text)]">{item.productName}</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">
                  {item.quantityLabel} · {item.stageLabel}
                  {item.statusSince && ` · desde el ${formatDate(item.statusSince)}`}
                  {item.estimatedArrival && ` · llegada estimada ${formatDate(item.estimatedArrival)}`}
                </p>
                {item.attributes.length > 0 && (
                  <ul
                    aria-label="Atributos del producto"
                    className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--color-text-muted)]"
                  >
                    {item.attributes.map((attribute) => (
                      <li key={`${attribute.name}-${attribute.value}`}>
                        {attribute.name}: {attribute.value}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <span className="w-fit rounded-[var(--radius-sm)] bg-[var(--color-surface-2)] px-2 py-1 text-xs font-medium text-[var(--color-text-muted)]">
                {item.statusLabel}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
})

export const RequestProgressPanel = RequestProgressPanelInner
