import { describe, expect, it } from "vitest"
import { formatDate, formatDateTime } from "@/lib/utils"
import {
  renderFleetDailyReport,
  type FleetDailyReportModel,
} from "./fleet-daily-report-format"

const BASE_URL = "https://app.chome.cl"
const MAIN_SECTIONS = [
  "Cobertura",
  "Excesos de velocidad",
  "Salida de ruta habitual",
  "Ralentí VisionLink",
  "Resumen operativo",
  "Enlaces",
]
const DISCLAIMER =
  "Aviso estimado por historial GPS (30 días, 2 km, 10 min). No es geocerca ni infracción verificada."

function baseModel(): FleetDailyReportModel {
  return {
    coverage: {
      reportDay: "2026-12-15",
      activeVehicles: 10,
      onwayVehicles: 8,
      wialonVehicles: 1,
      gpsVehicles: 9,
      visionlinkVehicles: 6,
      routeEvaluatedVehicles: 7,
      syncRuns: [
        {
          provider: "OnWay",
          status: "success",
          startedAt: "2026-12-15T11:00:00.000Z",
          finishedAt: "2026-12-15T11:05:00.000Z",
          errorCode: null,
        },
        {
          provider: "VisionLink",
          status: "success",
          startedAt: "2026-12-15T11:10:00.000Z",
          finishedAt: "2026-12-15T11:12:00.000Z",
          errorCode: null,
        },
      ],
      visionlinkSyncRan: true,
    },
    speeding: {
      totalEpisodes: 5,
      totalAlerts: 9,
      previous7DayDailyAverage: 1.5,
      previous7DayCoverage: { coveredDays: 7, totalDays: 7, excludedDays: [] },
      episodes: [
        {
          startedAt: "2026-12-15T14:30:00.000Z",
          endedAt: "2026-12-15T14:40:00.000Z",
          durationMinutes: 10,
          vehicleLabel: "Camión 01",
          driverName: "Juan Pérez",
          worksiteName: "Faena Norte",
          maxSpeedKph: 92,
          speedLimitKph: 80,
          overLimitKph: 12,
          mapUrl: "https://mapas.chome.cl/1",
          title: "Exceso en ruta",
          alertCount: 3,
        },
        {
          startedAt: "2026-12-15T15:10:00.000Z",
          endedAt: "2026-12-15T15:12:00.000Z",
          durationMinutes: 2,
          vehicleLabel: "Camioneta 02",
          driverName: null,
          worksiteName: null,
          maxSpeedKph: 70,
          speedLimitKph: 60,
          overLimitKph: 10,
          mapUrl: null,
          title: "Exceso sostenido",
          alertCount: 2,
        },
      ],
      topVehicles: [
        { vehicleLabel: "Camión 01", count: 3 },
        { vehicleLabel: "Camioneta 02", count: 1 },
      ],
      topDrivers: [{ driverName: "Juan Pérez", count: 2 }],
      coveredVehicles: 8,
      totalActiveVehicles: 10,
      uncoveredVehicles: 2,
    },
    route: {
      deviations: [
        {
          vehicleLabel: "Camión 03",
          driverName: "María Soto",
          worksiteName: "Faena Norte",
          startedAt: "2026-12-15T12:00:00.000Z",
          endedAt: "2026-12-15T12:45:00.000Z",
          durationMinutes: 45,
          maxDistanceKm: 2.5,
          lastPositionUrl: "https://mapas.chome.cl/pos/3",
        },
      ],
      totalDeviations: 1,
      evaluatedVehicles: 7,
      totalActiveVehicles: 10,
      notEvaluated: [
        { vehicleLabel: "Camión 09", reason: "sin_gps" },
        { vehicleLabel: "Camión 10", reason: "sin_historial" },
        { vehicleLabel: "Camioneta 11", reason: "uso_personal" },
      ],
      parameters: { baselineDays: 30, distanceKm: 2, minMinutes: 10, minHistoryDays: 7 },
    },
    idle: {
      hasData: true,
      operatingHours: 120.5,
      idleHours: 18.4,
      idlePct: 15.2,
      vehiclesWithData: 4,
      vehiclesFetched: 6,
      totalActiveVehicles: 10,
      topVehicles: [
        { vehicleLabel: "Camión 01", idleHours: 5.5, operatingHours: 40, idlePct: 12.5 },
        { vehicleLabel: "Camioneta 02", idleHours: 2.4, operatingHours: 30, idlePct: null },
      ],
    },
    operational: {
      trips: 12,
      tripsKm: 345.6,
      alertCounts: { speeding: 5, harsh_driving: 2, pothole: 1, idle: 3 },
      fuelLiters: 234.5,
      fuelLoads: 3,
      fuelLoadsWithoutVehicle: 1,
      gpsSignalLost: [
        { vehicleLabel: "Camión 07", lastReportAt: "2026-12-13T10:00:00.000Z" },
        { vehicleLabel: "Camión 08", lastReportAt: null },
      ],
      gpsNoDevice: ["Camión 09"],
      personalUse: ["Camioneta 11"],
      onwayCoveredVehicles: 8,
      totalActiveVehicles: 10,
    },
    generatedAt: "2026-12-16T12:00:00.000Z",
  }
}

describe("renderFleetDailyReport", () => {
  it("genera asunto, HTML y texto con todas las secciones y datos base", () => {
    const model = baseModel()
    const { subject, html, text } = renderFleetDailyReport(model, BASE_URL)

    expect(subject).toBe(`Resumen diario de flota — ${formatDate("2026-12-15")}`)
    expect(subject).toBe("Resumen diario de flota — 15-12-2026")

    for (const section of MAIN_SECTIONS) {
      expect(html).toContain(section)
      expect(text).toContain(section)
    }
    expect(html).toContain(DISCLAIMER)
    expect(text).toContain(DISCLAIMER)

    // Cobertura y sincronizaciones
    expect(html).toContain("Día reportado: 15-12-2026")
    expect(html).toContain("Flota activa: 10")
    expect(html).toContain("Equipos con OnWay: 8")
    expect(html).toContain("Equipos con VisionLink: 6")
    expect(html).toContain("Equipos evaluados con GPS: 7/9")
    expect(html).toContain("exitosa")

    // Excesos de velocidad
    expect(html).toContain("Promedio 7 días: 1,5 episodios/día")
    expect(html).toContain("Alertas OnWay: 9 en 5 episodios")
    expect(html).toContain("hueco máximo de 5 min")
    expect(text).toContain("Total del día: 5 episodios de exceso")
    expect(text).toContain("Alertas OnWay: 9 alertas")
    expect(html).toContain("OnWay cubre 8 de 10 equipos activos.")
    expect(html).toContain(formatDateTime("2026-12-15T14:30:00.000Z"))
    expect(html).toContain("Camión 01")
    expect(html).toContain("Juan Pérez")
    expect(html).toContain("sin conductor vinculado")
    expect(html).toContain("sin faena")
    expect(html).toContain("Velocidad máxima 92 km/h · Límite 80 km/h")
    expect(html).toContain("Duración 10 min · 3 alertas")
    expect(html).toContain("12 km/h")
    expect(html).toContain(">11:30</time>")
    expect(html.match(/<a [^>]*>Ver mapa<\/a>/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Ver mapa de Camión 01 a las 11:30"')
    expect(text).toContain("Duración: 10 min | Velocidad máxima: 92 km/h | Límite: 80 km/h | Exceso máximo: 12 km/h | Alertas: 3")
    expect(html).toContain("y 3 episodios más")
    expect(html).toContain("Equipos con más episodios de exceso")
    expect(html).toContain("Conductores con más episodios de exceso")
    expect(html).toContain("Camión 01: 3")
    expect(html).toContain("Juan Pérez: 2")

    // Ruta habitual
    expect(html).toContain(formatDateTime("2026-12-15T12:00:00.000Z"))
    expect(html).toContain("María Soto")
    expect(html).toContain("45 min")
    expect(html).toContain("2,5 km")
    expect(html).toContain("Ver última posición")
    for (const output of [html, text]) {
      expect(output).toContain("OnWay y Wialon · 7 de 9")
      expect(output).toContain("Sin posición GPS registrada: 1")
      expect(output).not.toContain("Camión 09")
      expect(output).not.toContain("Camión 10")
    }
    expect(html).toContain("sin historial suficiente")
    expect(html).toContain("uso personal")

    // Ralentí
    expect(html).toContain("120,5 h")
    expect(html).toContain("18,4 h")
    expect(html).toContain("15,2%")
    expect(html).toContain("12,5%")
    expect(html).toContain("Equipos con telemetría VisionLink: 4 con dato, 6 consultados, de 10 activos")

    // Resumen operativo
    expect(html).toContain("Viajes OnWay: 12")
    expect(html).toContain("345,6 km")
    expect(html).toContain('aria-label="Excesos de velocidad: 5"')
    expect(html).toContain('aria-label="Conducción brusca: 2"')
    expect(html).toContain('aria-label="Baches: 1"')
    expect(html).toContain('aria-label="Motor en vacío: 3"')
    expect(html).toContain("234,5 litros")
    expect(html).toContain("Camión 07")
    expect(html).toContain("sin fecha")
    expect(html).toContain("Camioneta 11")

    // Enlaces
    expect(html).toContain('href="https://app.chome.cl/flota/monitoreo"')
    expect(html).toContain('href="https://app.chome.cl/flota/indicadores"')
    expect(text).toContain("https://app.chome.cl/flota/monitoreo")
    expect(text).toContain("https://app.chome.cl/flota/indicadores")
  })

  it("abre con los datos del día y los accesos de flota antes del detalle técnico", () => {
    const { html, text } = renderFleetDailyReport(baseModel(), BASE_URL)
    const summary = "5 episodios de exceso · 15,2% de ralentí · 1 aviso de ruta · 2 equipos sin señal GPS"
    expect(html).toContain(">GPS y ralentí</h1>")
    expect(html).toContain('scope="col"')
    expect(html).toContain("40,0 h")
    expect(html).toContain('width="12.5%"')
    expect(html).not.toMatch(/<script|@import|@font-face|<link /i)
    expect(html.match(/<img [^>]*>/g)).toEqual([expect.stringContaining('src="cid:chome-flota"')])
    for (const output of [html, text]) {
      expect(output).toContain(summary)
      expect(output.indexOf(summary)).toBeLessThan(output.indexOf("/flota/monitoreo"))
      expect(output.indexOf("/flota/indicadores")).toBeLessThan(output.indexOf("Camión 01"))
      expect(output.indexOf("Camión 01")).toBeLessThan(output.indexOf("Sincronizaciones"))
    }
  })

  it("identifica la empresa aun sin logo y conserva el contenido si se descartan los estilos adaptativos", () => {
    const model = baseModel()
    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    const name = "Servicios Industriales Chome"
    expect(text.startsWith(name)).toBe(true)
    expect(html).toMatch(/<img src="cid:chome-flota"[^>]*><\/td>\s*<td[^>]*>Servicios Industriales Chome<\/td>/)
    expect(html).toContain("max-width:1040px")
    expect(html).toContain(".report-row")
    const fallback = renderFleetDailyReport(model, BASE_URL, { showLogo: false })
    expect(fallback.html).not.toContain("<img")
    expect(fallback.text).toEqual(text)
    const body = fallback.html.replace(/<style>[\s\S]*?<\/style>/, "")
    for (const item of [name, "GPS y ralentí", ...MAIN_SECTIONS]) expect(body).toContain(item)
  })

  it("conserva los 50 episodios y sus mapas en orden, sin relegar el ralentí al final", () => {
    const model = baseModel()
    const episode = model.speeding.episodes[0]!
    model.speeding.episodes = Array.from({ length: 50 }, (_, i) => ({
      ...episode,
      vehicleLabel: `CA-${i} · TEST-00`,
      mapUrl: `https://mapas.chome.cl/eventos/${i}`,
    }))
    model.speeding.totalEpisodes = 52
    model.speeding.totalAlerts = 60
    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    const links = [...html.matchAll(/href="https:\/\/mapas\.chome\.cl\/eventos\/(\d+)"/g)]
    expect(links.map((match) => Number(match[1]))).toEqual(Array.from({ length: 50 }, (_, i) => i))
    expect(html.indexOf("CA-4 ·")).toBeLessThan(html.indexOf("Equipos con más horas de ralentí"))
    expect(html.indexOf("CA-5 ·")).toBeGreaterThan(html.indexOf("Resumen operativo"))
    expect(html).toContain("6 a 50 de 52")
    for (const output of [html, text]) expect(output).toContain("y 2 episodios más")
    expect(Buffer.byteLength(html)).toBeLessThan(100_000)
  })

  it("distingue una consulta sin lecturas de un ralentí medido de cero", () => {
    const model = baseModel()
    Object.assign(model.idle, {
      vehiclesWithData: 0, topVehicles: [], idlePct: null, idleHours: 0, operatingHours: 0,
    })
    const missing = renderFleetDailyReport(model, BASE_URL)
    for (const output of [missing.html, missing.text]) {
      expect(output).toContain("Ralentí sin dato")
      expect(output).toContain("Sin lecturas")
      expect(output).not.toContain("0,0%")
      expect(output).not.toContain("no corrió")
    }
    Object.assign(model.idle, { vehiclesWithData: 1, idlePct: 0, operatingHours: 8 })
    const zero = renderFleetDailyReport(model, BASE_URL)
    expect(zero.html).toContain("0,0% de ralentí")
    expect(zero.text).toContain("0,0% de ralentí")
    expect(zero.html).toContain("0,0 h de 8,0 h")
  })

  it("escapa HTML malicioso en nombres, títulos, URLs y labels", () => {
    const model = baseModel()
    model.speeding.episodes[0]!.driverName = "<script>alert(1)</script>"
    model.speeding.episodes[0]!.title = '<img src=x onerror="alert(2)">'
    model.speeding.episodes[0]!.mapUrl = 'https://mapas.chome.cl/?q="><script>alert(3)</script>'
    model.route.deviations[0]!.vehicleLabel = "<b>Equipo</b>"
    model.route.deviations[0]!.farthest = {
      location: "Sector <b>El Salto</b>", occurredAt: "2026-12-15T12:10:00.000Z",
      mapUrl: 'https://mapas.chome.cl/?q="><script>alert(8)</script>',
    }
    model.coverage.syncRuns[0]!.provider = "<i>Proveedor</i>"
    model.operational.gpsNoDevice = ["<script>alert(4)</script>"]
    model.operational.personalUse = ["<img src=x onerror=alert(5)>"]

    const { html } = renderFleetDailyReport(model, BASE_URL)

    expect(html).not.toContain("<script>")
    expect(html.match(/<img [^>]*>/g)).toEqual([expect.stringContaining('src="cid:chome-flota"')])
    expect(html).not.toContain("<b>Equipo</b>")
    expect(html).not.toContain("<i>Proveedor</i>")
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(2)&quot;&gt;")
    expect(html).toContain("&lt;script&gt;alert(3)&lt;/script&gt;")
    expect(html).toContain("&lt;b&gt;Equipo&lt;/b&gt;")
    expect(html).toContain("&lt;b&gt;El Salto&lt;/b&gt;")
    expect(html).toContain("&lt;script&gt;alert(8)&lt;/script&gt;")
    expect(html).toContain("&lt;i&gt;Proveedor&lt;/i&gt;")
    expect(html).toContain("&lt;img src=x onerror=alert(5)&gt;")

    const maliciousBase = 'https://app.chome.cl/?x="><script>alert(9)</script>'
    const escapedBase = renderFleetDailyReport(baseModel(), maliciousBase)
    expect(escapedBase.html).not.toContain("<script>")
    expect(escapedBase.html).toContain("&lt;script&gt;alert(9)&lt;/script&gt;")
  })

  it("con idle.hasData=false muestra 'Sin dato' y no inventa valores", () => {
    const model = baseModel()
    model.idle = {
      hasData: false,
      operatingHours: 901.2,
      idleHours: 802.3,
      idlePct: 703.4,
      vehiclesWithData: 99,
      vehiclesFetched: 88,
      totalActiveVehicles: 77,
      topVehicles: [
        { vehicleLabel: "Equipo Fantasma", idleHours: 66.6, operatingHours: 55.5, idlePct: 44.4 },
      ],
    }

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    const message = "Sin dato (no corrió la sincronización diaria de VisionLink)"

    expect(html).toContain(message)
    expect(text).toContain(message)
    for (const output of [html, text]) {
      expect(output).not.toContain("901,2")
      expect(output).not.toContain("802,3")
      expect(output).not.toContain("703,4")
      expect(output).not.toContain("Equipo Fantasma")
      expect(output).not.toContain("66,6")
      expect(output).not.toContain("Equipos con telemetría VisionLink: 99")
    }
  })

  it("no calcula ni muestra exceso numérico cuando los datos son null", () => {
    const model = baseModel()
    model.speeding.episodes = [
      {
        ...model.speeding.episodes[0]!,
        maxSpeedKph: null,
        speedLimitKph: null,
        overLimitKph: null,
      },
    ]
    model.speeding.totalEpisodes = 1
    model.speeding.totalAlerts = 1

    const missing = renderFleetDailyReport(model, BASE_URL)
    expect(missing.html).toContain("sin dato")
    expect(missing.html).toContain("—")
    expect(missing.text).toContain("Velocidad máxima: sin dato")
    expect(missing.text).toContain("Límite: sin dato")
    expect(missing.text).toContain("Exceso máximo: —")
    expect(missing.html).not.toMatch(/\d+(?:,\d+)? km\/h/)
    expect(missing.text).not.toMatch(/\d+(?:,\d+)? km\/h/)

    // Con velocidad y límite presentes pero exceso ausente, no debe calcular la diferencia.
    const modelWithDifference = baseModel()
    modelWithDifference.speeding.episodes = [
      {
        ...modelWithDifference.speeding.episodes[0]!,
        maxSpeedKph: 90,
        speedLimitKph: 80,
        overLimitKph: null,
      },
    ]
    modelWithDifference.speeding.totalEpisodes = 1
    modelWithDifference.speeding.totalAlerts = 1

    const noOverLimit = renderFleetDailyReport(modelWithDifference, BASE_URL)
    expect(noOverLimit.text).toContain("Exceso máximo: —")
    expect(noOverLimit.text).not.toContain("Exceso máximo: 10")
    expect(noOverLimit.html).not.toContain("10 km/h")
  })

  it("muestra «—» y no «0 km/h» cuando la velocidad apenas iguala el límite", () => {
    const model = baseModel()
    model.speeding.episodes = [
      {
        ...model.speeding.episodes[0]!,
        maxSpeedKph: 50,
        speedLimitKph: 50,
        overLimitKph: null,
      },
    ]
    model.speeding.totalEpisodes = 1
    model.speeding.totalAlerts = 1

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    expect(html).toContain("Velocidad máxima 50 km/h · Límite 50 km/h")
    expect(html).toContain(">—</span>")
    expect(text).toContain("Exceso máximo: —")
    expect(html).not.toMatch(/>0(?:,0)? km\/h</)
    expect(text).not.toContain("Exceso máximo: 0")
  })

  it("informa todos los episodios sin presentar la automatización como gestión humana", () => {
    const model = baseModel()
    const template = model.speeding.episodes[0]!
    model.speeding.episodes = Array.from({ length: 5 }, (_, index) => ({
      ...template,
      startedAt: `2026-12-15T1${index}:00:00.000Z`,
      endedAt: `2026-12-15T1${index}:10:00.000Z`,
    }))
    model.speeding.totalEpisodes = 5
    model.speeding.totalAlerts = 15

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    for (const output of [html, text]) {
      expect(output).toContain("5 episodios de exceso")
      expect(output.match(/92 km\/h/g)).toHaveLength(5)
      expect(output).not.toMatch(/\b(nueva|atendida|ignorada|descartada|bloqueada|new|actioned|ignored|blocked|en_revision)\b/i)
    }
    expect(text).not.toContain("Estado:")
  })

  it("avisa cuando una sincronización queda parcial o falla", () => {
    const model = baseModel()
    model.coverage.syncRuns = [
      {
        provider: "OnWay",
        status: "partial",
        startedAt: "2026-12-15T11:00:00.000Z",
        finishedAt: "2026-12-15T11:05:00.000Z",
        errorCode: "ONWAY_TIMEOUT",
      },
      {
        provider: "VisionLink",
        status: "failed",
        startedAt: "2026-12-15T11:10:00.000Z",
        finishedAt: null,
        errorCode: null,
      },
    ]

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    for (const output of [html, text]) {
      expect(output).toContain("Sincronización de OnWay con estado parcial")
      expect(output).toContain("Sincronización de VisionLink con estado fallida")
      expect(output).toContain("Avisos de sincronización")
      expect(output).toContain("Datos incompletos")
    }
    for (const output of [html, text]) {
      expect(output).toContain("ONWAY_TIMEOUT")
      expect(output.indexOf("ONWAY_TIMEOUT")).toBeGreaterThan(output.indexOf("Sincronizaciones"))
    }
  })

  it("no marca como datos incompletos una sincronización parcial por sí sola", () => {
    const model = baseModel()
    model.coverage.syncRuns = [
      {
        provider: "OnWay",
        status: "partial",
        startedAt: "2026-12-15T11:00:00.000Z",
        finishedAt: "2026-12-15T11:05:00.000Z",
        errorCode: "ONWAY_UNMATCHED",
      },
    ]

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    for (const output of [html, text]) {
      expect(output).toContain("Sincronización de OnWay con estado parcial")
      expect(output).toContain("Avisos de sincronización")
      expect(output).not.toContain("Datos incompletos")
      expect(output).not.toContain("Cobertura histórica insuficiente")
    }
  })

  it("muestra los tres estados de cobertura del promedio de 7 días", () => {
    const full = renderFleetDailyReport(baseModel(), BASE_URL)
    for (const output of [full.html, full.text]) {
      expect(output).toContain("Promedio 7 días: 1,5 episodios/día")
      expect(output).not.toContain("días con cobertura")
      expect(output).not.toContain("Días excluidos del promedio")
    }

    const partialModel = baseModel()
    partialModel.speeding.previous7DayDailyAverage = 0.8
    partialModel.speeding.previous7DayCoverage = {
      coveredDays: 5,
      totalDays: 7,
      excludedDays: ["2026-12-09", "2026-12-11"],
    }
    const partial = renderFleetDailyReport(partialModel, BASE_URL)
    for (const output of [partial.html, partial.text]) {
      expect(output).toContain("Promedio 5 días con cobertura: 0,8 episodios/día")
      expect(output).toContain("Días excluidos del promedio: 09-12-2026, 11-12-2026")
      expect(output).toContain("Datos incompletos")
      expect(output).not.toContain("Promedio 7 días:")
    }

    const noneModel = baseModel()
    noneModel.speeding.previous7DayDailyAverage = null
    noneModel.speeding.previous7DayCoverage = {
      coveredDays: 0,
      totalDays: 7,
      excludedDays: [
        "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10",
        "2026-12-11", "2026-12-12", "2026-12-13",
      ],
    }
    const none = renderFleetDailyReport(noneModel, BASE_URL)
    for (const output of [none.html, none.text]) {
      expect(output).toContain("Sin base comparable: ningún día con cobertura completa")
      expect(output).toContain("13-12-2026")
      expect(output).toContain("Sin base comparable")
      expect(output).not.toContain("Promedio 7 días:")
    }
    expect(none.html).not.toContain("NaN")
  })

  it("indica sin corridas registradas y avisa si no corrió VisionLink", () => {
    const withoutRuns = baseModel()
    withoutRuns.coverage.syncRuns = []
    withoutRuns.coverage.visionlinkSyncRan = false

    const { html, text } = renderFleetDailyReport(withoutRuns, BASE_URL)
    for (const output of [html, text]) {
      expect(output).toContain("Sin corridas registradas")
      expect(output).toContain("Datos incompletos")
      expect(output).toContain(
        "Sin dato de ralentí: no corrió la sincronización diaria de VisionLink.",
      )
    }
  })

  it("distingue la falta de posiciones de una jornada evaluada sin desvíos", () => {
    const model = baseModel()
    model.route.deviations = []
    model.route.totalDeviations = 0
    model.coverage.routeEvaluatedVehicles = model.route.evaluatedVehicles = 0
    model.route.notEvaluated = Array.from({ length: 9 }, (_, i) => ({ vehicleLabel: `inactivo-${i}`, reason: "sin_posiciones" }))
    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    for (const output of [html, text]) {
      expect(output).toContain("9 sin posiciones del día")
      expect(output).toContain("Sin recorridos evaluables")
      expect(output).not.toContain("inactivo-")
    }
  })

  it("muestra el mensaje sin avisos cuando no hay desvíos", () => {
    const model = baseModel()
    model.route.deviations = []
    model.route.totalDeviations = 0
    model.route.notEvaluated = []

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    expect(html).toContain("Sin avisos de salida de ruta habitual ayer")
    expect(text).toContain("Sin avisos de salida de ruta habitual ayer")
    expect(html).not.toContain("Ver última posición")
    expect(html).not.toContain("Equipos no evaluados")
  })

  it("usa los fallbacks de conductor, faena y enlace en desvíos", () => {
    const model = baseModel()
    model.route.deviations[0]!.driverName = null
    model.route.deviations[0]!.worksiteName = null
    model.route.deviations[0]!.lastPositionUrl = null

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    expect(html).toContain("sin vincular")
    expect(text).toContain("Conductor: sin vincular")
    expect(html).toContain("sin faena")
    expect(html).not.toContain("Ver última posición")
  })

  it("muestra el mensaje sin excesos y 'ninguno' en listas operativas vacías", () => {
    const model = baseModel()
    model.speeding.episodes = []
    model.speeding.totalEpisodes = 0
    model.speeding.totalAlerts = 0
    model.operational.gpsSignalLost = []
    model.operational.gpsNoDevice = []
    model.operational.personalUse = []

    const { html, text } = renderFleetDailyReport(model, BASE_URL)
    expect(html).toContain("Sin excesos de velocidad registrados ayer")
    expect(text).toContain("Sin excesos de velocidad registrados ayer")
    expect((html.match(/ninguno/g) ?? []).length).toBeGreaterThanOrEqual(1)
    expect((text.match(/ninguno/g) ?? []).length).toBeGreaterThanOrEqual(1)
  })

  it("la versión texto incluye las secciones principales y es texto plano", () => {
    const { text } = renderFleetDailyReport(baseModel(), BASE_URL)

    expect(text).toContain("Resumen diario de flota")
    for (const section of MAIN_SECTIONS) {
      expect(text).toContain(section)
    }
    expect(text).toContain(DISCLAIMER)
    expect(text).toContain("Camión 01")
    expect(text).toContain("sin conductor vinculado")
    expect(text).toContain("Episodios:")
    expect(text).toContain("Equipos con más episodios de exceso")
    expect(text).toContain("Conductores con más episodios de exceso")
    expect(text).toContain("https://app.chome.cl/flota/monitoreo")
    expect(text).toContain("https://app.chome.cl/flota/indicadores")
    expect(text).not.toContain("<table")
    expect(text).not.toContain("<!doctype")
    expect(text).not.toContain("<div")
  })

  it("omite del correo y de su resumen las secciones apagadas en /admin/parametros/flota", () => {
    const model = { ...baseModel(), sections: { speeding: false, route: false, coverage: false } }
    const { html, text } = renderFleetDailyReport(model, BASE_URL)

    // «Excesos de velocidad» sigue como fila de «Alertas por tipo» del resumen operativo,
    // que está encendido: se busca lo propio de la sección.
    expect(html).not.toMatch(/>Excesos de velocidad<\/h2>/)
    expect(text).not.toMatch(/^Excesos de velocidad$/m)
    for (const part of [html, text]) {
      expect(part).not.toContain("Equipos con más episodios de exceso")
      expect(part).not.toContain("hueco máximo")
      expect(part).not.toContain("Salida de ruta habitual")
      expect(part).not.toContain("Sincronizaciones")
      expect(part).not.toMatch(/episodios? de exceso/)
      expect(part).not.toMatch(/avisos? de ruta/)
      // Lo encendido sigue: ralentí, señal GPS y resumen operativo.
      expect(part).toContain("Ralentí VisionLink")
      expect(part).toContain("Resumen operativo")
      expect(part).toMatch(/sin señal GPS/)
    }
  })

  it("con todas las secciones apagadas salvo una, el correo no deja bloques vacíos ni cifras huérfanas", () => {
    const model = {
      ...baseModel(),
      sections: { speeding: false, route: false, idle: false, gps: false, operational: false, coverage: true },
    }
    const { html, text } = renderFleetDailyReport(model, BASE_URL)

    expect(html).toContain("Cobertura")
    expect(html).not.toContain(`class="report-operations"`)
    expect(html).not.toContain("Ralentí de la flota")
    expect(html).not.toContain("Ralentí VisionLink")
    expect(text).not.toContain("Resumen operativo")
    expect(text).not.toContain("Equipos sin señal GPS")
  })

  it("nombra las horas sin señal y la separación de episodios configuradas", () => {
    const model = { ...baseModel(), gpsSilentHours: 12, speedingGapMinutes: 8 }
    const { html, text } = renderFleetDailyReport(model, BASE_URL)

    expect(text).toContain("Equipos sin señal GPS (>12 h):")
    expect(html).toContain("&gt;12 h o sin fecha")
    for (const part of [html, text]) {
      expect(part).toContain("hueco máximo de 8 min entre alertas del mismo equipo")
      expect(part).not.toContain("24 h")
    }
  })
})
