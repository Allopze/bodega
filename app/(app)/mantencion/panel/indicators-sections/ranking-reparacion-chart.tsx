import { BarRankingChartLazy } from "@/components/charts/bar-ranking-chart-lazy"
import { ChartDataTable, type ChartDataExcel } from "@/components/charts/chart-data-table"
import { ChartFrame, ChartHeadlineCaption, ChartHeadlineValue } from "@/components/charts/chart-frame"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import type { RepairRankingRow } from "@/lib/services/mantencion/indicators"
import { formatQty } from "@/lib/utils"
import { equipmentText } from "./shared"
import { SingleDatumLink } from "./single-datum"

/**
 * «Equipos con más OT de reparación»: un ranking por equipo (sólo los que tienen 2 o más) y su tabla «Ver datos».
 * El titular dice el equipo con más, o cuántos empatan en la cima.
 */
export function RankingReparacionChart({
  rows,
  top,
  leaders,
  scopeNote,
  excel,
}: {
  /** Las filas del ranking, de más a menos OT de reparación. */
  rows: RepairRankingRow[]
  top: RepairRankingRow
  /** Los equipos que empatan con `top` en la cima. */
  leaders: RepairRankingRow[]
  /** El período: va en la descripción del gráfico y en la hoja de datos. */
  scopeNote: string
  excel: ChartDataExcel | undefined
}) {
  // Un solo equipo con 2 o más: la cifra va en el titular y no se dibuja una barra aislada (R3).
  const single = rows.length === 1
  return (
    <ChartFrame
      title="Equipos con más OT de reparación"
      description={`${scopeNote} · Fuente: órdenes de trabajo de reparación (sin anuladas); sólo equipos con 2 o más`}
      headline={
        <>
          <ChartHeadlineValue>{formatQty(top.count)}</ChartHeadlineValue>
          <ChartHeadlineCaption>
            {single
              ? `OT de reparación en ${top.code}, el único equipo con 2 o más en el período`
              : leaders.length === 1
              ? `OT de reparación en ${top.code}, el equipo con más en el período`
              : `${leaders.length} equipos empatan con ${formatQty(top.count)} OT de reparación en el período`}
          </ChartHeadlineCaption>
        </>
      }
    >
      {single ? (
        <SingleDatumLink href={vehicleFichaHref(top.vehicleId, "mantencion")}>Ver la ficha de {top.code}</SingleDatumLink>
      ) : (
      <BarRankingChartLazy rowHeight={44}
        ariaLabel="Equipos con más órdenes de trabajo de reparación"
        unit=" OT"
        order="desc"
        limit={8}
        items={rows.map((row) => ({
          key: row.vehicleId,
          label: equipmentText(row.code, row.plate),
          value: row.count,
          href: vehicleFichaHref(row.vehicleId, "mantencion"),
        }))}
      />
      )}
      <ChartDataTable
        caption="Equipos con más OT de reparación"
        headers={["Equipo", "Patente", "OT de reparación"]}
        rows={rows.map((row) => [row.code, row.plate, row.count])}
        excel={excel}
      />
    </ChartFrame>
  )
}
