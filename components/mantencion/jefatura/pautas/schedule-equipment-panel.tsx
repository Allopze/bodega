import Link from "next/link"
import { EmptyState } from "@/components/ui/empty-state"
import { plural } from "@/lib/mantencion/format"
import type { ScheduleEditorModel } from "@/lib/services/mantencion/schedules"
import { SectionCard } from "../shared/section-card"

/**
 * Equipos activos que usan la pauta, por faena, con salida a «Equipos» filtrado por esta pauta. Asignar equipos es el
 * botón de la cabecera del editor: aquí no se repite (SIM-PAU-1).
 */
export function ScheduleEquipmentPanel({ scheduleId, equipment }: {
  scheduleId: string
  equipment: ScheduleEditorModel["equipment"]
}) {
  return (
    <SectionCard
      title="Equipos con esta pauta"
      description={plural(equipment.total, "equipo activo", "equipos activos")}
    >
      {equipment.total === 0 ? (
        <EmptyState compact as="p" title="Ningún equipo usa esta pauta todavía" description="Asígnalos para registrar sus preventivas." />
      ) : (
        <>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Equipos por faena">
            {equipment.byWorksite.map((site) => (
              <li key={site.worksiteId}>{site.worksiteName} <strong className="font-mono tabular-nums">{site.count}</strong></li>
            ))}
          </ul>
          <Link href={`/mantencion/equipos?pauta=${encodeURIComponent(scheduleId)}`} className="mt-3 inline-block text-sm font-semibold text-[var(--color-primary-ink)] hover:underline">
            Ver {equipment.total === 1 ? "el equipo" : `los ${equipment.total} equipos`} en Equipos
          </Link>
        </>
      )}
    </SectionCard>
  )
}
