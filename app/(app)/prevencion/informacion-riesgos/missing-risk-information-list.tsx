"use client"

import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import { pendingDueMessage } from "@/lib/prevention/risk-information"
import { formatDate } from "@/lib/utils"

/** Fila ya reducida a lo que se pinta: el servicio entrega más datos de los que esta tabla usa. */
export interface MissingRiskInformationItem {
  workerId: string
  workerName: string
  rut: string
  positionName: string | null
  worksiteName: string
  daysSinceEntry: number
  stateKind: "sin_registro" | "pendiente" | "firma_pendiente"
  dueOn: string | null
}

const COLUMNS = [
  { key: "workerName", label: "Persona", sortable: true },
  { key: "positionName", label: "Cargo", sortable: true },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "daysSinceEntry", label: "Días desde el ingreso", sortable: true, numeric: true, width: "w-40" },
  { key: "stateKind", label: "Estado", sortable: true, width: "w-56" },
  { key: "", label: "", sortable: false, width: "w-48", toggleable: false },
]

function stateText(item: MissingRiskInformationItem, today: string): string {
  if (item.stateKind === "sin_registro") return "Sin registro del art. 15"
  if (item.stateKind === "firma_pendiente") return item.dueOn ? `Firma pendiente, plazo interno ${formatDate(item.dueOn)}` : "Firma pendiente"
  return pendingDueMessage(item.dueOn, today)
}

function stateVariant(item: MissingRiskInformationItem, today: string): "danger" | "warning" | "signal" {
  if (item.stateKind === "firma_pendiente") return "warning"
  if (item.stateKind === "sin_registro" || (item.dueOn && item.dueOn < today)) return "danger"
  return "signal"
}

export function MissingRiskInformationList({ items, canRecord, today }: { items: MissingRiskInformationItem[]; canRecord: boolean; today: string }) {
  const rows = items as (MissingRiskInformationItem & Record<string, unknown>)[]
  const href = (item: MissingRiskInformationItem) => `/prevencion/trabajador/${item.workerId}#informacion-riesgos`
  const actionLabel = (item: MissingRiskInformationItem) => (canRecord ? (item.stateKind === "firma_pendiente" ? "Completar firma" : "Registrar información") : "Ver ficha")
  return (
    <DataTable
      caption="Personas sin información de riesgos al día"
      columns={COLUMNS}
      rows={rows}
      searchKeys={["workerName", "rut", "positionName", "worksiteName"]}
      pageSize={25}
      emptyTitle="Todas las personas tienen su información de riesgos al día"
      emptyDescription="Cuando alguien entre a la dotación, se traslade o cambie el proceso de su puesto, aparecerá aquí hasta que se registre y firme."
      renderMobileCard={(row) => {
        const item = row as MissingRiskInformationItem
        return (
          <ResponsiveDataListCard
            title={item.workerName}
            description={item.rut}
            status={<Badge variant={stateVariant(item, today)}>{stateText(item, today)}</Badge>}
            actions={<Button asChild size="sm" variant="secondary" className="min-h-11"><Link href={href(item)}>{actionLabel(item)}</Link></Button>}
          >
            <ResponsiveDataListField label="Cargo">{item.positionName ?? "Sin cargo"}</ResponsiveDataListField>
            <ResponsiveDataListField label="Faena">{item.worksiteName}</ResponsiveDataListField>
          </ResponsiveDataListCard>
        )
      }}
      renderRow={(row) => {
        const item = row as MissingRiskInformationItem
        return (
          <TableRow key={item.workerId}>
            <TableCell>
              <div className="flex flex-col">
                <Link href={href(item)} className="font-medium hover:underline">{item.workerName}</Link>
                <span className="text-xs text-[var(--color-text-subtle)]">{item.rut}</span>
              </div>
            </TableCell>
            <TableCell>{item.positionName ?? <span className="text-[var(--color-text-subtle)]">Sin cargo</span>}</TableCell>
            <TableCell>{item.worksiteName}</TableCell>
            <TableCell className="text-right tabular-nums">{item.daysSinceEntry}</TableCell>
            <TableCell><Badge variant={stateVariant(item, today)}>{stateText(item, today)}</Badge></TableCell>
            <TableCell>
              <Button asChild size="sm" variant={item.stateKind === "firma_pendiente" ? "secondary" : "primary"}>
                <Link href={href(item)}>{actionLabel(item)}</Link>
              </Button>
            </TableCell>
          </TableRow>
        )
      }}
    />
  )
}
