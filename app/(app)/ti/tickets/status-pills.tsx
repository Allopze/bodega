"use client"

import { ListingViews } from "@/components/ui/listing-views"
import { IT_TICKET_STATUS_META } from "@/lib/services/ti/constants"
import { IT_TICKET_OPEN_STATUSES, IT_TICKET_STATUSES } from "@/lib/validation/ti"

/**
 * Vistas de estado con el total de cada uno. Los contadores llegan del
 * servidor sin aplicar el filtro de estado, así que no se vacían al filtrar.
 */
export function TicketStatusViews({
  current,
  counts,
}: {
  current: string
  counts: Record<string, number>
}) {
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0)

  const allOptions: { value: string; label: string; count: number }[] = [
    { value: "", label: "Todos", count: total },
    // El grupo de estados abiertos: a él lleva el tile «Tickets abiertos» de /ti (UIUX-200). Antes ese enlace
    // encendía «Requiere tu atención»; ahora que ése es lo de quien mira, el grupo se ve aquí.
    { value: "abiertos", label: "Abiertos", count: IT_TICKET_OPEN_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0) },
    // Los ocho estados, no seis: `en_diagnostico` y `esperando_proveedor`
    // quedaban sin vista y solo se alcanzaban desde "Todos".
    ...IT_TICKET_STATUSES.map((status) => ({
      value: status,
      label: IT_TICKET_STATUS_META[status]?.label ?? status,
      count: counts[status] ?? 0,
    })),
  ]

  // Una vista en 0 no lleva a ninguna parte: se oculta, salvo «Todos» y la
  // que está activa (si no, quien llegó por un enlace no vería dónde está).
  const options = allOptions.filter((option) => option.value === "" || option.value === current || option.count > 0)

  return (
    <ListingViews
      ariaLabel="Filtrar por estado"
      // Cambiar de estado cambia el conjunto: la página que se miraba ya no vale.
      pageKeys={["pagina"]}
      views={options.map((option) => ({
        key: option.value || "todos",
        label: option.label,
        count: option.count,
        active: current === option.value,
        params: { estado: option.value || null },
      }))}
    />
  )
}
