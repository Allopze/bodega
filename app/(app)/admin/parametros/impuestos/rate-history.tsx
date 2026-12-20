"use client"

import { DataTable } from "@/components/ui/data-table"
import type { ColumnDef } from "@/components/ui/data-table.types"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import { formatCLP, formatDate, formatPercent } from "@/lib/utils"

/**
 * Historial de vigencias de un impuesto.
 *
 * Se muestran **todas** las filas, viejas y futuras, porque el punto de la
 * pantalla es entender con qué tasa se liquidó cada documento: esconder las
 * pasadas dejaría sin explicación los totales de una OC antigua. Las vigentes y
 * las programadas ya se anuncian en la tarjeta; acá sólo se fechan.
 */
export interface RateVersionView {
  effectiveFrom: string
  value: number
  note: string | null
  createdByEmail: string | null
}

/** Valor de una tasa en su unidad visible. */
export function formatRate(value: number, unit: "factor" | "clp_per_liter"): string {
  return unit === "factor" ? formatPercent(value * 100, 2) : `${formatCLP(value)} / litro`
}

// Anchos fijos para que las tres tablas del historial (IVA, IEC fijo, IEC variable) alineen sus columnas.
const COLUMNS: ColumnDef<RateVersionView>[] = [
  { key: "effectiveFrom", label: "Rige desde", width: "w-36" },
  { key: "value", label: "Valor", width: "w-44" },
  { key: "note", label: "Nota" },
  { key: "createdByEmail", label: "Registrada por", width: "w-56" },
]

export function RateHistory({
  /** Rótulo del bloque; por defecto, el del impuesto. */
  title,
  unit,
  versions,
}: {
  title: string
  /** `factor` se lee en porcentaje (0,19 → 19 %); `clp_per_liter`, en pesos. */
  unit: "factor" | "clp_per_liter"
  versions: RateVersionView[]
}) {
  if (versions.length === 0) {
    return (
      <div className="rounded-[var(--radius)] border border-dashed border-[var(--color-border)] px-3 py-4 text-sm text-[var(--color-text-muted)]">
        Todavía no hay vigencias registradas para {title}. Mientras no haya ninguna, el cálculo usa el valor de
        respaldo del sistema.
      </div>
    )
  }

  return (
    <DataTable
      caption={`Historial de vigencias de ${title}`}
      columns={COLUMNS}
      rows={versions}
      searchKeys={["note", "createdByEmail"]}
      // Hay tres tablas en la página: el buscador del TopBar no puede filtrar sólo una de ellas.
      disableInternalSearch
      hideDensityToggle
      framed={false}
      pageSize={10}
      tableClassName="table-fixed"
      renderRow={(version) => (
        <TableRow key={version.effectiveFrom}>
          <TableCell>{formatDate(version.effectiveFrom)}</TableCell>
          <TableCell className="font-mono tabular-nums">{formatRate(version.value, unit)}</TableCell>
          <TableCell className="text-[var(--color-text-muted)]">{version.note ?? "—"}</TableCell>
          <TableCell className="truncate text-[var(--color-text-muted)]" title={version.createdByEmail ?? undefined}>
            {version.createdByEmail ?? "—"}
          </TableCell>
        </TableRow>
      )}
      renderMobileCard={(version) => (
        <ResponsiveDataListCard
          key={version.effectiveFrom}
          title={formatRate(version.value, unit)}
          description={`Rige desde el ${formatDate(version.effectiveFrom)}`}
          headingLevel={4}
        >
          <ResponsiveDataListField label="Nota" className="col-span-2">{version.note ?? "—"}</ResponsiveDataListField>
          <ResponsiveDataListField label="Registrada por" className="col-span-2">{version.createdByEmail ?? "—"}</ResponsiveDataListField>
        </ResponsiveDataListCard>
      )}
    />
  )
}
