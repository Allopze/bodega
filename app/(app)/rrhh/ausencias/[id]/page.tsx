import type { ReactNode } from "react"
import { notFound, redirect } from "next/navigation"
import { AbsenceStatusBadge } from "@/components/hr/absence-status-badge"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { requireAnyPermission } from "@/lib/auth/can"
import { APPROVER_LEVEL_LABELS, LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import { absenceLength, absencePeriod, daysText } from "@/lib/hr/format"
import type { AbsenceView, HrActor } from "@/lib/hr/types"
import { getAbsence } from "@/lib/services/hr/absences"
import { HrError, hrCan, loadHrActor, selfBlock } from "@/lib/services/hr/actor"
import { getVacationBalance } from "@/lib/services/hr/balances"
import { formatDate, formatDateTime } from "@/lib/utils"
import { AskCertificateButton, DetailActions } from "../absence-actions"
import { CertificateForm } from "../certificate-form"

export const metadata = { title: "Ausencia" }

export default async function HrAbsencePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAnyPermission(["rrhh:absences:manage", "rrhh:absences:approve"]).catch(() => redirect("/forbidden"))
  const { id } = await params
  const actor = await loadHrActor(session)

  let absence: AbsenceView
  try {
    absence = await getAbsence(actor, id)
  } catch (error) {
    if (error instanceof HrError) notFound()
    throw error
  }

  const canManage = hrCan(actor, "rrhh:absences:manage")
  const noActions = !Object.values(absence.can).some(Boolean)
  // `source` es el de la persona: con Talana el servicio no deja hacer nada.
  const inTalana = absence.source === "talana"
  const block = absence.status === "solicitada" ? selfBlock(actor, absence.workerId, "Es tu solicitud: la resuelve otra persona.") : null
  // El saldo de otra persona sólo lo ve RR. HH.
  const balance = canManage && absence.type === "vacaciones" ? await balanceLines(actor, absence) : null
  const certificate = absence.legalKind ? LEGAL_KIND_RULES[absence.legalKind].certificate : null
  const showCertificate = absence.needsCertificate || absence.certificateDocumentId || absence.can.attachCertificate

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={`Ausencia de ${absence.workerName}`}
        breadcrumb={<Breadcrumbs items={[{ label: "Ausencias", href: "/rrhh/ausencias" }, { label: absence.workerName }]} />}
        actions={noActions ? undefined : (
          <DetailActions absence={absence} reasonToCancel={absence.workerId !== actor.workerId || absence.status !== "solicitada"} />
        )}
      />

      {inTalana && <Callout tone="info" className="mb-4">Las ausencias de esta persona todavía se registran en Talana.</Callout>}
      {block && !inTalana && <Callout tone="info" className="mb-4">{block}</Callout>}

      <div className="grid gap-4 xl:grid-cols-2">
        <Block title="Qué es">
          <dl className="divide-y divide-[var(--color-border)]">
            <DetailItem label="Tipo" value={absence.label} />
            <DetailItem label="Persona" value={[absence.workerName, absence.positionName].filter(Boolean).join(", ")} />
            <DetailItem label="Faena" value={absence.worksiteName} />
            <DetailItem label="Cuándo" value={absencePeriod(absence)} />
            <DetailItem label="Cuánto" value={absenceLength(absence)} />
            {absence.unit === "dias" && <DetailItem label="Vuelve" value={formatDate(absence.returnsOn)} />}
            {absence.comment && <DetailItem label="Comentario" value={absence.comment} />}
          </dl>
        </Block>

        <Block title="En qué está">
          <div className="mb-2"><AbsenceStatusBadge status={absence.status} /></div>
          <dl className="divide-y divide-[var(--color-border)]">
            {absence.status === "solicitada" && absence.approverName && (
              <DetailItem
                label="La tiene"
                value={absence.approverLevel && absence.approverName !== APPROVER_LEVEL_LABELS[absence.approverLevel]
                  ? `${absence.approverName} (${APPROVER_LEVEL_LABELS[absence.approverLevel].toLowerCase()})`
                  : absence.approverName}
              />
            )}
            {absence.registeredByName
              ? <DetailItem label="La ingresó" value={absence.requestedAt ? `${absence.registeredByName}, ${formatDateTime(absence.requestedAt)}` : absence.registeredByName} />
              : absence.requestedAt && <DetailItem label="Pedida" value={formatDateTime(absence.requestedAt)} />}
            {absence.decidedByName && (
              <DetailItem
                label={absence.status === "rechazada" ? "La rechazó" : "La aprobó"}
                value={absence.decidedAt ? `${absence.decidedByName}, ${formatDateTime(absence.decidedAt)}` : absence.decidedByName}
              />
            )}
            {absence.decisionReason && <DetailItem label="Motivo" value={absence.decisionReason} />}
            {absence.cancelledAt && <DetailItem label="Anulada" value={formatDateTime(absence.cancelledAt)} />}
            {absence.cancelReason && <DetailItem label="Motivo de la anulación" value={absence.cancelReason} />}
          </dl>
        </Block>

        {showCertificate && (
          <Block title="Certificado">
            <div className="flex flex-col items-start gap-3 text-sm">
              {absence.certificateDocumentId ? (
                <a href={`/api/rrhh/documentos/${absence.certificateDocumentId}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-[var(--color-primary)] underline underline-offset-2 sm:min-h-0">
                  Abrir certificado
                </a>
              ) : (
                <>
                  {absence.needsCertificate && <MetaBadge meta={{ label: "Falta certificado", variant: "signal" }} />}
                  {certificate && <p className="text-[var(--color-text-muted)]">Se pide: {certificate.toLowerCase()}.</p>}
                </>
              )}
              {canManage && absence.needsCertificate && absence.can.attachCertificate && <AskCertificateButton absence={absence} />}
              {absence.can.attachCertificate && <CertificateForm absenceId={absence.id} />}
            </div>
          </Block>
        )}

        {balance && (
          <Block title="Saldo de vacaciones">
            <dl className="divide-y divide-[var(--color-border)]">
              {balance.map((line) => <DetailItem key={line.label} label={line.label} value={line.value} />)}
            </dl>
          </Block>
        )}
      </div>
    </PageContainer>
  )
}

/** Cómo queda el saldo del bolsillo pedido al día en que parten las vacaciones. */
async function balanceLines(actor: HrActor, absence: AbsenceView) {
  const balance = await getVacationBalance(absence.workerId, { asOf: absence.startsOn })
  if (!balance.known) return [{ label: "Saldo", value: "Falta el saldo inicial" }]
  const progressive = absence.bucket === "progresivo"
  const available = (progressive ? balance.progressive : balance.normal).available
  const day = formatDate(absence.startsOn)
  const name = progressive ? "Días progresivos" : "Días normales"
  // Lo aprobado ya viene descontado; lo pedido, no.
  if (absence.status === "solicitada") {
    return [
      { label: `${name} al ${day}`, value: daysText(available) },
      { label: "Si se aprueba quedan", value: daysText(available - absence.businessDays) },
    ]
  }
  return [{ label: `${name} disponibles al ${day}`, value: daysText(available) }]
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <h2 className="mb-2 text-sm font-semibold text-[var(--color-text)]">{title}</h2>
      {children}
    </section>
  )
}
