"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DataTable } from "@/components/ui/data-table"
import { RECEPCION_PAGE_SIZE } from "@/lib/constants"
import { hasServerListFilters, ServerListFilters, type ServerListFilterOption } from "@/components/ui/server-list-filters"
import { StageTabs, type StageTab } from "@/components/ui/stage-tabs"
import { OnboardingHint } from "@/components/ui/onboarding-hint"
import { TableRow, TableCell } from "@/components/ui/table"
import { OC_STATE_META, StateBadge } from "@/components/states/state-badge"
import { StageProgressCompact } from "@/components/states/stage-progress-compact"
import type { RequestProgress } from "@/lib/work-queue"
import { StateLegend } from "@/components/states/state-legend"
import { Button } from "@/components/ui/button"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatDate } from "@/lib/utils"
import { canRegisterReceiptForOrder, quietOrderStatusesForTab, receiptGuideActionLabel } from "./recepcion-table.helpers"

type OrderRow = {
  id:          string
  code:        string
  worksiteId:  string
  supplierId:  string
  status:      string
  deliveryMode: string
  sentAt:      string | null
  createdAt:   string
}

export type ReceiptGuideRow = {
  id: string
  code: string
  status: string
  totalQuantity: number
  receivedQuantity: number
}

interface RecepcionTableProps {
  orders:           OrderRow[]
  wsMap:            Record<string, string>
  supMap:           Record<string, string>
  /** Etapa y «qué falta» por OC, calculados en el servidor para toda la página. */
  progressMap:      Record<string, RequestProgress | null>
  guideMap:         Record<string, ReceiptGuideRow[]>
  canOffice:        boolean
  canFaena:         boolean
  officeName:       string
  worksiteOptions?: ServerListFilterOption[]
  supplierOptions?: ServerListFilterOption[]
  stageTabs?:       StageTab[]
}

// A-20: "Enviada" era a la vez un valor de la columna Estado y el nombre de una
// columna de fecha, en la misma fila. Los nombres dicen ahora qué contienen.
// ADQ-09: la columna «Pend. de faena» (un recuento y tres pastillas de guía) se
// reemplazó por «Etapa»: el paso en que está la OC y qué falta, en una frase
// impersonal. Las pastillas repetían lo que ya dice esa frase (A5).
const COLUMNS = [
  { key: "code",         label: "OC",             sortable: true,  width: "w-32" },
  // Se ordena por el nombre resuelto, no por el id: la fila lleva el UUID y el
  // nombre se resuelve al pintar, así que ordenar por `worksiteId` daba un orden
  // sin relación con lo que se ve en pantalla.
  { key: "worksiteName", label: "Faena",          sortable: true,  width: "w-44" },
  { key: "supplierName", label: "Proveedor",      sortable: true,  width: "w-36" },
  { key: "status",       label: "Estado",         sortable: true,  width: "w-40" },
  { key: "stage",        label: "Etapa",          sortable: false },
  { key: "sentAt",       label: "Fecha de envío", sortable: true,  width: "w-32" },
  // A-35: "Recibir" estaba pegado al badge de estado y se leía como parte de él.
  // Las acciones van al final de la fila, que es donde se las busca.
  { key: "actions",      label: "",               sortable: false, width: "w-48" },
]
const EMPTY_FILTER_OPTIONS: ServerListFilterOption[] = []
const EMPTY_STAGE_TABS: StageTab[] = []

/**
 * Estado de la OC. La pestaña activa ya fija el estado esperado (A5): repetirlo
 * en una pastilla naranja en cada fila hacía que ninguna destacara. Ese estado
 * se escribe como texto apagado, y la pastilla de color queda para las filas
 * que se desvían («Recibido en oficina», «Llegó parcial»).
 */
function OrderStatus({ status, quiet }: { status: string; quiet: boolean }) {
  if (!quiet) return <StateBadge state={status} entity="oc" size="sm" />
  const label = OC_STATE_META[status as keyof typeof OC_STATE_META]?.label ?? status
  return <span data-quiet-status className="text-xs text-[var(--color-text-muted)]">{label}</span>
}

export function RecepcionTable({ orders, wsMap, supMap, progressMap, guideMap, canOffice, canFaena, officeName, worksiteOptions = EMPTY_FILTER_OPTIONS, supplierOptions = EMPTY_FILTER_OPTIONS, stageTabs = EMPTY_STAGE_TABS }: RecepcionTableProps) {
  const router = useRouter()

  const { searchParams, clearFilters } = useUrlFilters()
  const hasActiveFilters = hasServerListFilters(searchParams)
  const quietStatuses = quietOrderStatusesForTab(searchParams.get("estado"))

  // Nombres resueltos en la fila para que el orden de esas columnas coincida con
  // lo que se lee (ver COLUMNS).
  const rows = React.useMemo(
    () => orders.map((o) => ({
      ...o,
      worksiteName: wsMap[o.worksiteId] ?? o.worksiteId,
      supplierName: supMap[o.supplierId] ?? o.supplierId,
    })),
    [orders, wsMap, supMap],
  )

  return (
    <div className="flex flex-col gap-4">
    <DataTable
      caption="Órdenes de compra en recepción"
      toolbar={
        <ServerListFilters
          views={stageTabs.length > 0 && <StageTabs tabs={stageTabs} ariaLabel="Etapa de la recepción" />}
          searchPlaceholder="Buscar por código o proveedor..."
          worksiteOptions={worksiteOptions}
          supplierOptions={supplierOptions}
        />
      }
      columns={COLUMNS}
      rows={rows}
      searchKeys={["code"]}
      disableInternalSearch
      pageSize={RECEPCION_PAGE_SIZE}
      emptyTitle="Sin OCs en recepción"
      emptyDescription={hasActiveFilters
        ? "No hay órdenes que coincidan con los filtros aplicados."
        : "No hay órdenes en esta etapa de recepción."}
      emptyAction={hasActiveFilters ? (
        <Button type="button" size="sm" variant="secondary" onClick={() => clearFilters()}>
          Limpiar filtros
        </Button>
      ) : undefined}
      renderRow={(o) => {
        const href = `/compras/${o.id}`
        const canRegisterOrder = canRegisterReceiptForOrder(o.deliveryMode, o.status, canOffice, canFaena)
        const guides = guideMap[o.id] ?? []
        const activeGuide = guides.find((guide) => ["draft", "dispatched", "partially_received"].includes(guide.status))
        return (
          <TableRow
            key={o.id}
            className="cursor-pointer hover:bg-[var(--color-primary-tint)]"
            /* La fila conserva su rol implícito `row`: con role="link" encima, sus
               celdas quedaban sin padre `row` (axe aria-required-parents) y la tabla
               dejaba de anunciarse como tabla. El clic sigue como comodidad de
               mouse; el destino accesible por teclado es el enlace del código. */
            onClick={() => router.push(href)}
          >
            {/* `nowrap`: el código no se parte en «OC-» / «2026-» / «0057» cuando
                la columna de estado se lleva el ancho. */}
            <TableCell nowrap>
              <Link
                href={href}
                aria-label={`Ver OC ${o.code}`}
                onClick={(e) => e.stopPropagation()}
                className="font-mono text-xs text-(--color-text) hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-primary)"
                >{o.code}</Link>
            </TableCell>
            <TableCell className="text-sm text-[var(--color-text-muted)]">
              {wsMap[o.worksiteId] ?? o.worksiteId}
            </TableCell>
            <TableCell className="text-sm text-[var(--color-text-muted)]">
              {supMap[o.supplierId] ?? o.supplierId}
            </TableCell>
            <TableCell>
              <OrderStatus status={o.status} quiet={quietStatuses.includes(o.status)} />
            </TableCell>
            <TableCell>
              {progressMap[o.id]
                ? <StageProgressCompact progress={progressMap[o.id]!} />
                : <span className="text-xs text-[var(--color-text-subtle)]">—</span>}
            </TableCell>
            <TableCell nowrap className="text-xs text-[var(--color-text-subtle)]">
              {o.sentAt ? formatDate(o.sentAt) : "—"}
            </TableCell>
            <TableCell onClick={(e) => e.stopPropagation()} className="text-right">
              {activeGuide ? (
                <Button variant="secondary" size="sm" asChild>
                  <Link href={`/bodega/guias/${activeGuide.id}`}>
                    {receiptGuideActionLabel(activeGuide.status)}
                  </Link>
                </Button>
              ) : canRegisterOrder && (
                <Button variant="secondary" size="sm" asChild>
                  <Link href={`/recepcion/nueva?oc=${o.id}`}>Recibir</Link>
                </Button>
              )}
            </TableCell>
          </TableRow>
        )
      }}
      /* A-1: sin esto, en 390px se veían 3 de 6 columnas y "Recibir" —la acción
         principal del módulo, que se usa en faena— quedaba fuera de pantalla. */
      renderMobileCard={(o) => {
        const href = `/compras/${o.id}`
        const canRegisterOrder = canRegisterReceiptForOrder(o.deliveryMode, o.status, canOffice, canFaena)
        const guides = guideMap[o.id] ?? []
        const activeGuide = guides.find((guide) => ["draft", "dispatched", "partially_received"].includes(guide.status))
        return (
          <article className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <div className="flex items-start justify-between gap-3">
              <Link href={href} className="min-w-0">
                <p className="font-mono text-sm font-semibold text-[var(--color-text)]">{o.code}</p>
                <p className="mt-0.5 break-words text-xs text-[var(--color-text-muted)]">
                  {supMap[o.supplierId] ?? o.supplierId}
                </p>
              </Link>
              <OrderStatus status={o.status} quiet={quietStatuses.includes(o.status)} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
              <dt className="text-[var(--color-text-subtle)]">Faena</dt>
              <dd className="min-w-0 break-words text-right text-[var(--color-text)]">{wsMap[o.worksiteId] ?? o.worksiteId}</dd>
              <dt className="text-[var(--color-text-subtle)]">Enviada</dt>
              <dd className="text-right font-mono tabular-nums text-[var(--color-text)]">{o.sentAt ? formatDate(o.sentAt) : "—"}</dd>
            </dl>
            {/* ADQ-09: etapa y «qué falta» en lugar de las pastillas de guía y el
                recuento de pendientes, que decían lo mismo con otra voz. */}
            {progressMap[o.id] && (
              <div className="mt-3">
                <StageProgressCompact progress={progressMap[o.id]!} />
              </div>
            )}
            {activeGuide ? (
              <Button variant="primary" size="sm" asChild className="mt-3 w-full">
                <Link href={`/bodega/guias/${activeGuide.id}`}>
                  {receiptGuideActionLabel(activeGuide.status)}
                </Link>
              </Button>
            ) : canRegisterOrder && (
              <Button variant="primary" size="sm" asChild className="mt-3 w-full">
                <Link href={`/recepcion/nueva?oc=${o.id}`}>Recibir</Link>
              </Button>
            )}
          </article>
        )
      }}
    />
    {/* Ayuda al pie: a 390 px el hint, la leyenda, las tabs y los filtros
        empujaban la primera tarjeta ~590 px abajo. La ayuda se consulta una
        vez; la lista, a diario. */}
    <OnboardingHint
      storageKey="hint_recepcion_v1"
      title="Recepción de órdenes de compra"
      body={`Registra la llegada en dos pasos cuando la entrega es vía oficina: primero en ${officeName} (botón 'Recibir'), luego la recepción en faena. Las OC de despacho directo a faena se reciben en un solo paso. La columna «Etapa» dice en qué paso está cada orden y qué falta para completarla.`}
    />
    <StateLegend officeName={officeName} />
    </div>
  )
}
