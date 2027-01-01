/**
 * Enlaces a Monitoreo GPS desde otras pantallas.
 */

/** Parámetro con el equipo en que abre Monitoreo GPS. */
export const GPS_VEHICLE_PARAM = "equipo"

/** Monitoreo GPS; con un equipo, el mapa parte en él y ya señalado. */
export function gpsMonitoringHref(vehicleId?: string): string {
  if (!vehicleId) return "/flota/monitoreo"
  return `/flota/monitoreo?${GPS_VEHICLE_PARAM}=${encodeURIComponent(vehicleId)}`
}
