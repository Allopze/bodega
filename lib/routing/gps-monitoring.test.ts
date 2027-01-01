import { describe, expect, it } from "vitest"
import { GPS_VEHICLE_PARAM, gpsMonitoringHref } from "./gps-monitoring"

describe("gpsMonitoringHref: Monitoreo GPS con el equipo pedido", () => {
  it("sin equipo abre Monitoreo GPS sin parámetros", () => {
    expect(gpsMonitoringHref()).toBe("/flota/monitoreo")
    expect(gpsMonitoringHref("")).toBe("/flota/monitoreo")
  })

  it("con equipo lo lleva en el parámetro `equipo`", () => {
    expect(GPS_VEHICLE_PARAM).toBe("equipo")
    expect(gpsMonitoringHref("veh-1")).toBe("/flota/monitoreo?equipo=veh-1")
  })

  it("codifica el id: un id con espacios o signos no rompe la query", () => {
    expect(gpsMonitoringHref("a/b c&d")).toBe("/flota/monitoreo?equipo=a%2Fb%20c%26d")
  })
})
