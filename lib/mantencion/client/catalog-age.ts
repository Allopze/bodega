import { addDaysToPlainDate, formatDate, formatDateTime, todayInChile } from "@/lib/utils"

/** Pasado este tiempo sin que el teléfono confirme el catálogo con la plataforma, lo que se ve puede estar viejo. */
export const STALE_CATALOG_MS = 24 * 60 * 60_000

export interface CatalogAge {
  /** «Actualizado hoy 08:40», «Actualizado ayer 17:10» o «Actualizado el 12-12-2026 08:40». */
  label: string
  /** Pasó más de un día desde la última vez que la plataforma confirmó lo que el teléfono muestra (sin señal): va en ámbar. */
  stale: boolean
}

/**
 * De cuándo es lo que muestra la app (M14): la hora de la última descarga o confirmación del catálogo, que es de donde salen
 * las OT, las notas de pedido y su estado. Sin señal la app sigue mostrando lo último que bajó; quien lee «En compra» tiene que
 * poder saber si eso es de hoy o de hace tres días. Es la misma marca `fetchedAt` del pie del inicio; sin catálogo no hay nada
 * que decir. La hora y el día son los de Chile, como en el resto de la app.
 */
export function catalogAge(fetchedAt: string | null | undefined, now: number = Date.now()): CatalogAge | null {
  if (!fetchedAt) return null
  const at = new Date(fetchedAt)
  if (Number.isNaN(at.getTime())) return null
  const clock = formatDateTime(at).slice(-5)
  const day = todayInChile(at)
  const today = todayInChile(new Date(now))
  const when = day === today ? `hoy ${clock}` : day === addDaysToPlainDate(today, -1) ? `ayer ${clock}` : `el ${formatDate(at)} ${clock}`
  return { label: `Actualizado ${when}`, stale: now - at.getTime() > STALE_CATALOG_MS }
}
