import { describe, expect, it } from "vitest"
import type { VisionLinkAssetSummary, VisionLinkFault } from "./visionlink-client"
import {
  faultKey,
  faultToRow,
  faultTypeLabel,
  isNotReporting,
  isNotReportingNow,
  lastSignalAt,
  severityLabel,
  snapshotStaleSince,
  summaryToRow,
  VISIONLINK_SNAPSHOT_STALE_HOURS,
  VISIONLINK_STALE_DAYS,
} from "./visionlink-health"

const fault = (overrides: Partial<NonNullable<VisionLinkFault["faultBlock"]>> = {}): VisionLinkFault => ({
  equipmentHeader: { make: "CAT", model: "950GC", serialNumber: "M5K05234", equipmentId: "CR52 CH" },
  faultBlock: {
    severity: "Medium", faultType: "Event", faultDescription: "Low Intake Manifold Pressure", sourceDescription: "Engine",
    mid: 263, cid: 0, eid: 1045, fmi: 0, spn: 0,
    faultOccurredTime: "2026-09-04T02:18:00Z", faultReceivedTime: "2026-09-04T02:51:53.737Z", occurrences: 255,
    ...overrides,
  },
  hourMeter: 29165.6,
  odometerInKilometer: 5551.5,
  location: { latitude: -37.16515, longitude: -72.06529, address: "Cholguán" },
})

describe("faultKey", () => {
  it("es estable y distingue fmi", () => {
    expect(faultKey(fault())).toBe(faultKey(fault()))
    expect(faultKey(fault({ fmi: 0 }))).not.toBe(faultKey(fault({ fmi: 3 })))
    // La hora va normalizada (instante ISO con milisegundos), no como la escribió Cat.
    expect(faultKey(fault())).toBe("CAT|M5K05234|2026-09-04T02:18:00.000Z|Event|263|0|1045|0|0")
  })

  it("el mismo instante escrito de otra forma da la misma llave", () => {
    const key = faultKey(fault({ faultOccurredTime: "2026-09-04T02:18:00Z" }))
    expect(faultKey(fault({ faultOccurredTime: "2026-09-04T02:18:00.000Z" }))).toBe(key)
    expect(faultKey(fault({ faultOccurredTime: "2026-09-04T02:18:00+00:00" }))).toBe(key)
    expect(faultKey(fault({ faultOccurredTime: "2026-09-03T23:18:00-03:00" }))).toBe(key)
    // Y un instante distinto, otra llave.
    expect(faultKey(fault({ faultOccurredTime: "2026-09-04T02:18:01Z" }))).not.toBe(key)
  })

  it("una hora ilegible no tiene llave", () => {
    expect(faultKey(fault({ faultOccurredTime: "ayer por la tarde" }))).toBeNull()
    expect(faultKey(fault({ faultOccurredTime: "   " }))).toBeNull()
    expect(faultToRow(fault({ faultOccurredTime: "ayer por la tarde" }))).toBeNull()
  })

  it("no distingue un código ausente de un 0 en la composición actual: NULL sigue distinto de 0", () => {
    expect(faultKey(fault({ cid: null }))).not.toBe(faultKey(fault({ cid: 0 })))
  })

  it("no depende de occurrences ni de la hora de recepción (cambian entre corridas)", () => {
    expect(faultKey(fault({ occurrences: 300, faultReceivedTime: "2026-09-05T00:00:00.000Z" }))).toBe(faultKey(fault()))
  })

  it("normaliza la serie y devuelve null sin serie o sin hora de ocurrencia", () => {
    const padded = fault()
    padded.equipmentHeader = { ...padded.equipmentHeader, serialNumber: " m5k05234 " }
    expect(faultKey(padded)).toBe(faultKey(fault()))
    expect(faultKey({ ...fault(), equipmentHeader: { make: "CAT" } })).toBeNull()
    expect(faultKey(fault({ faultOccurredTime: null }))).toBeNull()
  })
})

describe("faultToRow", () => {
  it("mapea la falla con la serie en mayúsculas y los instantes en ISO", () => {
    const padded = fault()
    padded.equipmentHeader = { ...padded.equipmentHeader, serialNumber: " m5k05234 " }
    expect(faultToRow(padded)).toMatchObject({
      faultKey: "CAT|M5K05234|2026-09-04T02:18:00.000Z|Event|263|0|1045|0|0",
      serialNumber: "M5K05234",
      make: "CAT",
      equipmentName: "CR52 CH",
      occurredAt: "2026-09-04T02:18:00.000Z",
      receivedAt: "2026-09-04T02:51:53.737Z",
      severity: "Medium",
      faultType: "Event",
      description: "Low Intake Manifold Pressure",
      mid: 263, eid: 1045, fmi: 0, spn: 0, occurrences: 255,
      hourMeter: 29165.6, odometerKm: 5551.5, address: "Cholguán",
    })
  })

  it("deja null lo ausente (ubicación, recepción) y devuelve null sin identidad", () => {
    const sparse = { ...fault({ faultReceivedTime: null, occurrences: null }), location: null, hourMeter: null }
    expect(faultToRow(sparse)).toMatchObject({ receivedAt: null, occurrences: null, latitude: null, longitude: null, address: null, hourMeter: null })
    expect(faultToRow({ equipmentHeader: null, faultBlock: null })).toBeNull()
  })
})

describe("summaryToRow", () => {
  const FETCHED = "2026-12-03T14:00:00.000Z"

  it("deja null lo ausente, nunca 0", () => {
    const row = summaryToRow({
      equipmentHeader: { serialNumber: "W8K01206" },
      hourMeter: null,
      lastKnownLocation: {},
      lastKnownFuelLevelPercent: { lastReportedTime: "2026-12-03T13:54:16.000Z" },
      odometerInKilometer: { value: Number.NaN },
    }, FETCHED)
    expect(row).toMatchObject({
      serialNumber: "W8K01206",
      hourMeter: null, hourMeterAt: null,
      odometerKm: null,
      latitude: null, longitude: null, address: null, locationAt: null,
      fuelLevelPct: null, fuelLevelAt: "2026-12-03T13:54:16.000Z",
      lifetimeFuelLiters: null, batteryVolts: null,
      fetchedAt: FETCHED,
    })
  })

  it("conserva un cero real y mapea cada medición con su hora", () => {
    const summary: VisionLinkAssetSummary = {
      equipmentHeader: { make: "cat", model: "320-07GC", serialNumber: " dkj30153 ", equipmentId: "GR-10 CH" },
      subscription: "Performance", assetStatus: "Asset Off", deviceStatus: "Reporting", deviceInfo: { deviceType: "PLE683" },
      hourMeter: { value: 18752.3025, lastReportedTime: "2026-12-03T13:54:16.000Z" },
      lastKnownLocation: { latitude: -37.23961, longitude: -71.97176, address: "N-965, Tucapel", lastReportedTimeUtc: "2026-12-03T13:50:00.000Z" },
      lastKnownFuelLevelPercent: { value: 0, lastReportedTime: "2026-12-03T13:54:16.000Z" },
      lifetimeFuelLiters: { value: 115044.7612 },
      batteryVoltageVolts: { value: 25.5 },
    }
    expect(summaryToRow(summary, FETCHED)).toMatchObject({
      serialNumber: "DKJ30153", make: "CAT", equipmentName: "GR-10 CH", model: "320-07GC",
      subscription: "Performance", assetStatus: "Asset Off", deviceStatus: "Reporting", deviceType: "PLE683",
      hourMeter: 18752.3025, hourMeterAt: "2026-12-03T13:54:16.000Z",
      latitude: -37.23961, address: "N-965, Tucapel", locationAt: "2026-12-03T13:50:00.000Z",
      fuelLevelPct: 0,
      lifetimeFuelLiters: 115044.7612, batteryVolts: 25.5,
    })
  })

  it("devuelve null sin número de serie", () => {
    expect(summaryToRow({ equipmentHeader: { make: "CAT" } }, FETCHED)).toBeNull()
  })
})

describe("etiquetas", () => {
  it("severityLabel traduce las tres gravedades y respeta cualquier otra", () => {
    expect(severityLabel("High")).toBe("Alta")
    expect(severityLabel("Medium")).toBe("Media")
    expect(severityLabel("Low")).toBe("Baja")
    expect(severityLabel("Crítica")).toBe("Crítica")
    expect(severityLabel(null)).toBe("Sin dato")
  })

  it("faultTypeLabel traduce Event y Diagnostic", () => {
    expect(faultTypeLabel("Event")).toBe("Evento")
    expect(faultTypeLabel("Diagnostic")).toBe("Diagnóstico")
    expect(faultTypeLabel("Otro")).toBe("Otro")
  })
})

describe("isNotReporting", () => {
  const NOW = new Date("2026-12-03T15:00:00Z")
  const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()

  it("Not Reporting es sin reportar aunque la señal sea reciente", () => {
    expect(isNotReporting({ deviceStatus: "Not Reporting", hourMeterAt: daysAgo(0), locationAt: daysAgo(0) }, NOW)).toBe(true)
  })

  it("Reporting con la última señal de hace más de 3 días es sin reportar", () => {
    expect(VISIONLINK_STALE_DAYS).toBe(3)
    expect(isNotReporting({ deviceStatus: "Reporting", hourMeterAt: daysAgo(4), locationAt: daysAgo(5) }, NOW)).toBe(true)
  })

  it("Reporting con señal de hace 1 día no lo es, y manda la medición más nueva", () => {
    expect(isNotReporting({ deviceStatus: "Reporting", hourMeterAt: daysAgo(1), locationAt: null }, NOW)).toBe(false)
    expect(isNotReporting({ deviceStatus: "Reporting", hourMeterAt: daysAgo(10), locationAt: daysAgo(1) }, NOW)).toBe(false)
  })

  it("justo en el límite de 3 días todavía reporta; sin ninguna hora manda el estado de Cat", () => {
    expect(isNotReporting({ deviceStatus: "Reporting", hourMeterAt: daysAgo(3), locationAt: null }, NOW)).toBe(false)
    expect(isNotReporting({ deviceStatus: "Reporting", hourMeterAt: null, locationAt: null }, NOW)).toBe(false)
  })
})

describe("lastSignalAt", () => {
  it("toma la más reciente de las dos y devuelve null sin ninguna", () => {
    expect(lastSignalAt({ hourMeterAt: "2026-12-01T00:00:00.000Z", locationAt: "2026-12-02T00:00:00.000Z" })).toBe("2026-12-02T00:00:00.000Z")
    expect(lastSignalAt({ hourMeterAt: null, locationAt: null })).toBeNull()
  })
})

describe("snapshotStaleSince", () => {
  const NOW = new Date("2026-12-03T15:00:00Z")
  const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()

  it("la foto de más de 6 horas es vieja y devuelve su fetched_at", () => {
    expect(VISIONLINK_SNAPSHOT_STALE_HOURS).toBe(6)
    expect(snapshotStaleSince(hoursAgo(7), NOW)).toBe(hoursAgo(7))
    expect(snapshotStaleSince(new Date(hoursAgo(30)), NOW)).toBe(hoursAgo(30))
  })

  it("una foto reciente, o justo de 6 horas, no es vieja", () => {
    expect(snapshotStaleSince(hoursAgo(1), NOW)).toBeNull()
    expect(snapshotStaleSince(hoursAgo(6), NOW)).toBeNull()
  })

  it("sin fetched_at legible no se inventa antigüedad", () => {
    expect(snapshotStaleSince(null, NOW)).toBeNull()
    expect(snapshotStaleSince("no es una fecha", NOW)).toBeNull()
  })
})

describe("isNotReportingNow", () => {
  const NOW = new Date("2026-12-03T15:00:00Z")
  const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()
  const mute = { deviceStatus: "Not Reporting", hourMeterAt: hoursAgo(100), locationAt: hoursAgo(100) }

  it("con la foto vigente decide igual que isNotReporting", () => {
    expect(isNotReportingNow({ ...mute, fetchedAt: hoursAgo(1) }, NOW)).toBe(true)
    expect(isNotReportingNow({ deviceStatus: "Reporting", hourMeterAt: hoursAgo(1), locationAt: null, fetchedAt: hoursAgo(1) }, NOW)).toBe(false)
  })

  it("con la foto de más de 6 horas no afirma «sin reportar»", () => {
    expect(isNotReportingNow({ ...mute, fetchedAt: hoursAgo(7) }, NOW)).toBe(false)
  })
})
