import Link from "next/link"
import { redirect } from "next/navigation"
import { CaretRight } from "@phosphor-icons/react/dist/ssr"
import { absencePeriod, partOfDay } from "@/lib/hr/format"
import type { AbsenceView } from "@/lib/hr/types"
import { getMyTeam, type OtherAway, type TeamMember } from "@/lib/services/hr/absences"
import { formatDate } from "@/lib/utils"
import { AbsenceSummary } from "../_components/absence-summary"
import { DecisionButtons } from "../_components/decision-buttons"
import { DatedText, MiCard, MiScreen } from "../_components/mi-screen"
import { requireMi } from "../_components/mi-session"

export default async function EquipoPage() {
  const { actor } = await requireMi()
  const { members, pending } = await getMyTeam(actor)
  if (members.length === 0) redirect("/mi")
  // Quien falta unas horas o medio día igual viene: va entre los que están, con la hora al lado.
  const away = members.filter((member) => member.today?.unit === "dias")
  const present = members.filter((member) => member.today?.unit !== "dias")

  return (
    <MiScreen title="Mi equipo" back="/mi">
      <MiCard title="Por resolver">
        {pending.length === 0 ? (
          <p className="text-sm text-(--color-text-muted)">No tienes solicitudes por resolver.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-(--color-border)">
            {pending.map((absence) => {
              const others = alsoAway(absence.othersAway)
              return (
                <li key={absence.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                  <Link href={`/mi/equipo/${absence.id}`} className="block min-h-11">
                    <AbsenceSummary absence={absence} name />
                    {absence.comment && <p className="mt-1 line-clamp-3 text-sm break-words text-(--color-text)">{absence.comment}</p>}
                    {others && <p className="mt-1 text-sm font-medium text-(--color-warning-ink)">{others}</p>}
                  </Link>
                  <DecisionButtons absenceId={absence.id} version={absence.version} canApprove={absence.can.approve} canReject={absence.can.reject} />
                </li>
              )
            })}
          </ul>
        )}
      </MiCard>

      <MiCard title={`Hoy no están (${away.length})`}>
        <Members members={away} empty="Hoy no hay nadie ausente." />
      </MiCard>
      <MiCard title={`Hoy están (${present.length})`}>
        <Members members={present} empty="Hoy no hay nadie de tu equipo." />
      </MiCard>
    </MiScreen>
  )
}

/** Quién ya tiene aprobado faltar esos días. Lo que otros pidieron y sigue sin resolver está en esta misma lista. */
function alsoAway(others: OtherAway[]): string | null {
  const [first, ...rest] = [...new Set(others.filter((other) => !other.pending).map((other) => other.name))]
  if (!first) return null
  if (rest.length === 0) return `Esos días también falta ${first}.`
  return `Esos días también faltan ${first} y ${rest.length === 1 ? rest[0] : `${rest.length} personas más`}.`
}

function Members({ members, empty }: { members: TeamMember[]; empty: string }) {
  if (members.length === 0) return <p className="text-sm text-(--color-text-muted)">{empty}</p>
  return (
    <ul className="flex flex-col divide-y divide-(--color-border)">
      {members.map(({ workerId, workerName, today, next }) => (
        <li key={workerId} className="py-2 first:pt-0 last:pb-0">
          <p className="text-base font-semibold text-(--color-text)">{workerName}</p>
          {today && (
            <AbsenceLink
              absence={today}
              text={today.unit === "dias" ? `${today.label}. Vuelve el ${formatDate(today.returnsOn)}.` : `${today.label}, hoy ${partOfDay(today) ?? "una parte del día"}.`}
            />
          )}
          {next && <AbsenceLink absence={next} text={`Próxima: ${next.label}, ${absencePeriod(next)}`} />}
        </li>
      ))}
    </ul>
  )
}

function AbsenceLink({ absence, text }: { absence: AbsenceView; text: string }) {
  return (
    <Link href={`/mi/equipo/${absence.id}`} className="flex min-h-11 items-center justify-between gap-3 text-sm text-(--color-text-muted)">
      <span className="min-w-0"><DatedText text={text} /></span>
      <CaretRight size={14} weight="bold" aria-hidden className="shrink-0 text-(--color-text-subtle)" />
    </Link>
  )
}
