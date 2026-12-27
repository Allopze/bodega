import { redirect } from "next/navigation"
import { Callout } from "@/components/ui/callout"
import { formatDate } from "@/lib/utils"
import { AbsenceSummary } from "../../_components/absence-summary"
import { DecisionButtons } from "../../_components/decision-buttons"
import { loadAbsence } from "../../_components/load-absence"
import { MiCard, MiScreen } from "../../_components/mi-screen"
import { requireMi } from "../../_components/mi-session"

export default async function EquipoSolicitudPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireMi()
  const { id } = await params
  const absence = await loadAbsence(actor, id)
  if (absence.workerId === actor.workerId) redirect(`/mi/solicitudes/${absence.id}`)

  return (
    <MiScreen title={absence.workerName} subtitle={absence.positionName} back="/mi/equipo">
      <MiCard>
        <AbsenceSummary absence={absence} />
        <p className="mt-1 text-sm text-(--color-text-muted)">Vuelve el {formatDate(absence.returnsOn)}</p>
        {absence.comment && <p className="mt-2 text-sm text-(--color-text)">{absence.comment}</p>}
      </MiCard>
      {absence.status === "solicitada" && !absence.can.approve && !absence.can.reject && (
        <Callout tone="info">{absence.approverName ? `La tiene ${absence.approverName}.` : "Está por resolver."}</Callout>
      )}
      {absence.status === "rechazada" && absence.decisionReason && <Callout tone="danger">Motivo: {absence.decisionReason}</Callout>}
      <DecisionButtons absenceId={absence.id} version={absence.version} canApprove={absence.can.approve} canReject={absence.can.reject} />
    </MiScreen>
  )
}
