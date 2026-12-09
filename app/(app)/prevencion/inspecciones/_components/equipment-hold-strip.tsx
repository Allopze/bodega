import Link from "next/link"
import { Callout } from "@/components/ui/callout"
import { WarningOctagon } from "@phosphor-icons/react/dist/ssr"
import { EQUIPMENT_HOLD_SOURCE_LABEL, type EquipmentHoldSource, type OpenEquipmentHoldRow } from "@/lib/services/prevention-equipment-holds"
import { NO_OPERAR_BANNER_TITLE } from "@/lib/prevention/inspection-no-operar"
import { formatDateTime } from "@/lib/utils"

/**
 * «Equipos en No operar»: franja roja sobre la lista de inspecciones con los
 * equipos detenidos de las faenas de quien mira. Cada fila lleva a donde se
 * libera: la inspección que originó el paro o, si nació de otro origen, la ficha
 * del equipo. Sin paros abiertos no se pinta nada.
 */
export function EquipmentHoldStrip({ holds }: { holds: OpenEquipmentHoldRow[] }) {
  if (holds.length === 0) return null
  return (
    <Callout
      tone="danger"
      role="alert"
      icon={<WarningOctagon size={20} weight="fill" />}
      title={`Equipos en No operar (${holds.length})`}
      className="mb-4 border-2"
    >
      <p className="text-xs">{NO_OPERAR_BANNER_TITLE}: estos equipos siguen detenidos hasta que se liberen con firma.</p>
      <ul className="mt-2 divide-y divide-[var(--color-danger-line)]">
        {holds.map((row) => (
          <li key={row.hold.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1.5">
            <span className="font-semibold">{row.vehicleLabel}</span>
            <span className="text-xs">{row.worksiteName ?? "Sin faena"} · desde el {formatDateTime(row.hold.heldAt)}</span>
            <span className="min-w-0 flex-1 truncate text-xs" title={row.hold.reason}>
              {EQUIPMENT_HOLD_SOURCE_LABEL[row.hold.source as EquipmentHoldSource] ?? row.hold.source}: {row.hold.reason}
            </span>
            <Link
              href={row.runId ? `/prevencion/inspecciones/${row.runId}` : `/flota/${row.hold.vehicleId}`}
              className="inline-flex min-h-11 items-center text-xs font-semibold underline sm:min-h-0"
            >
              {row.runCode ? `Ver ${row.runCode}` : "Ver equipo"}
            </Link>
          </li>
        ))}
      </ul>
    </Callout>
  )
}
