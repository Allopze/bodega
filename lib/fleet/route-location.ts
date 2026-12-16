import localities from "./chile-localities.json"
import { haversineKm, type GeoPoint } from "./route-deviation"

// Referencias de GeoNames (CC BY 4.0), filtradas por scripts/build-chile-localities.mjs.
// La comuna corresponde a la localidad de referencia, no necesariamente al punto GPS.
const places = localities.towns as [string, string, number, number][]
const MAX_KM = 15
const directions = ["norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"]
const km = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 })

export function routeLocation(point: Pick<GeoPoint, "latitude" | "longitude">): string | null {
  let nearest: string | null = null
  let distance = MAX_KM
  for (const [name, commune, latitude, longitude] of places) {
    // Un grado de latitud supera los 110 km. Evita trigonometría fuera de la franja.
    if (Math.abs(latitude - point.latitude) * 110 > distance) continue
    const d = haversineKm(point, { latitude, longitude })
    if (!(d < distance)) continue
    distance = d
    const place = commune && commune !== name ? `${name}, ${commune}` : name
    if (d < 0.2) {
      nearest = `Sector de ${place}`
      continue
    }
    const east = (point.longitude - longitude) * Math.cos(latitude * Math.PI / 180)
    const angle = Math.atan2(east, point.latitude - latitude)
    const direction = directions[(Math.round(angle * 4 / Math.PI) + 8) % 8]
    nearest = `A ${km.format(d)} km al ${direction} de ${place}`
  }
  return nearest
}
