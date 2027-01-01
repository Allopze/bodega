/** Un equipo en la búsqueda de «Ir a…». */
export interface VehicleSearchEntry {
  id: string
  /** Cómo se nombra: el código interno y, sin él, la patente. */
  label: string
  code: string | null
  /** `null` si el equipo no tiene patente (la guardada es un relleno). */
  plate: string | null
  /** «Camión · Scania P 410 B». */
  description: string
  worksiteName: string
  /** Dado de baja o inactivo: se encuentra igual, porque su historial se consulta. */
  retired: boolean
}

export const VEHICLE_SEARCH_LIMIT = 6

/** Sin tildes, espacios, guiones ni mayúsculas: «KA-140», «ka 140» y «ka140» son lo mismo. */
function compact(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "")
}

/** ¿Lo escrito parece un código o una patente? Sin esto, «ca» de «cargas» llenaría la lista de equipos CA-… */
export function looksLikeVehicleCode(raw: string): boolean {
  const q = compact(raw)
  if (q.length < 2) return false
  return /\d/.test(raw) || /[a-z]-/i.test(raw) || (/^[a-z]+$/.test(q) && q.length >= 4)
}

function rankOf(entry: VehicleSearchEntry, q: string): number | null {
  const code = entry.code ? compact(entry.code) : ""
  const plate = entry.plate ? compact(entry.plate) : ""
  if (code === q || plate === q) return 0
  // Con sólo letras valen los rangos 0, 2 y 3: ni la parte numérica ni «contiene» tienen sentido.
  if (/^[a-z]+$/.test(q)) {
    if (code.startsWith(q)) return 2
    if (plate.startsWith(q)) return 3
    return null
  }
  if (/^\d+$/.test(q) && code.replace(/\D/g, "") === q) return 1
  if (code.startsWith(q)) return 2
  if (plate.startsWith(q)) return 3
  if (/\d/.test(q) && (code.includes(q) || plate.includes(q))) return 4
  return null
}

/** Los equipos que calzan, del más probable al menos, a lo más `VEHICLE_SEARCH_LIMIT`. */
export function searchVehicles(entries: readonly VehicleSearchEntry[], raw: string): VehicleSearchEntry[] {
  if (!looksLikeVehicleCode(raw)) return []
  const q = compact(raw)
  const scored: Array<{ entry: VehicleSearchEntry; rank: number }> = []
  for (const entry of entries) {
    const rank = rankOf(entry, q)
    if (rank !== null) scored.push({ entry, rank })
  }
  scored.sort((left, right) =>
    left.rank - right.rank
    || Number(left.entry.retired) - Number(right.entry.retired)
    || left.entry.label.localeCompare(right.entry.label, "es", { numeric: true }))
  return scored.slice(0, VEHICLE_SEARCH_LIMIT).map((item) => item.entry)
}
