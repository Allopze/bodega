import { Callout } from "@/components/ui/callout"
import { EmptyState } from "@/components/ui/empty-state"
import type { PortalBlock, PortalSectionKey } from "@/lib/client-portal/blocks"
import { isMonth, recentMonths } from "@/lib/client-portal/operation-view"
import { loadClientOperation } from "@/lib/services/client-portal/operation"
import type { ClientScope } from "@/lib/services/client-portal/scope"
import { defaultSafetyYear, loadClientPeople, loadClientSafety, safetyYears } from "@/lib/services/client-portal/worksite-figures"
import { MONTH_NAMES, todayInChile } from "@/lib/utils"
import { AvailabilityTable, PeopleFiguresTable, PeriodSelect, SafetyTable, UsageTable } from "./figure-table"

export type FigureSectionKey = Exclude<PortalSectionKey, "equipos" | "informes">

interface SectionViewProps {
  section: FigureSectionKey
  scope: ClientScope
  blocks: readonly PortalBlock[]
  query: { mes?: string; anio?: string }
  /** En la pantalla de Chome se explica por qué falta una faena; al mandante sólo se le dice que no está. */
  staff?: boolean
}

/** Disponibilidad y uso, Seguridad o Personal: la misma vista en el portal y en la pantalla de Chome. */
export function SectionView(props: SectionViewProps) {
  if (props.section === "operacion") return <Operation {...props} />
  if (props.section === "seguridad") return <Safety {...props} />
  return <People {...props} />
}

const monthLabel = (month: string, current: boolean) => {
  const name = MONTH_NAMES[Number(month.slice(5)) - 1]!.toLowerCase()
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}${current ? " (en curso)" : ""}`
}

async function Operation({ scope, blocks, query }: SectionViewProps) {
  const months = recentMonths(todayInChile())
  const month = isMonth(query.mes) && months.includes(query.mes) ? query.mes : months[0]!
  const { availability, usage } = await loadClientOperation(scope, month, blocks)
  return (
    <div className="space-y-6">
      <PeriodSelect param="mes" label="Mes" value={month} fallback={months[0]!} options={months.map((value, index) => ({ value, label: monthLabel(value, index === 0) }))} />
      {availability && (
        <section className="space-y-3">
          <h2 className="text-h2 text-[var(--color-text)]">Disponibilidad</h2>
          <AvailabilityTable rows={availability} />
        </section>
      )}
      {usage && (
        <section className="space-y-3">
          <div>
            <h2 className="text-h2 text-[var(--color-text)]">Uso de cada equipo</h2>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">Según el GPS. Un equipo sin GPS, o que no transmitió ese mes, sale sin medición.</p>
          </div>
          <UsageTable rows={usage} />
        </section>
      )}
    </div>
  )
}

async function Safety({ scope, blocks, query, staff }: SectionViewProps) {
  const today = todayInChile()
  const years = safetyYears(today)
  const fallback = defaultSafetyYear(today)
  const year = years.find((option) => String(option) === query.anio) ?? fallback
  const { rows, shared } = await loadClientSafety(scope, year, blocks, today)
  return (
    <div className="space-y-4">
      <PeriodSelect param="anio" label="Año" value={String(year)} fallback={String(fallback)} options={years.map((value) => ({ value: String(value), label: String(value) }))} />
      <Shared worksites={shared} staff={staff} />
      {rows.length === 0 ? <NoFigures /> : <SafetyTable rows={rows} />}
      {blocks.includes("accidentes") && rows.length > 0 && (
        <p className="text-sm text-[var(--color-text-muted)]">
          Accidentabilidad: accidentes por cada 100 personas. Frecuencia y gravedad: personas lesionadas y días perdidos por cada millón de horas trabajadas. «En revisión» es una cifra que Chome todavía no cierra.
        </p>
      )}
    </div>
  )
}

async function People({ scope, blocks, staff }: SectionViewProps) {
  const { rows, shared } = await loadClientPeople(scope, blocks)
  return (
    <div className="space-y-4">
      <Shared worksites={shared} staff={staff} />
      {rows.length === 0 ? <NoFigures /> : <PeopleFiguresTable rows={rows} />}
    </div>
  )
}

const NoFigures = () => <EmptyState title="No hay cifras que mostrar" description="Se muestran por faena, para las que tienen un contrato vigente." />

function Shared({ worksites, staff }: { worksites: string[]; staff?: boolean }) {
  if (worksites.length === 0) return null
  const names = new Intl.ListFormat("es-CL").format(worksites)
  return (
    <Callout tone="info" title={`Sin cifras de ${names}`}>
      {staff
        ? "Ahí también hay contratos con otro mandante, y la plataforma lleva estas cifras por faena: mostrarlas mezclaría a la gente de los dos."
        : "Estas cifras se llevan por faena y ahí no se pueden separar por contrato. Pídelas a tu contacto en Chome."}
    </Callout>
  )
}
