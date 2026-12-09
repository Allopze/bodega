"use client"

import * as React from "react"
import { FileText } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import { ExpiryStatus } from "@/components/ui/expiry-status"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import type { ExpiryStatus as ExpiryStatusValue } from "@/lib/expiry"
import {
  LIFTING_ACCESSORY_STATUS_LABEL,
  LIFTING_ACCESSORY_STATUS_VARIANT,
  LIFTING_CERT_WARNING_DAYS,
  type LiftingAccessoryStatus,
} from "@/lib/prevention/lifting"
import { formatDate, formatQty } from "@/lib/utils"
import {
  InspectAccessoryDialog,
  RenewCertificateDialog,
  RetireAccessoryDialog,
  type AccessoryTarget,
} from "./accessory-dialogs"

export interface AccessoryItem {
  id: string
  kind: string
  kindLabel: string
  identifier: string
  description: string | null
  worksiteId: string | null
  worksiteName: string | null
  workingLoadLimitKg: number
  status: string
  certificatePath: string | null
  certificateExpiry: ExpiryStatusValue
  lastInspection: { inspectedOn: string; result: string; inspectorName: string | null } | null
}

const COLUMNS = [
  { key: "identifier", label: "Accesorio / faena", sortable: true },
  { key: "workingLoadLimitKg", label: "Carga de trabajo (kg)", sortable: true, numeric: true },
  { key: "certificateExpiry", label: "Certificado", sortable: true, sortValue: (row: AccessoryItem) => row.certificateExpiry.days ?? Number.MAX_SAFE_INTEGER },
  { key: "status", label: "Estado", sortable: true },
  { key: "actions", label: "", sortable: false, width: "w-40", toggleable: false },
]

const statusLabel = (status: string) => LIFTING_ACCESSORY_STATUS_LABEL[status as LiftingAccessoryStatus] ?? status
const statusVariant = (status: string) => LIFTING_ACCESSORY_STATUS_VARIANT[status as LiftingAccessoryStatus] ?? "neutral"
const certificateUrl = (path: string) => `/api/prevencion/permisos/izaje/evidence/${path.split("/").pop()}`

type Dialog = { kind: "renew" | "inspect" | "retire"; item: AccessoryItem } | null

export function AccessoryList({ items, canManage, today, createAction }: {
  items: AccessoryItem[]
  canManage: boolean
  today: string
  /** Botón «Registrar accesorio» del estado vacío (el mismo del encabezado). */
  createAction?: React.ReactNode
}) {
  const [dialog, setDialog] = React.useState<Dialog>(null)
  const close = React.useCallback((open: boolean) => { if (!open) setDialog(null) }, [])
  const target: AccessoryTarget | null = dialog
    ? { id: dialog.item.id, identifier: dialog.item.identifier, kindLabel: dialog.item.kindLabel, statusLabel: statusLabel(dialog.item.status), worksiteId: dialog.item.worksiteId }
    : null

  function actionsFor(item: AccessoryItem) {
    const needsRenewal = item.certificateExpiry.state === "vencido" || item.certificateExpiry.state === "por_vencer"
    return (
      <div className="flex items-center justify-end gap-2">
        {canManage && needsRenewal && (
          <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => setDialog({ kind: "renew", item })}>Renovar certificado</Button>
        )}
        {canManage && (
          <RowActions
            label={`accesorio ${item.identifier}`}
            actions={[
              { label: "Registrar inspección", onSelect: () => setDialog({ kind: "inspect", item }) },
              { label: "Renovar certificado", onSelect: () => setDialog({ kind: "renew", item }), hidden: needsRenewal },
              { label: "Dar de baja", tone: "danger", onSelect: () => setDialog({ kind: "retire", item }), hidden: item.status === "dado_de_baja" },
            ]}
          />
        )}
      </div>
    )
  }

  const certificateLink = (item: AccessoryItem) => item.certificatePath ? (
    <a href={certificateUrl(item.certificatePath)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-[var(--color-primary-ink)] hover:underline">
      <FileText size={14} aria-hidden /> Ver certificado
    </a>
  ) : null

  return (
    <>
      <DataTable
        caption="Accesorios de izaje"
        columns={COLUMNS}
        rows={items}
        searchKeys={["identifier", "kindLabel", "description", "worksiteName"]}
        emptyTitle="Aún no hay accesorios de izaje registrados"
        emptyDescription="Registra eslingas, estrobos, grilletes y ganchos con su certificado: así el plan de izaje de un permiso los puede elegir y la plataforma avisa cuando un certificado se vence."
        emptyAction={canManage ? createAction : undefined}
        renderMobileCard={(item) => (
          <ResponsiveDataListCard
            title={`${item.kindLabel} ${item.identifier}`}
            description={item.worksiteName}
            status={<MetaBadge meta={{ label: statusLabel(item.status), variant: statusVariant(item.status) }} />}
            actions={canManage ? actionsFor(item) : undefined}
          >
            <ResponsiveDataListField label="Carga de trabajo"><span className="font-mono tabular-nums">{formatQty(item.workingLoadLimitKg)} kg</span></ResponsiveDataListField>
            <ResponsiveDataListField label="Certificado">
              <ExpiryStatus status={item.certificateExpiry} warningDays={LIFTING_CERT_WARNING_DAYS} layout="stacked" />
            </ResponsiveDataListField>
          </ResponsiveDataListCard>
        )}
        renderRow={(item) => (
          <TableRow key={item.id}>
            <TableCell>
              <span className="text-sm font-medium">{item.kindLabel} <span className="font-mono">{item.identifier}</span></span>
              <span className="block text-xs text-[var(--color-text-subtle)]">{[item.worksiteName, item.description].filter(Boolean).join(" · ")}</span>
            </TableCell>
            <TableCell className="text-right font-mono text-sm tabular-nums">{formatQty(item.workingLoadLimitKg)}</TableCell>
            <TableCell>
              <ExpiryStatus status={item.certificateExpiry} warningDays={LIFTING_CERT_WARNING_DAYS} layout="stacked" />
              {certificateLink(item)}
            </TableCell>
            <TableCell>
              <MetaBadge meta={{ label: statusLabel(item.status), variant: statusVariant(item.status) }} />
              {item.lastInspection && (
                <span className="mt-1 block text-xs text-[var(--color-text-subtle)]">
                  Inspección {formatDate(item.lastInspection.inspectedOn)}: {item.lastInspection.result}
                  {item.lastInspection.inspectorName ? ` (${item.lastInspection.inspectorName})` : ""}
                </span>
              )}
            </TableCell>
            <TableCell>{actionsFor(item)}</TableCell>
          </TableRow>
        )}
      />
      {target && dialog?.kind === "renew" && <RenewCertificateDialog key={target.id} target={target} open onOpenChange={close} />}
      {target && dialog?.kind === "inspect" && <InspectAccessoryDialog key={target.id} target={target} today={today} open onOpenChange={close} />}
      {target && dialog?.kind === "retire" && <RetireAccessoryDialog key={target.id} target={target} open onOpenChange={close} />}
    </>
  )
}
