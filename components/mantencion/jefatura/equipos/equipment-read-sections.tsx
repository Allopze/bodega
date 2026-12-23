import type { ReactNode } from "react"
import Link from "next/link"
import { DetailItem } from "@/components/ui/detail-item"
import { MANT_GPS_SOURCE_LABEL } from "@/lib/mantencion/gps-estimate"
import { mantEquipmentFeatureLabels } from "@/lib/mantencion/features"
import { formatReading, recordKindText, remainingText, unitName } from "@/lib/mantencion/format"
import { isDeclaredPreventive, PRIOR_PREVENTIVE_LABEL, preventiveSupportText } from "@/lib/mantencion/preventive-origin"
import { formatDate, todayInChile } from "@/lib/utils"
import { SectionCard } from "../shared/section-card"
import { EquipmentStateBadge } from "../shared/equipment-state-badge"
import type { EquipmentDetailData, PriorPreventiveView } from "./equipment-detail-types"

/**
 * Un tramo que no se parte a la mitad: una fecha («29-10-↵2026») o una lectura
 * («120.100 ↵km») cortadas por el ancho de la columna se leen como dos datos.
 */
export function NoBreak({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap">{children}</span>
}

/** Un valor con su fecha debajo, en mono y entera: «120.100 km» / «29-10-2026». */
export function ValueOnDate({ value, date }: { value: ReactNode; date: string }) {
  return (
    <>
      {value}
      <span className="block whitespace-nowrap font-mono text-xs font-normal tabular-nums text-[var(--color-text-muted)]">{formatDate(date)}</span>
    </>
  )
}

/**
 * Lo que dice la correctiva abierta además de la etiqueta «En taller · N días»:
 * desde cuándo y cuándo fue la última novedad. «Sin actualizar» va en el naranja
 * de pendientes, en el tono de texto (C4), y dice qué falta.
 */
function WorkshopNote({ workshop }: { workshop: NonNullable<EquipmentDetailData["workshop"]> }) {
  return (
    <p className="mb-3 text-sm text-[var(--color-text-muted)]">
      {workshop.entryDate ? <>Entró a taller el <NoBreak>{formatDate(workshop.entryDate)}</NoBreak>. </> : "Sin fecha de ingreso a taller. "}
      {workshop.stale
        ? <span className="font-semibold text-[var(--color-signal-ink)]">Sin actualizar: la última novedad es del <NoBreak>{formatDate(workshop.lastActivityDate)}</NoBreak>.</span>
        : <>Última novedad el <NoBreak>{formatDate(workshop.lastActivityDate)}</NoBreak>.</>}
    </p>
  )
}

/**
 * De dónde sale una preventiva. La firmada muestra su folio; la declarada, el rótulo «Declarada,
 * anterior a la plataforma», su respaldo y quién la declaró: nunca parece un registro firmado.
 */
function PreventiveOrigin({ preventive, declaredBy }: { preventive: { origin?: "firmada" | "declarada"; evidence?: string | null }; declaredBy?: PriorPreventiveView | null }) {
  const support = preventiveSupportText(preventive)
  if (!isDeclaredPreventive(preventive)) {
    return support ? <span className="block text-xs font-normal text-[var(--color-text-muted)]">{support}</span> : null
  }
  return (
    <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-muted)]">
      <span className="font-semibold text-[var(--color-text)]">{PRIOR_PREVENTIVE_LABEL}</span>
      {support ? <> · {support}</> : null}
      {declaredBy?.declaredByName ? <> · Declarada por {declaredBy.declaredByName}</> : null}
      {declaredBy?.source ? <span className="block">Fuente: {declaredBy.source}</span> : null}
    </span>
  )
}

/**
 * La lectura de ingreso a taller más reciente que anotó una OT del equipo, en la unidad con que se mide. Es un dato
 * aparte: no cambia la última lectura ni lo que cuenta como lectura para las pautas (UI-NAV-4, B).
 */
function entryReadingOf(data: EquipmentDetailData): { value: number; date: string; folio: string } | null {
  const latest = (data.life.workOrders?.rows ?? [])
    .filter((row) => row.workshopEntryAt && (data.unit === "km" ? row.entryOdometer != null : row.entryHourmeter != null))
    .sort((a, b) => (b.workshopEntryAt ?? "").localeCompare(a.workshopEntryAt ?? ""))[0]
  if (!latest?.workshopEntryAt) return null
  const value = data.unit === "km" ? latest.entryOdometer : latest.entryHourmeter
  return value == null ? null : { value, date: todayInChile(latest.workshopEntryAt), folio: latest.folio }
}

/** Estado de mantención del equipo: lectura, próxima mantención y última preventiva. */
export function EquipmentStatusCard({ data, canEditPlan = false }: { data: EquipmentDetailData; canEditPlan?: boolean }) {
  const { status, unit } = data
  const last = status.lastPreventive
  const sourceLabel = MANT_GPS_SOURCE_LABEL[data.gpsReadingSource ?? "gps"]
  const entryReading = entryReadingOf(data)
  return (
    <SectionCard title="Mantención">
      <div className="mb-3">
        {/* Sin fecha de ingreso (`daysStopped` nulo) no hay cuántos días decir: la etiqueta cae en «desde hoy». */}
        <EquipmentStateBadge state={status.state} workshop={data.workshop ? { days: data.workshop.daysStopped ?? null } : null} />
      </div>
      {data.workshop && <WorkshopNote workshop={data.workshop} />}
      {status.milestoneUnresolved ? (
        // UI-PAN-6 (decisión 4A): el estado sigue con la regla vieja, marcado, hasta que jefatura confirme el hito.
        <p className="mb-3 rounded-lg bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-text)]" role="note">
          Falta confirmar el hito de la última preventiva. Mientras tanto la próxima mantención se calcula con la regla anterior
          {canEditPlan ? " y puede cambiar: confirma el hito en el registro (o, si es la declarada, en «Editar plan de mantención»)." : " y puede cambiar cuando jefatura lo confirme."}
        </p>
      ) : null}
      {status.state === "sin_preventiva" ? (
        <p className="mb-3 text-sm text-[var(--color-text-muted)]">
          Sin preventiva firmada ni declarada no hay próxima mantención. Si hubo una antes de la plataforma, declárala en
          «Editar plan de mantención» con su respaldo.
        </p>
      ) : null}
      {status.state === "sin_lecturas" ? (
        // Sólo quien puede editar el plan ve dónde cargarla; a los demás no se les da una instrucción que no pueden cumplir.
        <p className="mb-3 text-sm text-[var(--color-text-muted)]">
          {canEditPlan
            ? "Falta la lectura inicial. Cárgala en «Editar plan de mantención» o espera la primera firma."
            : "Falta la lectura inicial. La carga el administrador de contrato."}
        </p>
      ) : null}
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <DetailItem layout="stacked" mono label="Última lectura" value={status.currentReading ? <ValueOnDate value={<NoBreak>{formatReading(status.currentReading.value, unit)}</NoBreak>} date={status.currentReading.date} /> : null} />
        <DetailItem layout="stacked" mono label="Próxima mantención" value={status.nextReading != null ? <NoBreak>{formatReading(status.nextReading, unit)}</NoBreak> : null} />
        {/* Las cifras con su unidad no se parten en dos líneas: «faltan 986 km» va entero (UI-FIC-8). */}
        <DetailItem layout="stacked" label="Diferencia" value={status.remaining != null ? <NoBreak>{remainingText(status, unit)}</NoBreak> : null} />
        <DetailItem layout="stacked" label="Intervalo que toca" value={status.nextIntervalValue != null ? <NoBreak>{formatReading(status.nextIntervalValue, unit)}</NoBreak> : null} />
        {entryReading ? (
          <DetailItem
            layout="stacked"
            mono
            label={`Lectura al entrar a taller (${entryReading.folio})`}
            value={<ValueOnDate value={<NoBreak>{formatReading(entryReading.value, unit)}</NoBreak>} date={entryReading.date} />}
          />
        ) : null}
        <DetailItem
          layout="stacked"
          label="Última preventiva"
          value={last ? <><ValueOnDate value={recordKindText("P", last.intervalValue, unit)} date={last.date} /><PreventiveOrigin preventive={last} declaredBy={data.priorPreventive} /></> : null}
        />
        {/* La declarada guardada, aunque ya mande una firmada más nueva: dato aparte y rotulado. */}
        {data.priorPreventive && !isDeclaredPreventive(last) ? (
          <DetailItem
            layout="stacked"
            label="Preventiva declarada"
            value={(
              <>
                <ValueOnDate value={recordKindText("P", data.priorPreventive.intervalValue, unit)} date={data.priorPreventive.date} />
                <PreventiveOrigin preventive={{ origin: "declarada", evidence: data.priorPreventive.evidence }} declaredBy={data.priorPreventive} />
                <span className="block text-xs font-normal text-[var(--color-text-muted)]">Manda la firmada más reciente.</span>
              </>
            )}
          />
        ) : null}
      </dl>
      {data.gpsStatus ? (
        <div className="mt-4 border-t border-[var(--color-border)] pt-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-eyebrow">Estimación {sourceLabel}</p>
            <EquipmentStateBadge state={data.gpsStatus.state} workshop={null} />
            {data.gpsReadingAt ? (
              <span className="text-xs text-[var(--color-text-subtle)]">Lectura del {formatDate(todayInChile(data.gpsReadingAt))}</span>
            ) : null}
          </div>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem
              layout="stacked"
              mono
              label={`Última lectura ${sourceLabel}`}
              value={data.gpsStatus.currentReading
                ? <NoBreak>{formatReading(data.gpsStatus.currentReading.value, unit)}</NoBreak>
                : null}
            />
            <DetailItem
              layout="stacked"
              mono
              label="Próxima lectura estimada"
              value={data.gpsStatus.nextReading != null ? <NoBreak>{formatReading(data.gpsStatus.nextReading, unit)}</NoBreak> : null}
            />
            <DetailItem
              layout="stacked"
              label="Diferencia estimada"
              value={data.gpsStatus.remaining != null ? remainingText(data.gpsStatus, unit) : null}
            />
          </dl>
          <p className="mt-2 text-xs text-[var(--color-text-subtle)]">
            Referencia para programar; no reemplaza la lectura registrada.
          </p>
        </div>
      ) : null}
    </SectionCard>
  )
}

/**
 * Lo que Mantención decide del equipo, en modo lectura: su pauta, en qué se mide, su lectura
 * inicial y, sólo si está dado de baja, su estado. La identidad —código, patente, tipo y faena— va en la cabecera de la
 * ficha; marca, modelo y año los dice la pestaña Flota y aquí sólo se muestran a quien no la ve
 * (`showIdentity`). Antes esta tarjeta («Ficha») repetía todo eso (crítica 2026-11-15, paso 4b).
 */
export function EquipmentPlanCard({ data, canSeeSchedules, showIdentity }: { data: EquipmentDetailData; canSeeSchedules: boolean; showIdentity: boolean }) {
  const unit = unitName(data.unit)
  return (
    <SectionCard title="Plan de mantención">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <DetailItem
          layout="stacked"
          label="Pauta"
          value={data.schedule
            ? (canSeeSchedules
              // Objetivo táctil de 44 px en móvil; en escritorio la línea normal.
              ? <Link href={`/mantencion/pautas/${data.schedule.id}`} className="inline-flex min-h-11 items-center text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">{data.schedule.name}</Link>
              : data.schedule.name)
            : <span className="text-[var(--color-text-muted)]">Sin pauta</span>}
        />
        <DetailItem layout="stacked" label="Se mide en" value={unit.charAt(0).toUpperCase() + unit.slice(1)} />
        <DetailItem layout="stacked" mono label="Lectura inicial" value={data.initialReading ? <ValueOnDate value={<NoBreak>{formatReading(data.initialReading.value, data.unit)}</NoBreak>} date={data.initialReading.date} /> : null} />
        {/* Sólo dado de baja: «Activo» ya lo dice la insignia de la tarjeta «Mantención» (SIM-FIC-3). */}
        {data.retired && <DetailItem layout="stacked" label="Estado" value={`Dado de baja${data.retiredReason ? ` · ${data.retiredReason}` : ""}`} />}
        <DetailItem
          layout="stacked"
          label="Características"
          value={data.features && data.features.length > 0
            ? mantEquipmentFeatureLabels(data.features)
            : <span className="text-[var(--color-text-muted)]">Ninguna</span>}
        />
        {showIdentity ? (
          <>
            <DetailItem layout="stacked" label="Marca" value={data.brandName} />
            <DetailItem layout="stacked" label="Modelo" value={data.model} />
            <DetailItem layout="stacked" label="Año" value={data.year} />
          </>
        ) : null}
      </dl>
    </SectionCard>
  )
}
