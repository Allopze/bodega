"use client"

import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { formatQty } from "@/lib/utils"
import { IMPORTED_FILE_KIND_LABELS, IMPORTED_FILE_STATUS_LABELS, type ImportedFileKind, type ImportedFileStatus } from "../imported-file-kinds"

const STATUSES: ImportedFileStatus[] = ["importado", "revertido"]

/**
 * Filtros de «Archivos importados»: el tipo de archivo (con cuántos hay de cada
 * uno) y el estado. Cada uno es una sola dimensión con un solo control; cambian
 * la URL con `router.replace` sin saltar de posición ni apilar historial.
 */
export function ArchivosFilters({ kind, status, counts, visibleKinds, total }: {
  kind: ImportedFileKind | undefined
  status: ImportedFileStatus | undefined
  counts: Partial<Record<ImportedFileKind, number>>
  visibleKinds: ImportedFileKind[]
  total: number
}) {
  const { setFilter } = useUrlFilters({ pageKey: "pagina" })
  return (
    <>
      <ListingToolbar
        views={visibleKinds.length > 1 ? (
          <ListingViews
            ariaLabel="Tipo de archivo"
            views={[
              { key: "todos", label: "Todos", count: Object.values(counts).reduce((sum, value) => sum + (value ?? 0), 0), active: !kind },
              ...visibleKinds.map((visible) => ({ key: visible, label: IMPORTED_FILE_KIND_LABELS[visible], count: counts[visible] ?? 0, active: kind === visible })),
            ]}
            onSelect={(key) => setFilter("tipo", key === "todos" ? null : key)}
          />
        ) : null}
      >
        <SegmentedControl
          variant="segmented"
          ariaLabel="Estado del archivo"
          items={[
            { key: "todos", label: "Todos", active: !status, onClick: () => setFilter("estado", null) },
            ...STATUSES.map((value) => ({ key: value, label: IMPORTED_FILE_STATUS_LABELS[value], active: status === value, onClick: () => setFilter("estado", value) })),
          ]}
        />
      </ListingToolbar>
      <p className="sr-only" role="status">{formatQty(total)} archivos</p>
    </>
  )
}
