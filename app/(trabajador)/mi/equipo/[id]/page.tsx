import { redirect } from "next/navigation"
import { Callout } from "@/components/ui/callout"
import { listOthersAway, type OtherAway } from "@/lib/services/hr/absences"
import { formatDate } from "@/lib/utils"
import { AbsenceSummary } from "../../_components/absence-summary"
import { CancelButton, DecisionButtons } from "../../_components/decision-buttons"
import { loadAbsence } from "../../_components/load-absence"
import { DatedText, MiCard, MiScreen } from "../../_components/mi-screen"
import { requireMi } from "../../_components/mi-session"

export default async function EquipoSolicitudPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireMi()
  const { id } = await params
  const absence = await loadAbsence(actor, id)
  if (absence.workerId === actor.workerId) redirect(`/mi/solicitudes/${absence.id}`)
  const reason = absence.status === "rechazada" ? absence.decisionReason : absence.status === "anulada" ? absence.cancelReason : null

  return (
    <MiScreen title={absence.workerName} subtitle={absence.positionName} back="/mi/equipo">
      <MiCard>
        <AbsenceSummary absence={absence} />
        <p className="mt-1 text-sm text-(--color-text-muted)"><DatedText text={`Vuelve el ${formatDate(absence.returnsOn)}`} /></p>
        {absence.comment && <p className="mt-2 text-sm break-words text-(--color-text)">{absence.comment}</p>}
        {absence.status === "aprobada" && absence.decidedByName && (
          <p className="mt-2 text-sm text-(--color-text-muted)">La aprobó {absence.decidedByName}.</p>
        )}
      </MiCard>
      {absence.status === "solicitada" && !absence.can.approve && !absence.can.reject && (
        <Callout tone="info">{absence.approverName ? `La tiene ${absence.approverName}.` : "Está por resolver."}</Callout>
      )}
      {reason && <Callout tone={absence.status === "rechazada" ? "danger" : "info"}>Motivo: {reason}</Callout>}
      {absence.can.approve && <OthersAway others={await listOthersAway(actor, absence)} />}
      <DecisionButtons absenceId={absence.id} version={absence.version} canApprove={absence.can.approve} canReject={absence.can.reject} />
      {absence.can.cancel && <CancelButton absenceId={absence.id} version={absence.version} />}
    </MiScreen>
  )
}

function OthersAway({ others }: { others: OtherAway[] }) {
  return (
    <MiCard title="Quién más falta esos días">
      {others.length === 0 ? <p className="text-sm text-(--color-text-muted)">Nadie más.</p> : (
        <ul className="flex flex-col gap-2 text-sm">
          {others.map((other) => (
            <li key={other.absenceId}>
              <span className="block font-semibold text-(--color-text)">{other.name}</span>
              <span className="text-(--color-text-muted)"><DatedText text={other.period} />{other.pending && ", por resolver"}</span>
            </li>
          ))}
        </ul>
      )}
    </MiCard>
  )
}
