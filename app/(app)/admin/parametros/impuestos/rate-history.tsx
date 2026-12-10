import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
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
    <TableRoot framed={false}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Rige desde</TableHead>
            <TableHead scope="col">Valor</TableHead>
            <TableHead scope="col">Nota</TableHead>
            <TableHead scope="col">Registrada por</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.map((version) => (
            <TableRow key={version.effectiveFrom}>
              <TableCell>{formatDate(version.effectiveFrom)}</TableCell>
              <TableCell className="font-mono tabular-nums">{formatRate(version.value, unit)}</TableCell>
              <TableCell className="text-[var(--color-text-muted)]">{version.note ?? "—"}</TableCell>
              <TableCell className="text-[var(--color-text-muted)]">{version.createdByEmail ?? "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableRoot>
  )
}

/** Valor de una tasa en su unidad visible. */
export function formatRate(value: number, unit: "factor" | "clp_per_liter"): string {
  return unit === "factor" ? formatPercent(value * 100, 2) : `${formatCLP(value)} / litro`
}
