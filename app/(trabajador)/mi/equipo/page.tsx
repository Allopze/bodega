import Link from "next/link"
import { redirect } from "next/navigation"
import { getMyHrHome, getMyTeam, type TeamMember } from "@/lib/services/hr/absences"
import { absencePeriod } from "@/lib/hr/format"
import { formatDate } from "@/lib/utils"
import { AbsenceSummary } from "../_components/absence-summary"
import { DecisionButtons } from "../_components/decision-buttons"
import { MiCard, MiScreen } from "../_components/mi-screen"
import { requireMi } from "../_components/mi-session"

export default async function EquipoPage() {
  const { actor } = await requireMi()
  if (!(await getMyHrHome(actor)).isManager) redirect("/mi")
  const { members, pending } = await getMyTeam(actor)
  const away = members.filter((member) => member.today)
  const present = members.filter((member) => !member.today)

  return (
    <MiScreen title="Mi equipo" back="/mi">
      <MiCard title="Por resolver">
        {pending.length === 0 ? (
          <p className="text-sm text-(--color-text-muted)">No tienes solicitudes por resolver.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-(--color-border)">
            {pending.map((absence) => (
              <li key={absence.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                <Link href={`/mi/equipo/${absence.id}`} className="block min-h-11">
                  <AbsenceSummary absence={absence} name />
                  {absence.comment && <p className="mt-1 line-clamp-3 text-sm break-words text-(--color-text)">{absence.comment}</p>}
                </Link>
                <DecisionButtons absenceId={absence.id} version={absence.version} canApprove={absence.can.approve} canReject={absence.can.reject} />
              </li>
            ))}
          </ul>
        )}
      </MiCard>

      <MiCard title={`Hoy no están (${away.length})`}>
        <Members members={away} empty="Hoy no hay nadie ausente." />
      </MiCard>
      <MiCard title={`Hoy están (${present.length})`}>
        <Members members={present} empty="No hay nadie más en tu equipo." />
      </MiCard>
    </MiScreen>
  )
}

function Members({ members, empty }: { members: TeamMember[]; empty: string }) {
  if (members.length === 0) return <p className="text-sm text-(--color-text-muted)">{empty}</p>
  return (
    <ul className="flex flex-col divide-y divide-(--color-border)">
      {members.map((member) => (
        <li key={member.workerId} className="py-2 first:pt-0 last:pb-0">
          <p className="text-base font-semibold text-(--color-text)">{member.workerName}</p>
          {member.today && (
            <p className="text-sm text-(--color-text)">{member.today.label}. Vuelve el {formatDate(member.today.returnsOn)}.</p>
          )}
          {member.next && member.next.id !== member.today?.id && (
            <p className="text-sm text-(--color-text-muted)">Próxima: {member.next.label}, {absencePeriod(member.next)}</p>
          )}
        </li>
      ))}
    </ul>
  )
}
