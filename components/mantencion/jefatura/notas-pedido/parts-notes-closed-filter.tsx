import { SegmentedControl } from "@/components/ui/segmented-control"
import { inboxHref, type RawSearchParams } from "./parts-notes-format"

/** Cifras de «Cerradas»: el total y cuántas hay de cada resultado (con el resto de los filtros). */
export type ClosedCounts = { total: number; cerrada: number; rechazada: number; anulada: number }

const RESULTS = [
  { status: "cerrada", label: "Cerradas" },
  { status: "rechazada", label: "Rechazadas" },
  { status: "anulada", label: "Anuladas" },
] as const

/**
 * Filtro por resultado de la pestaña «Cerradas» (una fila de chips: «Todas · Cerradas · Rechazadas · Anuladas», cada una con su
 * cifra). Es el mismo `?situacion=` que filtraba desde «Más filtros»: el enlace sólo cambia la URL, y el servidor vuelve a
 * validarlo. Cada fila sigue diciendo su estado en palabras; el chip sólo elige cuáles se ven.
 */
export function PartsNotesClosedFilter({ counts, active, path, raw }: {
  counts: ClosedCounts
  active: string | undefined
  path: string
  raw: RawSearchParams
}) {
  const items = [
    { key: "todas", label: "Todas", status: null, count: counts.total },
    ...RESULTS.map((result) => ({ key: result.status, label: result.label, status: result.status, count: counts[result.status] })),
  ].map((item) => ({
    key: item.key,
    label: `${item.label} ${item.count}`,
    active: item.status === null ? !active : active === item.status,
    href: inboxHref(path, raw, { situacion: item.status }),
  }))

  return <SegmentedControl ariaLabel="Filtrar las notas cerradas por resultado" items={items} />
}
