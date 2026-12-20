"use client"

import Link from "next/link"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import { formatDate } from "@/lib/utils"

export interface ContainerInspectionRow {
  id: string
  code: string
  subjectLabel: string | null
  executedAt: string | null
  compliancePercent: number | null
  nonConformingCount: number | null
}

const COLUMNS: ColumnDef[] = [
  { key: "code", label: "Inspección", sortable: true },
  { key: "executedAt", label: "Fecha", sortable: true },
  { key: "compliancePercent", label: "Cumplimiento", sortable: true, numeric: true },
]

function nonConforming(count: number | null) {
  return count ? `${count} ${count === 1 ? "no conforme" : "no conformes"}` : null
}

/**
 * Historial de inspecciones del contenedor. Es un componente de cliente porque
 * `DataTable` recibe funciones de render y la ficha es una página de servidor.
 * La etiqueta se muestra tal como quedó congelada: si el contenedor se movió o
 * se renombró después, la evidencia sigue diciendo lo que decía.
 */
export function ContainerInspectionHistory({ inspections }: { inspections: ContainerInspectionRow[] }) {
  return <DataTable
    caption="Historial de inspecciones"
    columns={COLUMNS}
    rows={inspections}
    searchKeys={["code", "subjectLabel"]}
    hideDensityToggle
    framed={false}
    pageSize={10}
    emptyTitle="Sin inspecciones"
    emptyDescription="Cuando se ejecute una inspección eligiendo este contenedor, aparecerá acá."
    renderMobileCard={(inspection) => (
      <ResponsiveDataListCard
        key={inspection.id}
        title={<Link href={`/prevencion/inspecciones/${inspection.id}`}>{inspection.code}</Link>}
        description={inspection.subjectLabel ?? undefined}
        status={inspection.compliancePercent === null ? undefined : <span className="font-mono text-sm tabular-nums">{inspection.compliancePercent}%</span>}
      >
        <ResponsiveDataListField label="Fecha">{inspection.executedAt ? formatDate(inspection.executedAt) : "—"}</ResponsiveDataListField>
        {nonConforming(inspection.nonConformingCount) && (
          <ResponsiveDataListField label="Hallazgos">
            <span className="text-[var(--color-danger-ink)]">{nonConforming(inspection.nonConformingCount)}</span>
          </ResponsiveDataListField>
        )}
      </ResponsiveDataListCard>
    )}
    renderRow={(inspection) => (
      <TableRow key={inspection.id}>
        <TableCell>
          <Link href={`/prevencion/inspecciones/${inspection.id}`} className="font-medium hover:underline">{inspection.code}</Link>
          <span className="block text-xs text-[var(--color-text-subtle)]">{inspection.subjectLabel ?? "—"}</span>
        </TableCell>
        <TableCell className="tabular-nums">{inspection.executedAt ? formatDate(inspection.executedAt) : "—"}</TableCell>
        <TableCell className="text-right tabular-nums">
          {inspection.compliancePercent === null ? "—" : `${inspection.compliancePercent}%`}
          {nonConforming(inspection.nonConformingCount)
            ? <span className="block text-xs text-[var(--color-danger-ink)]">{nonConforming(inspection.nonConformingCount)}</span>
            : null}
        </TableCell>
      </TableRow>
    )}
  />
}
