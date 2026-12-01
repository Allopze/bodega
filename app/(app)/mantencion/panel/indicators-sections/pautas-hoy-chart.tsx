import { BarRankingChartLazy } from "@/components/charts/bar-ranking-chart-lazy"
import { ChartDataTable, type ChartDataExcel } from "@/components/charts/chart-data-table"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { EQUIPMENT_STATE_LABEL } from "@/lib/mantencion/format"
import { PRIOR_PREVENTIVE_LABEL } from "@/lib/mantencion/preventive-origin"
import type { PautaState } from "@/lib/services/mantencion/indicators"
import { formatDate, formatQty } from "@/lib/utils"
import { equipmentText } from "./shared"

/** Un estado de la barra de pautas de hoy: su rótulo, sus equipos y el enlace a la lista de esos equipos. */
export interface PautaSegment {
  key: string
  label: string
  /** El nombre completo, cuando el rótulo del eje va corto (UI-PAN-34). */
  detail?: string
  value: number
  color: string
  href: string
}

/**
 * «Estado de las pautas hoy»: la barra por estado y la tabla de preventivas declaradas (anteriores a la
 * plataforma, sin firmar). Su titular suma las vencidas y las próximas; el gráfico omite los estados en 0.
 */
export function PautasHoyChart({
  pautas,
  segments,
  needAttention,
  declared,
  excel,
}: {
  pautas: PautaState
  segments: PautaSegment[]
  /** Vencidas + próximas: la cifra del titular. */
  needAttention: number
  /** Las preventivas declaradas (anteriores a la plataforma); el padre pasa `[]` si no hay. */
  declared: NonNullable<PautaState["declaredPreventives"]>
  excel: ChartDataExcel | undefined
}) {
  return (
    <ChartFrame
      title="Estado de las pautas hoy"
      description="Hoy · Fuente: pautas y lecturas de los equipos activos"
      headline={
        <>
          <ChartHeadlineValue>{formatQty(needAttention)}</ChartHeadlineValue>
          <ChartHeadlineCaption>
            equipos con la mantención vencida ({formatQty(pautas.counts.vencida)}) o próxima ({formatQty(pautas.counts.proxima)})
          </ChartHeadlineCaption>
        </>
      }
    >
      {/* El gráfico omite los estados en 0 (una fila sin barra ni cifra se lee como un error), como las demás composiciones
          de la plataforma; «Ver datos» conserva todos los estados, con su 0. */}
      <BarRankingChartLazy rowHeight={44} items={segments.filter((segment) => segment.value > 0)} ariaLabel="Equipos por estado de pauta hoy" unit=" equipos" order="input" limit={8} />
      <ChartDataTable
        caption="Estado de las pautas hoy"
        headers={["Estado", "Equipos"]}
        rows={segments.map((segment) => [segment.detail ?? segment.label, segment.value])}
        excel={excel}
      />
      {declared.length > 0 && (
        <>
          {/* El % al día cuenta estas preventivas igual que las firmadas: se dice cuántas son y se muestra su respaldo. */}
          <p className="mt-3 text-xs text-[var(--color-text-muted)]">
            {declared.length === 1 ? "1 equipo" : `${declared.length} equipos`} con la preventiva declarada, anterior a la plataforma (no firmada): su estado se apoya en esa declaración.
          </p>
          <ChartDataTable
            caption="Preventivas declaradas"
            headers={["Equipo", "Estado", "Fecha", "Lectura", "Servicio", "Respaldo", "Origen"]}
            rows={declared.map((row) => [
              equipmentText(row.code, row.plate),
              EQUIPMENT_STATE_LABEL[row.state],
              formatDate(row.date),
              formatQty(row.reading),
              formatQty(row.intervalValue),
              row.evidence,
              PRIOR_PREVENTIVE_LABEL,
            ])}
            excel={excel}
          />
        </>
      )}
    </ChartFrame>
  )
}
