import type { IdleMetrics, IdleSite } from "@/lib/fleet/shifts/idle-report"
import { SPEEDING_EPISODE_GAP_MINUTES } from "@/lib/fleet/speeding-episodes"
import type { FleetReportSectionKey } from "@/lib/settings/fleet-report"
import { escapeHtml, formatDate, formatDateTime } from "@/lib/utils"

export interface FleetDailyReportCoverage {
  reportDay: string // YYYY-MM-DD
  activeVehicles: number
  onwayVehicles: number
  wialonVehicles: number
  gpsVehicles: number
  visionlinkVehicles: number
  routeEvaluatedVehicles: number
  syncRuns: Array<{
    provider: string
    status: string // running|success|partial|failed
    startedAt: string
    finishedAt: string | null
    errorCode: string | null
  }>
  visionlinkSyncRan: boolean
}

export interface FleetDailyReportSpeedingEpisode {
  vehicleLabel: string
  driverName: string | null
  worksiteName: string | null
  startedAt: string
  endedAt: string
  durationMinutes: number
  maxSpeedKph: number | null
  speedLimitKph: number | null
  overLimitKph: number | null
  mapUrl: string | null
  title: string
  alertCount: number
}

export interface FleetDailyReportPrevious7DayCoverage {
  coveredDays: number
  totalDays: number
  /** Días civiles chilenos excluidos, en formato YYYY-MM-DD. */
  excludedDays: string[]
}

export interface FleetDailyReportSpeeding {
  totalEpisodes: number
  totalAlerts: number
  previous7DayDailyAverage: number | null
  previous7DayCoverage: FleetDailyReportPrevious7DayCoverage
  episodes: FleetDailyReportSpeedingEpisode[]
  topVehicles: Array<{ vehicleLabel: string; count: number }>
  topDrivers: Array<{ driverName: string; count: number }>
  coveredVehicles: number
  totalActiveVehicles: number
  uncoveredVehicles: number
}

export interface FleetDailyReportRouteDeviation {
  vehicleLabel: string
  driverName: string | null
  worksiteName: string | null
  startedAt: string
  endedAt: string
  durationMinutes: number
  maxDistanceKm: number
  farthest?: { location: string; occurredAt: string; mapUrl: string | null }
  lastPositionUrl: string | null
}

export interface FleetDailyReportRouteSection {
  deviations: FleetDailyReportRouteDeviation[]
  totalDeviations: number
  evaluatedVehicles: number
  totalActiveVehicles: number
  notEvaluated: Array<{ vehicleLabel: string; reason: "sin_gps" | "sin_posiciones" | "sin_historial" | "uso_personal" }>
  parameters: { baselineDays: number; distanceKm: number; minMinutes: number; minHistoryDays: number }
}

export interface FleetDailyReportIdleVehicle {
  vehicleLabel: string
  idleHours: number
  operatingHours: number
  idlePct: number | null
}

export interface FleetDailyReportIdle {
  detail?: { target: number; sites: IdleSite[] }
  hasData: boolean
  operatingHours: number | null
  idleHours: number | null
  idlePct: number | null
  vehiclesWithData: number
  vehiclesFetched: number
  totalActiveVehicles: number
  topVehicles: FleetDailyReportIdleVehicle[]
}

export interface FleetDailyReportOperational {
  trips: number
  tripsKm: number
  alertCounts: { speeding: number; harsh_driving: number; pothole: number; idle: number }
  fuelLiters: number
  fuelLoads: number
  fuelLoadsWithoutVehicle: number
  gpsSignalLost: Array<{ vehicleLabel: string; lastReportAt: string | null }>
  gpsNoDevice: string[]
  personalUse: string[]
  onwayCoveredVehicles: number
  totalActiveVehicles: number
}

export interface FleetDailyReportModel {
  coverage: FleetDailyReportCoverage
  speeding: FleetDailyReportSpeeding
  route: FleetDailyReportRouteSection
  idle: FleetDailyReportIdle
  operational: FleetDailyReportOperational
  /**
   * Secciones que lleva el correo (`/admin/parametros/flota`). Una clave
   * ausente cuenta como encendida: un modelo armado sin ajustes sale completo.
   */
  sections?: Partial<Record<FleetReportSectionKey, boolean>>
  /** Horas sin reportar desde las que un equipo cuenta como sin señal GPS. */
  gpsSilentHours?: number
  /** Minutos máximos entre alertas del mismo episodio de velocidad. */
  speedingGapMinutes?: number
  generatedAt: string
}

const DEFAULT_GPS_SILENT_HOURS = 24

function shows(model: FleetDailyReportModel, section: FleetReportSectionKey): boolean {
  return model.sections?.[section] !== false
}

function silentHours(model: FleetDailyReportModel): number {
  return model.gpsSilentHours ?? DEFAULT_GPS_SILENT_HOURS
}

const INT_FORMAT = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 })
const DECIMAL_FORMAT = new Intl.NumberFormat("es-CL", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
const FLEX_FORMAT = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 })

function fmtInt(value: number): string {
  return Number.isFinite(value) ? INT_FORMAT.format(value) : "sin dato"
}

/** Un decimal fijo para distancias, combustible, horas y porcentajes. */
function fmtDec(value: number): string {
  return Number.isFinite(value) ? DECIMAL_FORMAT.format(value) : "sin dato"
}

/** Hasta un decimal para velocidades, duración y kilómetros. */
function fmtNum(value: number): string {
  return Number.isFinite(value) ? FLEX_FORMAT.format(value) : "sin dato"
}

function fmtHours(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value) ? `${fmtDec(value)} h` : "sin dato"
}

function fmtPct(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value) ? `${fmtDec(value)}%` : "sin dato"
}

function fmtSpeed(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value) ? `${fmtNum(value)} km/h` : "sin dato"
}

function fmtOverLimit(value: number | null): string {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? `${fmtNum(value)} km/h` : "—"
}

function fmtDistanceKm(value: number): string {
  return `${fmtDec(value)} km`
}

const SYNC_STATUS_LABELS: Record<string, string> = {
  running: "en curso",
  success: "exitosa",
  partial: "parcial",
  failed: "fallida",
}

function syncStatusLabel(status: string): string {
  return SYNC_STATUS_LABELS[status] ?? status
}

const PROVIDER_LABELS: Record<string, string> = {
  onway: "OnWay",
  wialon: "Wialon",
  visionlink: "VisionLink",
}

function providerLabel(provider: string): string {
  return PROVIDER_LABELS[provider.toLowerCase()] ?? provider
}

function routeCoverage(model: FleetDailyReportModel): string {
  const { route, coverage } = model
  const groups = Map.groupBy(route.notEvaluated, item => item.reason)
  const history = groups.get("sin_historial")?.length
  const missing = groups.get("sin_posiciones")?.length
  const personal = groups.get("uso_personal")?.length
  return [
    `OnWay y Wialon · ${fmtInt(route.evaluatedVehicles)} de ${fmtInt(coverage.gpsVehicles)} equipos con GPS evaluados`,
    history && `${fmtInt(history)} sin historial suficiente (mínimo ${route.parameters.minHistoryDays} días en la faena)`,
    missing && `${fmtInt(missing)} sin posiciones del día en la faena`,
    personal && `${fmtInt(personal)} de uso personal`,
  ].filter(Boolean).join(" · ")
}

function routeEmpty(route: FleetDailyReportRouteSection) {
  return route.evaluatedVehicles ? "Sin avisos de salida de ruta habitual ayer" : "Sin recorridos evaluables para este día"
}

function reportSubject(model: FleetDailyReportModel): string {
  return `Resumen diario de flota — ${formatDate(model.coverage.reportDay)}`
}

function coverageNotices(model: FleetDailyReportModel): {
  incomplete: string[]
  advisory: string[]
} {
  const incomplete: string[] = []
  const advisory: string[] = []
  for (const run of model.coverage.syncRuns) {
    const message = `Sincronización de ${providerLabel(run.provider)} con estado ${syncStatusLabel(run.status)}.`
    if (run.status === "failed") incomplete.push(message)
    else if (run.status === "partial") advisory.push(message)
  }
  if (shows(model, "idle") && !model.coverage.visionlinkSyncRan) {
    incomplete.push(model.idle.detail?.sites.length
      ? "Falta la sincronización diaria de VisionLink. Los turnos usan telemetría horaria independiente."
      : "Sin dato de ralentí: no corrió la sincronización diaria de VisionLink.")
  }
  const coverage = model.speeding.previous7DayCoverage
  if (shows(model, "speeding") && coverage.coveredDays < coverage.totalDays) {
    incomplete.push(
      `Cobertura histórica insuficiente: ${fmtInt(coverage.coveredDays)} de ${fmtInt(coverage.totalDays)} días previos con cobertura completa.`,
    )
  }
  return { incomplete, advisory }
}

function excludedDaysLabel(coverage: FleetDailyReportPrevious7DayCoverage): string {
  return coverage.excludedDays.map((day) => formatDate(day)).join(", ")
}

function speedingAverageHeadline(speeding: FleetDailyReportSpeeding): string {
  const { previous7DayCoverage: coverage, previous7DayDailyAverage: average } = speeding
  if (coverage.coveredDays <= 0 || average === null) return "Sin base comparable"
  if (coverage.coveredDays >= coverage.totalDays) {
    return `Promedio ${fmtInt(coverage.totalDays)} días: ${fmtDec(average)} episodios/día`
  }
  return `Promedio ${fmtInt(coverage.coveredDays)} días con cobertura: ${fmtDec(average)} episodios/día`
}

function speedingBaselineNote(speeding: FleetDailyReportSpeeding): string | null {
  const { previous7DayCoverage: coverage } = speeding
  if (coverage.coveredDays >= coverage.totalDays) return null
  const excluded = excludedDaysLabel(coverage)
  const excludedNote = excluded ? ` Días excluidos del promedio: ${excluded}.` : ""
  if (coverage.coveredDays <= 0 || speeding.previous7DayDailyAverage === null) {
    return `Sin base comparable: ningún día con cobertura completa.${excludedNote}`
  }
  return `Promedio calculado sobre ${fmtInt(coverage.coveredDays)} de ${fmtInt(coverage.totalDays)} días con cobertura.${excludedNote}`
}

function routeDisclaimer(model: FleetDailyReportModel): string {
  const { baselineDays, distanceKm, minMinutes } = model.route.parameters
  return `Aviso estimado por historial GPS (${baselineDays} días, ${distanceKm} km, ${minMinutes} min). No es geocerca ni infracción verificada.`
}

// Equivalentes de app/globals.css para correo. El contenido debe seguir siendo
// legible si el cliente descarta el bloque <style> o las fuentes de marca.
const C = {
  bg: "#f3f3f3",
  surface: "#ffffff",
  track: "#eeeeee",
  border: "#e5e5e5",
  text: "#121212",
  muted: "#515151",
  primary: "#005c3f",
  primaryTint: "#d8f5e7",
  primaryInk: "#002912",
  signalInk: "#773100",
  warningTint: "#fef4df",
  warningInk: "#683b00",
  accent: "#ffd53f",
  chartBlue: "#2d628c",
} as const

export const FLEET_REPORT_LOGO_CID = "chome-flota"
const COMPANY = "Servicios Industriales Chome"
const REPORT_WIDTH = 1040
const FONT_DISPLAY = "'Exo', 'Trebuchet MS', 'Segoe UI', sans-serif"
const FONT_SANS = "'Myriad Pro', 'Segoe UI', Arial, Helvetica, sans-serif"
const FONT_MONO = "'Geist Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"
const MONO = `font-family:${FONT_MONO};font-variant-numeric:tabular-nums;`
const LAYOUT = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
const GRID = "width:100%;table-layout:fixed;border-collapse:collapse;"
const RULE = `border-top:1px solid ${C.border};`
const LINK = `color:${C.primary};font-size:13px;font-weight:500;line-height:1.85;text-decoration:underline;text-underline-offset:2px;display:inline-block;padding:12px 0;`
const META = `font-size:13px;line-height:1.45;color:${C.muted};`
const FOLLOW = 'target="_blank" rel="noopener noreferrer"'

function sectionTitle(title: string): string {
  return `<h2 style="margin:28px 0 8px;font:600 22px/1.1 ${FONT_DISPLAY};color:${C.primaryInk};text-wrap:balance;">${escapeHtml(title)}</h2>`
}

function subtitle(title: string): string {
  return `<h3 style="margin:16px 0 4px;font:600 15px/1.4 ${FONT_DISPLAY};color:${C.text};">${escapeHtml(title)}</h3>`
}

function note(message: string): string {
  return `<p style="margin:4px 0 8px;${META}">${escapeHtml(message)}</p>`
}

function quantity(count: number, singular: string, plural: string): string {
  return `${fmtInt(count)} ${count === 1 ? singular : plural}`
}

function idlePercentage(idle: FleetDailyReportIdle): string | null {
  // Una consulta sin lecturas no equivale a 0% de ralentí.
  if (!idle.hasData || !idle.vehiclesWithData || !Number.isFinite(idle.idlePct)) return null
  return fmtPct(idle.idlePct)
}

function summaryLine(model: FleetDailyReportModel): string {
  const { speeding, idle, route, operational } = model
  const pct = idlePercentage(idle)
  const figures = [
    shows(model, "speeding") && quantity(speeding.totalEpisodes, "episodio de exceso", "episodios de exceso"),
    shows(model, "idle") && (pct ? `${pct} de ralentí` : idle.detail?.sites.length ? "Sin porcentaje global de ralentí" : "Ralentí sin dato"),
    shows(model, "route") && quantity(route.totalDeviations, "aviso de ruta", "avisos de ruta"),
    shows(model, "gps") && quantity(operational.gpsSignalLost.length, "equipo sin señal GPS", "equipos sin señal GPS"),
  ].filter((figure): figure is string => Boolean(figure))
  if (coverageNotices(model).incomplete.length) figures.unshift("Datos incompletos")
  return figures.join(" · ")
}

function headline(label: string, value: string, detail: string, second = false): string {
  const divider = second ? `border-left:1px solid ${C.primaryTint};padding-left:16px;` : ""
  return `<td valign="top" style="padding-right:8px;color:${C.surface};${divider}">
    <div style="font-size:13px;line-height:1.4;font-weight:500;">${escapeHtml(label)}</div>
    <div style="font-size:28px;margin:4px 0;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums;">${escapeHtml(value)}</div>
    <div style="font-size:12px;color:${C.primaryTint};line-height:1.4;">${escapeHtml(detail)}</div>
  </td>`
}

// La base apila los bloques en el orden de lectura. En escritorio se alinean
// en la misma fila, sin copiar contenido ni depender de grid o flex.
function columns(left: string, right: string, variant = ""): string {
  if (!left || !right) return left || right
  return `<div class="report-row${variant ? " " + variant : ""}"><div class="report-left">${left}</div><div class="report-right">${right}</div></div>`
}

function headerHtml(model: FleetDailyReportModel, day: string, showLogo: boolean): string {
  const { coverage, speeding, idle } = model
  const pct = idlePercentage(idle)
  const idleDetail = !idle.hasData
    ? "Sin sincronización"
    : idle.vehiclesWithData === 0
      ? "Sin lecturas"
      : `${fmtHours(idle.idleHours)} de ${fmtHours(idle.operatingHours)}`
  const logo = showLogo
    ? `<td width="56" valign="middle"><img src="cid:${FLEET_REPORT_LOGO_CID}" width="46" height="46" alt="" style="display:block;border:0;width:46px;height:46px;"></td>` : ""
  const heading = `<h1 class="report-title" style="margin:20px 0 4px;font:600 28px/1.1 ${FONT_DISPLAY};color:${C.surface};">GPS y ralentí</h1>
    <div class="report-subtitle" style="margin-bottom:20px;font-size:13px;color:${C.primaryTint};">Resumen diario de flota · ${quantity(coverage.activeVehicles, "equipo activo", "equipos activos")}</div>`
  const showSpeeding = shows(model, "speeding")
  const cells = [
    showSpeeding ? headline("Excesos de velocidad", fmtInt(speeding.totalEpisodes), speedingAverageHeadline(speeding)) : "",
    shows(model, "idle")
      ? headline(idle.detail?.sites.length ? "Ralentí de la flota" : "Ralentí VisionLink", pct ?? "Sin dato", idleDetail, showSpeeding)
      : "",
  ].join("")
  const figures = cells ? `<table ${LAYOUT} style="${GRID}"><tr>
    ${cells}
  </tr></table>` : ""
  return `<tr>
    <td class="content-pad" bgcolor="${C.primary}" style="padding:18px 16px 24px;color:${C.surface};border-bottom:4px solid ${C.accent};">
      <table ${LAYOUT} style="${GRID}color:${C.surface};">
        <tr>
          ${logo}
          <td class="report-brand" valign="middle" style="font:700 16px/1.2 ${FONT_DISPLAY};">${COMPANY}</td>
          <td width="86" valign="middle" align="right" style="${MONO}font-size:13px;"><time datetime="${escapeHtml(coverage.reportDay)}" title="Día reportado: ${escapeHtml(day)}">${escapeHtml(day)}</time></td>
        </tr>
      </table>
      ${columns(heading, figures, "report-head")}
    </td>
  </tr>`
}

function noticeBlock(title: string, notices: string[], background: string, color: string): string {
  if (notices.length === 0) return ""
  return `<div class="report-notice" style="padding:12px 16px;margin-top:12px;background-color:${background};color:${color};font-size:13px;">
        <strong>${escapeHtml(title)}</strong>
        ${notices.map((notice) => `<div>${escapeHtml(notice)}</div>`).join("")}
      </div>`
}

function summaryHtml(model: FleetDailyReportModel, baseUrl: string): string {
  const { route, operational } = model
  const { incomplete, advisory } = coverageNotices(model)
  const warnings = [
    noticeBlock("Datos incompletos", incomplete, C.warningTint, C.warningInk),
    noticeBlock("Avisos de sincronización", advisory, C.primaryTint, C.primaryInk),
  ].filter(Boolean).join("")
  const countCells = [
    shows(model, "route")
      ? `<td valign="top" style="padding:16px 8px 16px 0;">
          <div style="font-weight:600;">${quantity(route.totalDeviations, "aviso de ruta", "avisos de ruta")}</div>
          <div style="${META}">${quantity(route.evaluatedVehicles, "equipo evaluado", "equipos evaluados")}</div>
        </td>`
      : "",
    shows(model, "gps")
      ? `<td valign="top" style="padding:16px 0 16px ${shows(model, "route") ? 16 : 0}px;">
          <div style="font-weight:600;">${fmtInt(operational.gpsSignalLost.length)} sin señal GPS</div>
          <div style="${META}">&gt;${fmtInt(silentHours(model))} h o sin fecha</div>
        </td>`
      : "",
  ].join("")
  const counts = countCells ? `<table ${LAYOUT} style="${GRID}">
      <tr>
        ${countCells}
      </tr>
    </table>` : ""
  const links = `<div role="navigation" aria-label="Enlaces de flota">
      <table ${LAYOUT} style="${GRID}">
        <tr>
          <td width="50%" align="center" bgcolor="${C.primary}" style="border-radius:6px;">
            <a ${FOLLOW} href="${escapeHtml(baseUrl)}/flota/monitoreo" style="${LINK}display:block;color:${C.surface};text-decoration:none;">Abrir monitoreo GPS</a>
          </td>
          <td align="center">
            <a ${FOLLOW} href="${escapeHtml(baseUrl)}/flota/indicadores" style="${LINK}">Ver indicadores</a>
          </td>
        </tr>
      </table>
    </div>`
  return columns(counts, links, "report-actions") + warnings
}

// Una sola fila por episodio: el servicio puede entregar 50, cada uno con su
// propio enlace. Evitamos repetir tablas y familias tipográficas por campo.
function speedingRow(episode: FleetDailyReportSpeedingEpisode, day: string, compact: boolean): string {
  const esc = escapeHtml
  const when = formatDateTime(episode.startedAt)
  const clock = when.startsWith(`${day} `) ? when.slice(day.length + 1) : when
  const label = episode.vehicleLabel || "Equipo sin identificar"
  const over = episode.overLimitKph
  const excess = (over !== null && over > 0 ? "+" : "") + fmtOverLimit(over)
  const map = episode.mapUrl
    ? `<a ${FOLLOW} href="${esc(episode.mapUrl)}" aria-label="Ver mapa de ${esc(label)} a las ${esc(clock)}" style="${LINK}">Ver mapa</a>`
    : ""
  const maxSpeed = fmtSpeed(episode.maxSpeedKph)
  const limit = fmtSpeed(episode.speedLimitKph)
  const duration = `${fmtNum(episode.durationMinutes)} min`
  const alerts = quantity(episode.alertCount, "alerta", "alertas")
  // Los avisos genéricos de segmento repiten la medición. Conservar zonas
  // y demás referencias que aportan información adicional.
  const title = episode.speedLimitKph !== null && /ha excedido la velocidad en segmento vial, límite de [\d.,]+ km\/h\.?$/i.test(episode.title)
    ? "" : episode.title
  if (compact) {
    const context = [episode.driverName, episode.worksiteName, title].filter(Boolean).join(" · ")
    return `<tr style="${RULE}"><td style="padding:6px 4px 6px 0;"><b>${esc(label)}</b> · ${esc(clock)}${context ? " · " + esc(context) : ""}<br>Máx. ${maxSpeed} · Límite ${limit} · <b>${excess}</b> · ${esc(duration)} · ${esc(alerts)}</td><td width="68" align="right">${map}</td></tr>`
  }
  return `<tr>
    <td valign="top" style="${RULE}padding:12px 8px 12px 0;">
      <div style="font-size:15px;font-weight:600;">${esc(label)} <time title="${esc(when)}" style="font-size:13px;font-weight:400;color:${C.muted};font-variant-numeric:tabular-nums;">${esc(clock)}</time></div>
      ${esc(episode.driverName || "sin conductor vinculado")} · ${esc(episode.worksiteName || "sin faena")}
      <div style="margin:4px 0;font-variant-numeric:tabular-nums;">Velocidad máxima ${maxSpeed} · Límite ${limit}</div>
      <div style="margin:0 0 4px;font-variant-numeric:tabular-nums;">Duración ${esc(duration)} · ${esc(alerts)}</div>
      ${title ? `<div style="color:${C.muted};font-size:12px;">${esc(title)}</div>` : ""}
    </td>
    <td width="92" align="right" valign="top" style="${RULE}padding-top:12px;">
      Exceso<br><span style="font-size:17px;font-weight:600;color:${over !== null && over > 0 ? C.signalInk : C.text};">${excess}</span>${map ? "<br>" + map : ""}
    </td>
  </tr>`
}


function bar(value: number, max: number, color: string): string {
  if (!Number.isFinite(value) || !(max > 0)) return ""
  const tenths = Math.max(0, Math.min(1000, Math.round(value / max * 1000)))
  const segment = (width: number, fill: string) =>
    width > 0 ? `<td width="${width}%" bgcolor="${fill}" height="8" style="font-size:0;line-height:0;">&nbsp;</td>` : ""
  return `<table ${LAYOUT} aria-hidden="true" style="${GRID}"><tr>${segment(tenths / 10, color)}${segment((1000 - tenths) / 10, C.track)}</tr></table>`
}

type ReportRow = { label: string; value: string; amount?: number }

function dataRows(title: string, rows: ReportRow[], scale?: number): string {
  if (rows.length === 0) return note("Sin datos")
  const max = scale ?? rows.reduce((largest, row) => Math.max(largest, row.amount ?? 0), 0)
  const cells = rows.map(({ label, value, amount }) => `<tr aria-label="${escapeHtml(label)}: ${escapeHtml(value)}">
    <th scope="row" align="left" style="${RULE}padding:8px 8px 8px 0;font-weight:400;">${escapeHtml(label)}</th>
    ${amount !== undefined ? `<td width="36%" style="${RULE}">${bar(amount, max, C.primary)}</td>` : ""}
    <td width="${amount !== undefined ? "18%" : "37%"}" align="right" style="${RULE}padding:8px 0 8px 4px;${MONO}">${escapeHtml(value)}</td>
  </tr>`).join("")
  return `<table aria-label="${escapeHtml(title)}" cellpadding="0" cellspacing="0" width="100%" style="${GRID}font-size:13px;line-height:1.4;">${cells}</table>`
}

function speedingCoverage(speeding: FleetDailyReportSpeeding): string {
  return `OnWay cubre ${fmtInt(speeding.coveredVehicles)} de ${fmtInt(speeding.totalActiveVehicles)} equipos activos.`
}

// La lista completa puede ocupar decenas de pantallas. Mantener el orden
// cronológico y dejar el resto en el mismo correo, después del resumen.
const INLINE_EPISODES = 5

function speedingGrouping(speeding: FleetDailyReportSpeeding, gapMinutes: number): string {
  return `Alertas OnWay: ${fmtInt(speeding.totalAlerts)} en ${quantity(speeding.totalEpisodes, "episodio", "episodios")} (hueco máximo de ${fmtInt(gapMinutes)} min entre alertas del mismo equipo).`
}

function speedingHtml(speeding: FleetDailyReportSpeeding, day: string, gapMinutes: number) {
  const { episodes, totalEpisodes, topVehicles, topDrivers } = speeding
  const baselineNote = speedingBaselineNote(speeding)
  const head = sectionTitle("Excesos de velocidad") + `<p class="report-intro" style="margin:0 0 12px;${META}">${escapeHtml(speedingCoverage(speeding))} ${escapeHtml(speedingGrouping(speeding, gapMinutes))}</p>${baselineNote ? note(baselineNote) : ""}`
  if (!totalEpisodes) return { summary: head + note("Sin excesos de velocidad registrados ayer"), continuation: "" }

  const table = (items: FleetDailyReportSpeedingEpisode[], compact = false) =>
    `<table ${LAYOUT} style="${GRID}font-size:13px;line-height:1.45;">${items.map((episode) => speedingRow(episode, day, compact)).join("")}</table>`
  const remaining = episodes.slice(INLINE_EPISODES)
  const more = totalEpisodes - episodes.length
  const omitted = more > 0 ? note(`y ${quantity(more, "episodio", "episodios")} más`) : ""
  const range = remaining.length === 1 ? fmtInt(episodes.length) : `${INLINE_EPISODES + 1} a ${fmtInt(episodes.length)}`
  const continuation = remaining.length
    ? sectionTitle(`Excesos de velocidad · ${range} de ${fmtInt(totalEpisodes)}`) + table(remaining, true) + omitted
    : ""
  const vehicles = "Equipos con más episodios de exceso"
  const drivers = "Conductores con más episodios de exceso"
  const scale = Math.max(0, ...topVehicles.map((row) => row.count), ...topDrivers.map((row) => row.count))
  const summary = `${head}
    ${table(episodes.slice(0, INLINE_EPISODES))}
    ${continuation ? note(`El detalle continúa al final del informe (${quantity(remaining.length, "episodio", "episodios")}).`) : omitted}
    ${subtitle(vehicles)}
    ${dataRows(vehicles, topVehicles.map(({ vehicleLabel, count }) => ({
      label: vehicleLabel, value: fmtInt(count), amount: count,
    })), scale)}
    ${topDrivers.length ? subtitle(drivers) + dataRows(drivers, topDrivers.map(({ driverName, count }) => ({
      label: driverName, value: fmtInt(count), amount: count,
    })), scale) : ""}`
  return { summary, continuation }
}

const idleColor = (pct: number | null, target: number) =>
  pct === null ? C.muted : pct > target ? "#ac3228" : C.primary
const ratio = (value: number | null) => value === null ? "—" : fmtPct(value * 100)
const liters = (value: number | null, partial: boolean) => value === null ? "—" : fmtDec(value) + (partial ? "*" : "")

type IdleRow = IdleMetrics & { name: string; detail: string }

// Dos líneas por columna para conservar las medidas del informe en pantallas de 320 px.
function idleTable(title: string, label: string, detail: string, rows: IdleRow[], total: IdleRow, target: number, html: boolean) {
  if (!rows.length) return ""
  const all = [...rows, total]
  const noBreakdown = (row: IdleRow) => row.engineHours > 0 && row.idlePct === null
  if (!html) return [title, ...all.map(row =>
    `${row.name} · ${row.detail} | Motor encendido ${fmtHours(row.engineHours)} · apagado ${fmtHours(row.offHours)} | Ralentí ${noBreakdown(row) ? "sin desglose" : fmtHours(row.idleHours)} · ${ratio(row.idlePct)} | Litros en ralentí ${liters(row.liters, row.partial)} · sobre meta ${noBreakdown(row) ? "—" : liters(row.excess, row.partial)}`,
  )].join("\n")

  const pair = (first: string, second: string) =>
    `<span class="measure">${first}</span><br class="measure-break"><span class="measure" style="color:${C.muted};font-weight:400;">${second}</span>`
  const heading = (compact: string, first: string, second: string) =>
    `<span class="measure-break">${compact}</span><span class="measure-head" style="display:none;mso-hide:all;"><span class="measure">${first}</span><span class="measure">${second}</span></span>`
  const body = all.map(row => {
    const color = idleColor(row.idlePct, target)
    return `<tr style="${row === total ? "background:#edf5f1;font-weight:600;border-top:1px solid #8bb4a6;" : RULE}">
      <th scope="row" align="left" style="padding:8px 2px;">${pair(escapeHtml(row.name), escapeHtml(row.detail))}</th>
      <td>${pair(fmtDec(row.engineHours), fmtDec(row.offHours))}</td>
      <td>${pair(liters(row.liters, row.partial), noBreakdown(row) ? "—" : liters(row.excess, row.partial))}</td>
      <td>${pair(noBreakdown(row) ? "—" : fmtDec(row.idleHours), `<b style="color:${color}">${ratio(row.idlePct)}</b>`)}</td>
    </tr>`
  }).join("")
  return `<h4 style="margin:20px 0 6px;font-size:15px;">${escapeHtml(title)}</h4>
    <table class="idle-table" aria-label="${escapeHtml(title)}" width="100%" cellpadding="2" cellspacing="0" style="${GRID}text-align:right;font-size:13px;font-variant-numeric:tabular-nums;line-height:1.5;">
      <thead style="font-size:12px;color:${C.muted};"><tr>
        <th scope="col" align="left" width="30%">${heading(label + "<br>" + detail, label, detail)}</th>
        <th scope="col" align="right" width="24%">${heading("Motor (h)<br>Enc./apag.", "Encendido (h)", "Apagado (h)")}</th>
        <th scope="col" align="right" width="27%">${heading("L ralentí<br>L sobre meta", "Ralentí (L)", "Sobre meta (L)")}</th>
        <th scope="col" align="right" width="19%">${heading("Ralentí<br>Horas/%", "Ralentí (h)", "Ralentí (%)")}</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>`
}

function idleTrend(title: string, codes: string[], series: IdleSite["usage"], target: number, html: boolean) {
  const measured = series.filter(d => d.daily !== null)
  if (measured.length < 2) return ""
  const first = measured[0]!
  const last = measured.at(-1)!
  const trend = `${codes.join(", ")} · El acumulado pasó de ${ratio(first.cumulative)} el día ${first.day.slice(-2)} a ${ratio(last.cumulative)} el ${last.day.slice(-2)}.`
  if (!html) return [title, trend, ...series.map(d =>
    `Día ${d.day.slice(-2)} · ${d.stopped ? "Sin uso" : ratio(d.daily)} · Acumulado ${ratio(d.cumulative)}`,
  )].join("\n")

  // Las barras son HTML local. Los valores del día y del acumulado siguen legibles sin color o imágenes.
  const weeks: string[] = []
  for (let i = 0; i < series.length; i += 7) {
    const week = series.slice(i, i + 7)
    const cells = (render: (d: typeof first) => string) =>
      week.map(render).join("") + "<td></td>".repeat(7 - week.length)
    weeks.push(`<tr style="color:${C.muted};"><th align="left" scope="row" width="44" style="padding-top:8px;">Día</th>${cells(d => `<th scope="col">${d.day.slice(-2)}</th>`)}</tr>
      <tr class="trend-bars" valign="bottom"><th align="left" scope="row">%</th>${cells(d => {
        if (d.daily === null) return `<td>${d.stopped ? "s/u" : "—"}</td>`
        const color = idleColor(d.daily, target)
        const height = Math.round(d.daily * 80)
        return `<td><b style="color:${color}">${fmtInt(d.daily * 100)}</b><div style="margin:2px 12% 0;height:${height}px;background:${color};font-size:0;line-height:0;">&nbsp;</div></td>`
      })}</tr>
      <tr style="background:#f3f3f3;"><th align="left" scope="row">Acum.</th>${cells(d =>
        `<td>${d.cumulative === null ? "—" : fmtNum(d.cumulative * 100)}</td>`)}</tr>`)
  }
  return `<h4 style="margin:20px 0 0;font-size:15px;">${escapeHtml(title)}</h4>${note(trend)}
    <table width="100%" aria-label="${escapeHtml(title)} en porcentaje" cellpadding="1" cellspacing="0" style="${GRID}text-align:center;font-size:12px;font-variant-numeric:tabular-nums;line-height:1.6;">
    ${weeks.map(week => `<tbody>${week}</tbody>`).join("")}</table>`
}

function shiftReview(day: string, baseUrl: string) {
  return { link: `${baseUrl}/flota/turnos?dia=${day}`, review: `Revisar turnos del ${formatDate(day)}` }
}

function idleDetail(detail: NonNullable<FleetDailyReportIdle["detail"]>, day: string, baseUrl: string, html: boolean) {
  const { target, sites } = detail
  const targetLabel = `Meta ${fmtNum(target * 100)}%`
  const { link, review } = shiftReview(day, baseUrl)
  const line = (message: string) => html ? note(message) : message
  const period = `Del 01 al ${formatDate(day)}`
  const result = html ? [] : [`${review} · ${link}`]
  for (const site of sites) {
    const { shifts, shiftTotal, operators, equipment, gaps, excluded, excludedMonth } = site
    const title = `${site.name} · ${targetLabel}`
    result.push(html ? `<h3 style="margin:12px 0;padding-top:12px;border-top:2px solid ${C.primary};font:600 18px/1.3 ${FONT_DISPLAY};color:${C.primaryInk};">${escapeHtml(title)}</h3>` : title)
    const measure = (name: string, pct: number | null, context: string) => {
      const status = pct === null ? "Sin dato" : pct > target ? "Sobre meta" : "En meta"
      if (!html) return `${name} · ${ratio(pct)} · ${status} · ${context}`
      return `<td valign="top" style="padding-right:8px;">
        <b>${name}</b>
        <div style="color:${idleColor(pct, target)};font-weight:600;margin:4px 0;"><span style="font-size:25px;line-height:1.2;">${ratio(pct)}</span><br>${status}</div>
        <div style="${META}">${escapeHtml(context)}</div></td>`
    }
    const codes = [...new Set(shifts.map(s => s.code))]
    const shiftBase = shifts.length ? `${site.inTarget} de ${quantity(shifts.length, "turno", "turnos")} en meta · ${codes.join(", ")}`
      : site.excluded.length ? "Sin turnos con medición válida" : "Sin turnos registrados"
    const dayBase = site.dailyCodes.length ? `${fmtHours(site.operatingHours)} de motor · ${site.dailyCodes.join(", ")}` : "Sin horas de motor con dato diario"
    const performance = measure("Turnos del día", shiftTotal.idlePct, shiftBase)
    const utilization = measure("Total faena", site.dailyPct, dayBase)
    const figures = html ? `<table ${LAYOUT} style="${GRID}font-size:14px;"><tr>${performance}${utilization}</tr></table>` : `${performance}\n${utilization}`
    let warning = ""
    if (gaps.length) {
      const msg = gaps.map(g => `${g.code} · ${fmtHours(g.hours)} de motor sin turno (${g.ranges})`).join(" / ")
      const why = "Revisa los turnos de esas horas. El cálculo por operador queda incompleto hasta que se registren."
      warning = html ? `<div style="margin:12px 0;padding:12px;border-left:4px solid #ab5600;background:${C.warningTint};color:${C.warningInk};font-size:14px;"><strong>${escapeHtml(msg)}</strong><br>${why}</div>` : `${msg}\n${why}`
    }
    const notices = [warning]
    if (excluded.length) notices.push(line("Turnos fuera del cálculo diario · " +
      excluded.map(s => `${s.code} ${s.shift} · ${s.operator} (${s.reason})`).join(" / ")))
    if (excludedMonth.length) notices.push(line("Turnos fuera del cálculo mensual · " +
      excludedMonth.map(s => `${s.reason} · ${s.count} (${s.codes.join(", ")})`).join(" / ")))
    const notes = notices.filter(Boolean).join("\n")
    result.push(html ? columns(figures, notes, "report-gap") : [figures, notes].filter(Boolean).join("\n"))
    if (shifts.length) result.push(idleTable("Detalle del día por turno", "Operador", "Equipo · turno",
      shifts.map(s => ({ ...s, detail: `${s.code} · ${s.window}` })),
      { ...shiftTotal, name: "Total del día", detail: quantity(shifts.length, "turno", "turnos") }, target, html))
    if (operators.length || equipment.length) {
      const monthly = `Acumulado del mes · ${period}`
      result.push(html ? subtitle(monthly) : monthly)
    }
    const count = operators.reduce((n, row) => n + row.count, 0)
    result.push(idleTable("Por operador", "Operador", "Turnos",
      operators.map(row => ({ ...row, detail: quantity(row.count, "turno", "turnos") })),
      { ...site.operatorTotal, name: "Total", detail: quantity(count, "turno", "turnos") }, target, html))
    const stopped = (n: number) => n ? quantity(n, "día fuera de servicio", "días fuera de servicio") : "0 días"
    result.push(idleTable("Por equipo · día calendario", "Equipo", "Fuera de servicio",
      equipment.map(row => ({ ...row, detail: stopped(row.stopped) })),
      { ...site.equipmentTotal, name: "Total", detail: quantity(equipment.length, "equipo", "equipos") }, target, html))
    const unclassified = equipment.filter(row => row.engineHours > 0 && row.idlePct === null).map(row => row.name)
    if (unclassified.length) result.push(line(`${unclassified.join(", ")} · Motor encendido sin desglose horario. Se incluyen los litros diarios disponibles. Las horas de ralentí, el porcentaje y los litros sobre meta del total consideran solo los equipos con desglose.`))
    if ([shiftTotal, site.operatorTotal, site.equipmentTotal].some(row => row.partial)) {
      const missing = site.missingFuel.length ? ` Falta el dato de combustible de ${site.missingFuel.join(", ")}.` : ""
      result.push(line(`* Litros parciales.${missing} «—» indica que no hay medición.`))
    }
    const charts = [
      idleTrend("Ralentí diario · equipos con telemetría horaria", equipment.filter(row => row.idlePct !== null).map(row => row.name), site.hourly, target, html),
      idleTrend("Ralentí diario · total faena", site.usageCodes, site.usage, target, html),
    ].filter(Boolean)
    if (charts.length) {
      result.push(line(`Barras por día calendario y acumulado del mes en %. ${targetLabel}. «s/u» indica días sin uso y «—» falta de datos.`),
        html ? columns(charts[0]!, charts[1] ?? "", "report-charts") : charts.join("\n"))
    }
  }
  result.push(line("Por turno, el porcentaje es ralentí ÷ (ralentí + trabajo). El turno de noche cuenta en la fecha de inicio. El total de la faena usa el ralentí sobre las horas de funcionamiento del día calendario según VisionLink."))
  if (sites.some(s => s.operators.length || s.equipment.length)) {
    result.push(line("VisionLink entrega litros por equipo y día. Los litros por turno se estiman en proporción al tiempo en ralentí. Los litros sobre meta estiman el consumo que se evitaría al cumplir la meta con las mismas horas de trabajo."))
  }
  return result.filter(Boolean).join("\n")
}

function idleHtml(idle: FleetDailyReportIdle, day: string, baseUrl: string): string {
  const heading = sectionTitle("Ralentí VisionLink")
  if (!idle.hasData && !idle.detail?.sites.length) return heading + note("Sin dato (no corrió la sincronización diaria de VisionLink)")

  const coverage = `Equipos con telemetría VisionLink: ${fmtInt(idle.vehiclesWithData)} con dato, ${fmtInt(idle.vehiclesFetched)} consultados, de ${fmtInt(idle.totalActiveVehicles)} activos`
  if (idle.detail?.sites.length) {
    const { link, review } = shiftReview(day, baseUrl)
    const action = `<a ${FOLLOW} href="${escapeHtml(link)}" style="${LINK}">${review}</a>`
    return columns(heading + note(coverage), action, "report-review") + idleDetail(idle.detail, day, baseUrl, true)
  }
  if (idle.vehiclesWithData === 0 || !idle.topVehicles.length) return heading + note(coverage) + note("Sin detalle por equipo")

  // Las filas se ordenan por horas. Cada barra muestra la proporción sobre
  // las horas de motor del equipo, siempre en la misma escala de 0 a 100.
  const rows = idle.topVehicles.map((vehicle) => `<tr>
    <th scope="row" align="left" style="${RULE}padding:12px 8px 12px 0;font-weight:500;">${escapeHtml(vehicle.vehicleLabel)}</th>
    <td align="right" style="${RULE}${MONO}padding:8px 0;">
      ${fmtHours(vehicle.idleHours)}
      <div style="font-size:12px;color:${C.muted};">de ${fmtHours(vehicle.operatingHours)}</div>
    </td>
    <td align="right" style="${RULE}padding:8px 0 8px 12px;">
      <div style="${MONO}margin-bottom:4px;">${fmtPct(vehicle.idlePct)}</div>
      ${vehicle.idlePct !== null && vehicle.idlePct <= 100 && vehicle.idlePct >= 0 ? bar(vehicle.idlePct, 100, C.chartBlue) : ""}
    </td>
  </tr>`).join("")
  return `${heading}
    ${note(coverage)}
    ${subtitle("Equipos con más horas de ralentí")}
    <table width="100%" cellpadding="0" cellspacing="0" aria-label="Horas de ralentí y de funcionamiento por equipo" style="${GRID}font-size:13px;line-height:1.4;">
      <thead><tr style="font-size:12px;color:${C.muted};">
        <th scope="col" align="left" style="padding:4px 0;font-weight:500;">Equipo</th>
        <th scope="col" align="right" width="30%" style="font-weight:500;">Ralentí / motor</th>
        <th scope="col" align="right" width="30%" style="font-weight:500;">% ralentí</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`
}

function labels(items: string[]): string {
  return note(items.length ? items.join(" · ") : "ninguno")
}

function routeHtml(model: FleetDailyReportModel): string {
  const { route } = model
  const esc = escapeHtml
  const details = route.deviations.map((item) => {
    const peak = item.farthest
    const location = peak ? `<div style="margin-top:8px;font-size:16px;font-weight:600;color:${C.primaryInk};">${esc(peak.location)}</div>
      <div style="${META}">Punto más alejado · ${esc(formatDateTime(peak.occurredAt))}</div>` : ""
    const map = peak?.mapUrl
      ? `<a ${FOLLOW} href="${esc(peak.mapUrl)}" aria-label="Ver desvío de ${esc(item.vehicleLabel)} en el mapa" style="${LINK}margin-right:16px;">Ver desvío en el mapa</a>`
      : ""
    const link = item.lastPositionUrl && item.lastPositionUrl !== peak?.mapUrl
      ? `<a ${FOLLOW} href="${esc(item.lastPositionUrl)}" aria-label="Ver última posición de ${esc(item.vehicleLabel)}" style="${LINK}">Ver última posición</a>`
      : ""
    return `<div style="${RULE}padding-top:12px;font-size:13px;line-height:1.55;">
      <strong style="font-size:15px;font-weight:600;">${esc(item.vehicleLabel)}</strong> · ${esc(item.driverName || "sin vincular")} · ${esc(item.worksiteName || "sin faena")}
      ${location}
      <div style="margin:4px 0;">${fmtNum(item.durationMinutes)} min · Hasta ${fmtDistanceKm(item.maxDistanceKm)} del recorrido habitual</div>
      <div style="${META}">Inicio ${esc(formatDateTime(item.startedAt))} · Fin ${esc(formatDateTime(item.endedAt))}</div>
      ${map}${link}
    </div>`
  }).join("")
  return `${sectionTitle("Salida de ruta habitual")}
    <p class="report-intro" style="margin:0 0 12px;${META}">${esc(routeDisclaimer(model))}</p>
    ${note(routeCoverage(model))}
    ${details || note(routeEmpty(route))}
    ${route.deviations.some(item => item.farthest) ? note("Referencia aproximada del punto GPS más alejado. Localidades de GeoNames (CC BY 4.0).") : ""}`
}

function operationalHtml(model: FleetDailyReportModel): string {
  const { operational: op } = model
  const alerts = "Alertas OnWay por tipo"
  const lost = "Equipos sin señal GPS"
  const { speeding, harsh_driving: harsh, pothole, idle } = op.alertCounts
  const counts = [
    { label: "Excesos de velocidad", amount: speeding },
    { label: "Conducción brusca", amount: harsh },
    { label: "Baches", amount: pothole },
    { label: "Motor en vacío", amount: idle },
  ]
  const devices = `${sectionTitle(lost)}
    ${op.gpsSignalLost.length
      ? note(`Último reporte hace más de ${fmtInt(silentHours(model))} h o sin fecha registrada.`) +
        dataRows("Último reporte GPS", op.gpsSignalLost.map((item) => ({
          label: item.vehicleLabel,
          value: item.lastReportAt ? formatDateTime(item.lastReportAt) : "sin fecha",
        })))
      : note("ninguno")}
    ${op.personalUse.length ? subtitle("Equipos de uso personal") + labels(op.personalUse) : ""}`
  const activity = `${sectionTitle("Resumen operativo")}
    ${dataRows("Actividad y combustible", [
      { label: "Viajes OnWay", value: fmtInt(op.trips) },
      { label: "Distancia recorrida", value: `${fmtNum(op.tripsKm)} km` },
      { label: "Combustible", value: `${fmtDec(op.fuelLiters)} litros` },
      { label: "Cargas vigentes", value: fmtInt(op.fuelLoads) },
      { label: "Cargas sin vehículo asignado", value: fmtInt(op.fuelLoadsWithoutVehicle) },
    ])}`
  const alertTotals = sectionTitle(alerts) + dataRows(alerts, counts.map(row => ({ ...row, value: fmtInt(row.amount) })))
  const cells = [
    shows(model, "gps") ? `<div>${devices}</div>` : "",
    shows(model, "operational") ? `<div class="report-activity">${activity}</div><div>${alertTotals}</div>` : "",
  ].join("")
  return cells ? `<div class="report-operations">${cells}</div>` : ""
}

function coverageHtml(coverage: FleetDailyReportCoverage): string {
  const { syncRuns, activeVehicles, onwayVehicles, visionlinkVehicles, routeEvaluatedVehicles } = coverage
  const runs = syncRuns.map((run) => {
    const issue = run.status === "failed" || run.status === "partial"
    const finish = run.finishedAt ? formatDateTime(run.finishedAt) : "—"
    return `<div style="${RULE}padding:8px 0;font-size:13px;line-height:1.45;">
      <strong style="font-weight:600;">${escapeHtml(providerLabel(run.provider))}</strong>
      <span style="color:${issue ? C.warningInk : C.muted};"> · ${escapeHtml(syncStatusLabel(run.status))}</span>
      <div>Inicio ${escapeHtml(formatDateTime(run.startedAt))} · Fin ${escapeHtml(finish)}</div>
      ${run.errorCode ? `<div style="${MONO}font-size:12px;">Código técnico: ${escapeHtml(run.errorCode)}</div>` : ""}
    </div>`
  }).join("")
  const totals = `${sectionTitle("Cobertura")}
    ${note(`Flota activa: ${quantity(activeVehicles, "equipo", "equipos")}`)}
    ${dataRows("Cobertura de la flota activa", [
      { label: "Equipos con OnWay", value: `${fmtInt(onwayVehicles)}/${fmtInt(activeVehicles)}` },
      { label: "Equipos con VisionLink", value: `${fmtInt(visionlinkVehicles)}/${fmtInt(activeVehicles)}` },
      { label: "Equipos con Wialon", value: fmtInt(coverage.wialonVehicles) },
      { label: "Sin posición GPS registrada", value: fmtInt(activeVehicles - coverage.gpsVehicles) },
      { label: "Equipos evaluados con GPS", value: `${fmtInt(routeEvaluatedVehicles)}/${fmtInt(coverage.gpsVehicles)}` },
    ])}`
  return columns(totals, sectionTitle("Sincronizaciones") + (runs || note("Sin corridas registradas")))
}

function renderHtml(model: FleetDailyReportModel, baseUrl: string, showLogo: boolean): string {
  const { coverage, speeding, idle } = model
  const day = formatDate(coverage.reportDay)
  const gapMinutes = model.speedingGapMinutes ?? SPEEDING_EPISODE_GAP_MINUTES
  const { summary, continuation } = shows(model, "speeding")
    ? speedingHtml(speeding, day, gapMinutes)
    : { summary: "", continuation: "" }
  return `<!doctype html>
<html lang="es-CL">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <title>${escapeHtml(reportSubject(model))}</title>
  <style>
    @media (min-width:640px) {
      .email-wrap { padding:24px 0 !important; }
      .content-pad { padding-left:32px !important; padding-right:32px !important; }
    }
    @media screen and (min-width:800px) {
      .report-row { display:table !important; table-layout:fixed; width:100%; }
      .report-left, .report-right { display:table-cell !important; width:50%; vertical-align:top; }
      .report-left { padding-right:20px; }
      .report-right { padding-left:20px; }
      .report-head { margin-top:18px; }
      .report-head .report-left, .report-actions .report-right, .report-gap .report-right { vertical-align:middle; }
      .report-brand { font-size:20px !important; }
      .report-title { margin:0 0 6px !important; font-size:34px !important; }
      .report-subtitle { margin:0 !important; font-size:15px !important; }
      .report-notice { margin-top:0 !important; }
      .report-notice + .report-notice { margin-top:8px !important; }
      .report-notice div { display:inline; margin-left:12px; }
      .report-gps { border-bottom:1px solid ${C.border}; }
      .report-intro { min-height:38px; }
      .report-review .report-left { width:70%; }
      .report-review .report-right { width:30%; text-align:right; vertical-align:bottom; }
      .report-charts h4 { min-height:2.9em; }
      .report-charts p { min-height:38px; }
      .trend-bars { height:104px; }
      .idle-table { font-size:14px !important; }
      .idle-table thead { background:#f4f6f5; }
      .idle-table th, .idle-table td { padding:10px 4px !important; }
      .measure-break { display:none !important; }
      .measure-head { display:block !important; }
      .measure { display:inline-block; vertical-align:middle; width:50%; }
      .idle-table th[align="left"] .measure { box-sizing:border-box; padding-right:8px; }
    }
    @media screen and (min-width:960px) {
      .report-charts h4 { min-height:0; }
      .report-operations { display:table; table-layout:fixed; width:100%; }
      .report-operations > div { display:table-cell; width:33.33%; vertical-align:top; }
      .report-activity { padding:0 28px; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${C.bg};">
  <div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(summaryLine(model))}</div>
  <div role="main">
  <table ${LAYOUT} bgcolor="${C.bg}" style="${GRID}">
    <tr><td class="email-wrap" align="center">
      <!--[if mso]><table role="presentation" width="760" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
      <table ${LAYOUT} bgcolor="${C.surface}" style="${GRID}max-width:${REPORT_WIDTH}px;font:400 15px/1.55 ${FONT_SANS};color:${C.text};text-align:left;word-wrap:break-word;overflow-wrap:anywhere;">
        ${headerHtml(model, day, showLogo)}
        <tr>
          <td class="content-pad" style="padding:0 16px 24px;">
            ${summaryHtml(model, baseUrl)}
            ${columns(summary, shows(model, "route") ? routeHtml(model) : "", "report-gps")}
            ${shows(model, "idle") ? idleHtml(idle, coverage.reportDay, baseUrl) : ""}
            ${operationalHtml(model)}
            ${continuation}
          </td>
        </tr>
        <tr>
          <td class="content-pad" bgcolor="${C.bg}" style="${RULE}padding:0 16px 24px;">
            ${shows(model, "coverage") ? coverageHtml(coverage) : ""}
            <p style="${RULE}margin:12px 0 0;padding-top:16px;${META}">Plataforma Chome · Generado el ${escapeHtml(formatDateTime(model.generatedAt))}</p>
          </td>
        </tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
  </div>
</body>
</html>`
}

function renderText(model: FleetDailyReportModel, baseUrl: string): string {
  const { coverage: c, speeding: s, route: r, idle, operational: op } = model
  const { incomplete, advisory } = coverageNotices(model)
  const disclaimer = routeDisclaimer(model)
  const monitoreoUrl = `${baseUrl}/flota/monitoreo`
  const indicadoresUrl = `${baseUrl}/flota/indicadores`
  const lines: string[] = []

  lines.push(COMPANY, "GPS y ralentí · Resumen diario de flota")
  lines.push(`Día reportado: ${formatDate(c.reportDay)}`)
  lines.push(summaryLine(model))
  if (incomplete.length > 0) {
    lines.push("Datos incompletos:")
    for (const notice of incomplete) lines.push(`- ${notice}`)
  }
  if (advisory.length > 0) {
    lines.push("Avisos de sincronización:")
    for (const notice of advisory) lines.push(`- ${notice}`)
  }
  lines.push("")
  lines.push("Enlaces")
  lines.push(`- Monitoreo de flota: ${monitoreoUrl}`)
  lines.push(`- Indicadores de flota: ${indicadoresUrl}`)

  lines.push("")
  if (shows(model, "speeding")) {
    lines.push("Excesos de velocidad")
    lines.push(`- Total del día: ${quantity(s.totalEpisodes, "episodio de exceso", "episodios de exceso")}`)
    lines.push(`- Alertas OnWay: ${quantity(s.totalAlerts, "alerta", "alertas")}`)
    lines.push(`- ${speedingAverageHeadline(s)}`)
    const baselineNote = speedingBaselineNote(s)
    if (baselineNote) lines.push(`- ${baselineNote}`)
    lines.push(speedingCoverage(s))
    lines.push(speedingGrouping(s, model.speedingGapMinutes ?? SPEEDING_EPISODE_GAP_MINUTES))
    if (s.totalEpisodes === 0) {
      lines.push("Sin excesos de velocidad registrados ayer")
    } else {
      if (s.episodes.length > 0) {
        lines.push("Episodios:")
        for (const episode of s.episodes) {
          const map = episode.mapUrl ?? "—"
          lines.push(
            `- ${formatDateTime(episode.startedAt)} | Equipo: ${episode.vehicleLabel}${episode.title ? ` (${episode.title})` : ""} | Conductor: ${
              episode.driverName || "sin conductor vinculado"
            } | Faena: ${episode.worksiteName || "sin faena"} | Duración: ${fmtNum(episode.durationMinutes)} min | Velocidad máxima: ${
              fmtSpeed(episode.maxSpeedKph)
            } | Límite: ${fmtSpeed(episode.speedLimitKph)} | Exceso máximo: ${fmtOverLimit(episode.overLimitKph)} | Alertas: ${fmtInt(episode.alertCount)} | Mapa: ${map}`,
          )
        }
      }
      if (s.totalEpisodes > s.episodes.length) {
        lines.push(`y ${quantity(s.totalEpisodes - s.episodes.length, "episodio", "episodios")} más`)
      }
    }
    lines.push("Equipos con más episodios de exceso:")
    if (s.topVehicles.length === 0) {
      lines.push("- Sin datos")
    } else {
      for (const item of s.topVehicles) {
        lines.push(`- ${item.vehicleLabel}: ${fmtInt(item.count)}`)
      }
    }
    if (s.topDrivers.length) {
      lines.push("Conductores con más episodios de exceso:")
      for (const item of s.topDrivers) {
        lines.push(`- ${item.driverName}: ${fmtInt(item.count)}`)
      }
    }
    lines.push("")
  }

  if (shows(model, "route")) {
    lines.push("Salida de ruta habitual")
    lines.push(disclaimer)
    lines.push(
      routeCoverage(model),
      `Desvíos detectados: ${fmtInt(r.totalDeviations)}`,
    )
    if (r.deviations.length === 0) {
      lines.push(routeEmpty(r))
    } else {
      lines.push("Desvíos:")
      for (const deviation of r.deviations) {
        const peak = deviation.farthest
        if (peak) lines.push(`${deviation.vehicleLabel} · ${peak.location} · Punto más alejado el ${formatDateTime(peak.occurredAt)} ${peak.mapUrl ?? ""}`)
        const lastPosition = deviation.lastPositionUrl ?? "—"
        lines.push(
          `- Inicio: ${formatDateTime(deviation.startedAt)} | Fin: ${formatDateTime(deviation.endedAt)} | Equipo: ${deviation.vehicleLabel} | Conductor: ${
            deviation.driverName || "sin vincular"
          } | Faena: ${deviation.worksiteName || "sin faena"} | Duración: ${fmtNum(deviation.durationMinutes)} min | Distancia máxima: ${fmtDistanceKm(deviation.maxDistanceKm)} | Última posición: ${lastPosition}`,
        )
      }
    }
    if (r.deviations.some(item => item.farthest)) lines.push("Referencia aproximada del punto GPS más alejado. Localidades de GeoNames (CC BY 4.0).")
    lines.push("")
  }

  if (shows(model, "idle")) {
    lines.push("Ralentí VisionLink")
    if (idle.detail?.sites.length) {
      if (idlePercentage(idle)) lines.push(`Ralentí de la flota · ${fmtHours(idle.idleHours)} de ${fmtHours(idle.operatingHours)} · ${fmtPct(idle.idlePct)}`)
      lines.push(`Equipos con telemetría VisionLink: ${fmtInt(idle.vehiclesWithData)} con dato, ${fmtInt(idle.vehiclesFetched)} consultados, de ${fmtInt(idle.totalActiveVehicles)} activos.`)
      lines.push(idleDetail(idle.detail, c.reportDay, baseUrl, false))
    } else if (!idle.hasData) {
      lines.push("Sin dato (no corrió la sincronización diaria de VisionLink)")
    } else if (idle.vehiclesWithData === 0) {
      lines.push(`Sin lecturas de ralentí en ${quantity(idle.vehiclesFetched, "equipo consultado", "equipos consultados")}.`)
    } else {
      lines.push(`- Horas de funcionamiento: ${fmtHours(idle.operatingHours)}`)
      lines.push(`- Horas de ralentí: ${fmtHours(idle.idleHours)}`)
      lines.push(`- Porcentaje de ralentí: ${fmtPct(idle.idlePct)}`)
      lines.push("Equipos con más horas de ralentí:")
      if (idle.topVehicles.length === 0) {
        lines.push("- Sin detalle por equipo")
      } else {
        for (const vehicle of idle.topVehicles) {
          lines.push(
            `- ${vehicle.vehicleLabel}: ralentí ${fmtHours(vehicle.idleHours)} | funcionamiento ${fmtHours(vehicle.operatingHours)} | ${fmtPct(vehicle.idlePct)}`,
          )
        }
      }
      lines.push(
        `Equipos con telemetría VisionLink: ${fmtInt(idle.vehiclesWithData)} con dato, ${fmtInt(idle.vehiclesFetched)} consultados, de ${fmtInt(idle.totalActiveVehicles)} activos.`,
      )
    }
    lines.push("")
  }

  if (shows(model, "operational")) {
    lines.push("Resumen operativo")
    lines.push(`- Viajes OnWay: ${fmtInt(op.trips)}`)
    lines.push(`- Kilómetros OnWay: ${fmtNum(op.tripsKm)} km`)
    lines.push(`- Alertas — Excesos de velocidad: ${fmtInt(op.alertCounts.speeding)}`)
    lines.push(`- Alertas — Conducción brusca: ${fmtInt(op.alertCounts.harsh_driving)}`)
    lines.push(`- Alertas — Baches: ${fmtInt(op.alertCounts.pothole)}`)
    lines.push(`- Alertas — Motor en vacío: ${fmtInt(op.alertCounts.idle)}`)
    lines.push(`- Combustible: ${fmtDec(op.fuelLiters)} litros`)
    lines.push(`- Cargas de combustible: ${fmtInt(op.fuelLoads)}`)
    lines.push(`- Cargas sin vehículo asignado: ${fmtInt(op.fuelLoadsWithoutVehicle)}`)
    lines.push(
      `- Cobertura OnWay: ${fmtInt(op.onwayCoveredVehicles)} de ${fmtInt(op.totalActiveVehicles)} equipos activos`,
    )
    lines.push("")
  }
  if (shows(model, "gps")) {
    lines.push(`Equipos sin señal GPS (>${fmtInt(silentHours(model))} h):`)
    if (op.gpsSignalLost.length === 0) {
      lines.push("- ninguno")
    } else {
      for (const item of op.gpsSignalLost) {
        lines.push(
          `- ${item.vehicleLabel} — último reporte: ${item.lastReportAt ? formatDateTime(item.lastReportAt) : "sin fecha"}`,
        )
      }
    }
    if (op.personalUse.length) {
      lines.push("Uso personal ayer:")
      for (const vehicleLabel of op.personalUse) lines.push(`- ${vehicleLabel}`)
    }
    lines.push("")
  }

  if (shows(model, "coverage")) {
    lines.push("Cobertura")
    lines.push(`- Flota activa: ${fmtInt(c.activeVehicles)}`)
    lines.push(`- Equipos con OnWay: ${fmtInt(c.onwayVehicles)}`)
    lines.push(`- Equipos con VisionLink: ${fmtInt(c.visionlinkVehicles)}`)
    lines.push(`- Equipos con Wialon: ${fmtInt(c.wialonVehicles)}`)
    lines.push(`- Sin posición GPS registrada: ${fmtInt(c.activeVehicles - c.gpsVehicles)}`)
    lines.push("Sincronizaciones:")
    if (c.syncRuns.length === 0) {
      lines.push("- Sin corridas registradas")
    } else {
      for (const run of c.syncRuns) {
        const started = formatDateTime(run.startedAt)
        const finished = run.finishedAt ? formatDateTime(run.finishedAt) : "—"
        const error = run.errorCode ?? "—"
        lines.push(
          `- ${providerLabel(run.provider)}: ${syncStatusLabel(run.status)} | inicio: ${started} | fin: ${finished} | error: ${error}`,
        )
      }
    }
    lines.push("")
  }

  lines.push(`Generado el ${formatDateTime(model.generatedAt)}`)

  return lines.join("\n")
}

export function renderFleetDailyReport(
  model: FleetDailyReportModel,
  baseUrl: string,
  { showLogo = true }: { showLogo?: boolean } = {},
): { subject: string; html: string; text: string } {
  return {
    subject: reportSubject(model),
    html: renderHtml(model, baseUrl, showLogo),
    text: renderText(model, baseUrl),
  }
}
