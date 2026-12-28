import { notFound } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { LEGAL_KIND_RULES, isReservedAbsence } from "@/lib/hr/catalog"
import type { AbsenceView } from "@/lib/hr/types"
import { formatDate, todayInChile } from "@/lib/utils"
import { AbsenceSummary } from "../../_components/absence-summary"
import { CertificateForm, ReplaceCertificate } from "../../_components/certificate-form"
import { loadAbsence } from "../../_components/load-absence"
import { MI_BUTTON, MiCard, MiScreen } from "../../_components/mi-screen"
import { requireMi } from "../../_components/mi-session"
import { WithdrawButton } from "../../_components/withdraw-button"

export default async function SolicitudPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireMi()
  const { id } = await params
  const absence = await loadAbsence(actor, id)
  if (absence.workerId !== actor.workerId) notFound()

  const certificate = absence.legalKind ? LEGAL_KIND_RULES[absence.legalKind].certificate : null

  return (
    <MiScreen title="Tu solicitud" back="/mi/solicitudes">
      <MiCard>
        <AbsenceSummary absence={absence} />
        {absence.comment && <p className="mt-2 text-sm break-words text-(--color-text)">{absence.comment}</p>}
      </MiCard>

      <Callout tone={absence.status === "rechazada" ? "danger" : absence.status === "aprobada" ? "success" : "info"}>
        <StatusText absence={absence} />
      </Callout>

      {absence.can.attachCertificate && absence.needsCertificate && (
        <MiCard title="Falta el certificado">
          {certificate && <p className="mb-3 text-sm text-(--color-text-muted)">{certificate}. Una foto clara o un PDF, de hasta 10 MB.</p>}
          <CertificateForm absenceId={absence.id} />
        </MiCard>
      )}

      {absence.certificateDocumentId && (
        <Button asChild variant="secondary" size="lg" className={MI_BUTTON}>
          <a href={`/api/rrhh/documentos/${absence.certificateDocumentId}`} target="_blank" rel="noopener noreferrer">Ver el certificado</a>
        </Button>
      )}
      {absence.can.attachCertificate && absence.certificateDocumentId && (
        <ReplaceCertificate key={absence.certificateDocumentId} absenceId={absence.id} />
      )}

      {absence.can.cancel && <WithdrawButton absenceId={absence.id} version={absence.version} />}

      {!absence.can.cancel && absence.status === "aprobada" && absence.endsOn >= todayInChile() && (
        <p className="text-sm text-(--color-text-muted)">
          Si necesitas anularla o cambiarla, pídeselo a {canAskManager(absence) ? "tu jefatura o a Recursos Humanos" : "Recursos Humanos"}.
        </p>
      )}
    </MiScreen>
  )
}

/** La jefatura anula lo aprobado que todavía no parte y no es de ley ni de salud (contrato § 3). */
function canAskManager(absence: AbsenceView): boolean {
  const reserved = !!absence.type && isReservedAbsence({ type: absence.type, legalKind: absence.legalKind })
  return !reserved && absence.startsOn > todayInChile()
}

/** Qué está pasando y con quién. */
function StatusText({ absence }: { absence: AbsenceView }) {
  if (absence.status === "solicitada") {
    return (
      <>
        <p className="font-semibold">{absence.approverName ? `La tiene ${absence.approverName}.` : "Está por resolver."}</p>
        <p className="mt-1">Te vamos a avisar cuando responda.</p>
      </>
    )
  }
  if (absence.status === "aprobada") {
    return (
      <p className="font-semibold">
        Aprobada{absence.decidedByName ? ` por ${absence.decidedByName}` : ""}{absence.decidedAt ? ` el ${formatDate(absence.decidedAt)}` : ""}.
      </p>
    )
  }
  const rejected = absence.status === "rechazada"
  const reason = rejected ? absence.decisionReason : absence.cancelReason
  return (
    <>
      <p className="font-semibold">
        {rejected ? `Rechazada${absence.decidedByName ? ` por ${absence.decidedByName}` : ""}.` : "Quedó anulada."}
      </p>
      {reason && <p className="mt-1">Motivo: {reason}</p>}
    </>
  )
}
