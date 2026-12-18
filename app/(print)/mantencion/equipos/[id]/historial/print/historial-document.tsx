import type { ReactNode } from "react"
import { responsibleText, workshopText } from "@/components/mantencion/historial/history-format"
import { ACTION_TYPE_LABELS, SPECIALTY_LABELS, type ActionTypeOrUnknown, type Specialty } from "@/lib/mantencion/action-type"
import { FORMS_CUTOVER_DATE } from "@/lib/mantencion/forms-cutover"
import { clipText, formatHours, workshopDaysText } from "@/lib/mantencion/format"
import { HISTORY_SOURCE_LABELS, historyReadingText } from "@/lib/mantencion/history-view"
import type { EquipmentHistoryReport, EquipmentHistoryStats } from "@/lib/services/mantencion/equipment-history-report"
import { REPORT_TYPES } from "@/lib/services/mantencion/equipment-history-report"
import type { MaintenanceHistoryRow } from "@/lib/services/mantencion/maintenance-work"
import { formatDate, formatPercent, formatQty } from "@/lib/utils"

/**
 * Historial de mantenciones de un equipo para imprimir (A4). Dos vistas con la misma portada y las mismas cifras:
 * el resumen lista los últimos trabajos; el completo, todos con su descripción entera y los repuestos usados. Los
 * colores por tipo son los de los gráficos del Panel y nunca van solos: siempre con su rótulo.
 */

const DASH = "—"
const qty = (value: number) => formatQty(value, undefined, { maximumFractionDigits: 1 })

/** Mismo color que `ACTION_TYPE_COLORS` (los tokens de la plataforma), en hex: el PDF no depende de las variables CSS. */
export const TYPE_HEX: Record<ActionTypeOrUnknown, string> = {
  preventiva: "#005c3f",
  correctiva: "#3b6a99",
  predictiva: "#3f8a8c",
  sin_clasificar: "#8b9096",
}

/** Color del estado de la pauta en la portada. */
const STATE_TONE: Record<string, "ok" | "warn" | "bad" | "muted"> = {
  al_dia: "ok",
  proxima: "warn",
  vencida: "bad",
  sin_preventiva: "muted",
  sin_lecturas: "muted",
  sin_pauta: "muted",
  baja: "muted",
}

function TypeTag({ type }: { type: ActionTypeOrUnknown }) {
  return (
    <span className="tag">
      <span className="dot" style={{ background: TYPE_HEX[type] }} aria-hidden />
      {ACTION_TYPE_LABELS[type]}
    </span>
  )
}

function Figure({ label, value, aside, lead = false }: { label: string; value: ReactNode; aside?: ReactNode; lead?: boolean }) {
  return (
    <div className={lead ? "figure lead" : "figure"}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {aside ? <div className="aside">{aside}</div> : null}
    </div>
  )
}

/**
 * La lectura actual como el contador de un odómetro u horómetro: un dígito por casilla, los miles separados por
 * espacio y la décima (si la hay) en una casilla clara. Es el detalle propio de este documento: va sólo aquí.
 */
function Meter({ value, unit, date }: { value: number; unit: string; date: string }) {
  const tenths = Math.round(value * 10)
  const whole = Math.floor(tenths / 10)
  const tenth = tenths % 10
  const groups = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, " ").split(" ")
  return (
    <span className="meter">
      <span className="drum">
        {groups.map((group, index) => (
          <span key={index} className="group">
            {[...group].map((digit, at) => <span key={at} className="digit">{digit}</span>)}
          </span>
        ))}
        {tenth > 0 ? <span className="digit tenth">,{tenth}</span> : null}
      </span>
      <span className="unit">{unit}</span>
      <span className="when">al {formatDate(date)}</span>
    </span>
  )
}

/** Barra apilada por tipo; el ancho total es `scale` (0–1) del espacio. */
function TypeBar({ byType, total, scale = 1 }: { byType: Record<ActionTypeOrUnknown, number>; total: number; scale?: number }) {
  if (total === 0) return <div className="bar empty" />
  return (
    <div className="bar" style={{ width: `${Math.max(scale * 100, 2)}%` }} aria-hidden>
      {REPORT_TYPES.filter(({ type }) => byType[type] > 0).map(({ type }) => (
        <span key={type} style={{ width: `${(byType[type] / total) * 100}%`, background: TYPE_HEX[type] }} />
      ))}
    </div>
  )
}

function sourcesText(stats: EquipmentHistoryStats): string {
  const parts = [
    stats.bySource.historial > 0 ? `${formatQty(stats.bySource.historial)} de formularios` : null,
    stats.bySource.ot > 0 ? `${formatQty(stats.bySource.ot)} de OT` : null,
    stats.bySource.registro > 0 ? `${formatQty(stats.bySource.registro)} ${stats.bySource.registro === 1 ? "registro firmado" : "registros firmados"}` : null,
  ].filter((part): part is string => part !== null)
  return parts.join(" · ")
}

function firstLine(description: string): string {
  return description.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? ""
}

function specialtiesText(row: MaintenanceHistoryRow): string {
  return row.detail.specialties.map((key) => SPECIALTY_LABELS[key as Specialty] ?? key).join(", ")
}

/** «OT-0012», «Formulario MT-00041» o sólo el origen si no trae referencia. */
function originText(row: MaintenanceHistoryRow): string {
  if (row.source === "ot") return row.reference || HISTORY_SOURCE_LABELS.ot
  return row.reference ? `${HISTORY_SOURCE_LABELS[row.source]} ${row.reference}` : HISTORY_SOURCE_LABELS[row.source]
}

function WorkTable({ rows, full }: { rows: MaintenanceHistoryRow[]; full: boolean }) {
  return (
    <table className="works">
      <thead>
        <tr>
          <th className="c-date">Fecha</th>
          <th className="c-type">Tipo</th>
          <th>Trabajo</th>
          <th className="num c-read">Lectura</th>
          <th className="c-exec">Taller o ejecutor</th>
          <th className="num c-days">Días taller</th>
          {full ? <th className="num c-hh">HH</th> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const description = full ? row.detail.description.trim() : clipText(firstLine(row.detail.description), 150)
          const specialties = full ? specialtiesText(row) : ""
          const responsible = responsibleText(row)
          // «Mismo día» en vez de «0 días», como la ficha; mientras sigue en taller, «3 días · sigue en taller».
          const workshop = row.inWorkshop || row.workshopDays === null ? workshopText(row) : workshopDaysText(row.workshopDays, { exited: true })
          return (
            <tr key={row.id}>
              <td className="c-date nw">
                {formatDate(row.date)}
                <div className="sub">{originText(row)}</div>
              </td>
              <td className="c-type"><TypeTag type={row.actionType} /></td>
              <td>
                <div className={full ? "desc pre" : "desc"}>{description || <span className="muted">Sin descripción</span>}</div>
                {full && (specialties || row.worksiteName) ? (
                  <div className="sub">{[row.worksiteName, specialties].filter(Boolean).join(" · ")}</div>
                ) : null}
              </td>
              <td className="num c-read nw">{historyReadingText(row.detail) ?? DASH}</td>
              <td className="c-exec">{responsible}</td>
              <td className="num c-days">{workshop}</td>
              {full ? <td className="num c-hh nw">{row.laborHours !== null ? formatHours(row.laborHours) : DASH}</td> : null}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function HistorialDocument({ report, logoSrc }: { report: EquipmentHistoryReport; logoSrc: string }) {
  const { equipment, stats, view } = report
  const full = view === "completo"
  const title = full ? "Historial de mantenciones" : "Resumen de mantenciones"
  const tone = STATE_TONE[equipment.stateKey] ?? "muted"
  const maxYear = Math.max(1, ...stats.byYear.map((year) => year.total))
  const span = stats.firstDate && stats.lastDate
    ? stats.firstDate === stats.lastDate ? formatDate(stats.firstDate) : `${formatDate(stats.firstDate)} al ${formatDate(stats.lastDate)}`
    : null

  return (
    <main className="sheet" data-print-ready="" aria-label={`${title} de ${equipment.label}`}>
      <header className="masthead">
        {/* El logo es decorativo: el nombre de la empresa ya está en el texto. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="" />
        <div className="doc">
          <div className="kind">{title}</div>
          <div className="issued">Emitido el {report.issuedOn}{report.issuedBy ? ` por ${report.issuedBy}` : ""}</div>
        </div>
      </header>

      <section className="identity" aria-label="Equipo">
        <div className="who">
          <h1>{equipment.code}</h1>
          <p className="plate">
            {equipment.plate && equipment.plate !== equipment.code ? <span className="mono">{equipment.plate}</span> : null}
            <span>{equipment.typeName}</span>
            {equipment.makeModel ? <span>{equipment.makeModel}</span> : null}
          </p>
        </div>
        <div className={`state ${tone}`}>
          <div className="label">Estado de la pauta</div>
          <div className="value">{equipment.stateLabel}</div>
        </div>
      </section>

      <dl className="meta">
        <div><dt>Faena actual</dt><dd>{equipment.worksiteName}</dd></div>
        <div><dt>Pauta</dt><dd>{equipment.scheduleName ?? "Sin pauta definida"}</dd></div>
        <div><dt>Lectura actual</dt><dd>{equipment.reading ? <Meter value={equipment.reading.value} unit={equipment.unit} date={equipment.reading.date} /> : "Sin lecturas"}</dd></div>
        <div><dt>Última preventiva</dt><dd>{equipment.lastPreventive ?? "Sin preventivas"}</dd></div>
        <div className="wide"><dt>Próxima preventiva</dt><dd>{equipment.nextPreventive ?? DASH}</dd></div>
        {equipment.workshop ? <div className="wide"><dt>Taller</dt><dd>{equipment.workshop}</dd></div> : null}
        {equipment.retired ? <div className="wide"><dt>Dado de baja</dt><dd>{equipment.retiredReason ?? "Sin motivo informado"}</dd></div> : null}
      </dl>

      {!report.includesOrders ? (
        <p className="warn">Tu perfil no ve todas las órdenes de trabajo de este equipo, así que este documento no las incluye.</p>
      ) : null}

      <h2>Resumen</h2>
      {stats.total === 0 ? (
        <p className="note">Este equipo todavía no tiene mantenciones registradas.</p>
      ) : (
        <>
          <p className="note">{span ? `Trabajos del ${span}. ` : ""}Origen: {sourcesText(stats)}.</p>
          <div className="figures">
            {/* La cifra que lleva el documento: cuánto falla el equipo. Las demás la acompañan, más chicas. */}
            <Figure
              lead
              label="Correctivas"
              value={formatQty(stats.byType.correctiva)}
              aside={stats.correctivePercent === null ? "Sin trabajos clasificados" : `${formatPercent(stats.correctivePercent, 0)} de los clasificados`}
            />
            <Figure label="Trabajos" value={formatQty(stats.total)} aside={stats.lastDate ? `Último: ${formatDate(stats.lastDate)}` : undefined} />
            <Figure
              label="Preventivas"
              value={formatQty(stats.byType.preventiva)}
              aside={stats.lastPreventiveDate ? `Última: ${formatDate(stats.lastPreventiveDate)}` : "Ninguna"}
            />
            <Figure
              label="Días en taller"
              value={stats.workshopDays.withData === 0 ? "Sin dato" : qty(stats.workshopDays.total)}
              aside={`${formatQty(stats.workshopDays.withData)} de ${formatQty(stats.total)} con fechas`}
            />
            <Figure
              label="Horas hombre"
              value={stats.laborHours.withData === 0 ? "Sin dato" : qty(stats.laborHours.total)}
              aside={`${formatQty(stats.laborHours.withData)} de ${formatQty(stats.total)} con horas`}
            />
          </div>

          <div className="mix">
            <TypeBar byType={stats.byType} total={stats.total} />
            <ul className="legend">
              {REPORT_TYPES.filter(({ type }) => stats.byType[type] > 0).map(({ type, label }) => (
                <li key={type}>
                  <span className="dot" style={{ background: TYPE_HEX[type] }} aria-hidden />
                  {label} <strong>{formatQty(stats.byType[type])}</strong>
                </li>
              ))}
            </ul>
          </div>

          <h2>Trabajos por año</h2>
          <table className="years">
            <thead>
              <tr>
                <th className="c-year">Año</th>
                <th>Distribución</th>
                <th className="num">Trabajos</th>
                <th className="num">Prev.</th>
                <th className="num">Corr.</th>
                <th className="num">Pred.</th>
                <th className="num">Sin clas.</th>
                <th className="num">Días taller</th>
                <th className="num">HH</th>
              </tr>
            </thead>
            <tbody>
              {stats.byYear.map((year) => (
                <tr key={year.year}>
                  <td className="c-year"><strong>{year.year}</strong></td>
                  <td className="c-bar"><TypeBar byType={year.byType} total={year.total} scale={year.total / maxYear} /></td>
                  <td className="num"><strong>{formatQty(year.total)}</strong></td>
                  <td className="num">{formatQty(year.byType.preventiva)}</td>
                  <td className="num">{formatQty(year.byType.correctiva)}</td>
                  <td className="num">{formatQty(year.byType.predictiva)}</td>
                  <td className="num">{formatQty(year.byType.sin_clasificar)}</td>
                  <td className="num">{qty(year.workshopDays)}</td>
                  <td className="num">{qty(year.laborHours)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {stats.byWorksite.length > 1 || stats.bySpecialty.length > 0 || stats.external + stats.own > 0 ? (
            <div className="pair">
              {stats.byWorksite.length > 1 ? (
                <div>
                  <h3>Por faena</h3>
                  <table>
                    <tbody>
                      {stats.byWorksite.map((site) => (
                        <tr key={site.name}><td>{site.name}</td><td className="num">{formatQty(site.count)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {stats.external + stats.own > 0 ? (
                <div>
                  <h3>Quién lo hizo</h3>
                  <table>
                    <tbody>
                      <tr><td>Taller propio</td><td className="num">{formatQty(stats.own)}</td></tr>
                      <tr><td>Taller externo</td><td className="num">{formatQty(stats.external)}</td></tr>
                      {stats.total - stats.own - stats.external > 0 ? (
                        <tr><td className="muted">No informado</td><td className="num muted">{formatQty(stats.total - stats.own - stats.external)}</td></tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {stats.bySpecialty.length > 0 ? (
                <div>
                  <h3>Especialidades</h3>
                  <table>
                    <tbody>
                      {stats.bySpecialty.map((item) => (
                        <tr key={item.label}><td>{item.label}</td><td className="num">{formatQty(item.count)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}

          {full ? (
            <>
              <h2 className="break">Todos los trabajos</h2>
              {report.truncated ? (
                <p className="note">Se listan los {formatQty(report.rows.length)} más recientes de {formatQty(report.totalRows)}; las cifras cuentan todos.</p>
              ) : null}
              <WorkTable rows={report.rows} full />
            </>
          ) : (
            <>
              <h2>Últimos trabajos</h2>
              {report.totalRows > report.rows.length ? (
                <p className="note">Los {formatQty(report.rows.length)} más recientes de {formatQty(report.totalRows)}.</p>
              ) : null}
              <WorkTable rows={report.rows} full={false} />
            </>
          )}
        </>
      )}

      {full && report.consumptions && report.consumptions.total > 0 ? (
        <>
          <h2>Repuestos usados</h2>
          <p className="note">
            Los repuestos que se anotaron en los registros firmados en la plataforma
            {report.consumptions.total > report.consumptions.rows.length
              ? `; se listan los ${formatQty(report.consumptions.rows.length)} más recientes de ${formatQty(report.consumptions.total)}`
              : ""}.
          </p>
          <table className="parts">
            <thead>
              <tr><th className="c-date">Fecha</th><th>Registro</th><th>Repuesto</th><th className="num">Cantidad</th></tr>
            </thead>
            <tbody>
              {report.consumptions.rows.map((part) => (
                <tr key={part.id}>
                  <td className="nw">{formatDate(part.workDate)}</td>
                  <td className="nw">{part.recordFolio ?? DASH}</td>
                  <td>{part.description}{part.sku ? <span className="muted"> · {part.sku}</span> : null}</td>
                  <td className="num nw">{qty(part.quantity)}{part.unitOfMeasure ? ` ${part.unitOfMeasure}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      <p className="note foot">
        Fuente: formularios de mantención importados, órdenes de trabajo que entraron a taller y registros firmados en la
        plataforma desde el {formatDate(FORMS_CUTOVER_DATE)}. Incluye lo hecho al equipo en otras faenas. Días en taller y
        horas hombre suman sólo los trabajos que los informan.
      </p>
    </main>
  )
}
