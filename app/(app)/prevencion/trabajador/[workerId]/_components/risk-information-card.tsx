/**
 * Ficha preventiva: información de riesgos laborales (art. 15 DS 44).
 *
 * Lista los registros de la persona con su estado, si se entregó después del
 * inicio de labores y qué firma falta, y deja registrar uno nuevo o completar
 * uno pendiente. El permiso y el alcance los vuelve a comprobar el servicio.
 */
import { Badge } from "@/components/ui/badge"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { requireAuth } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import {
  LATE_DELIVERY_LABEL,
  RISK_INFO_MEDIUM_LABELS,
  RISK_INFO_REASON_LABELS,
  RISK_INFO_STATUS_LABELS,
  WORK_START_SOURCE_LABELS,
  pendingDueMessage,
  type RiskInfoMedium,
  type RiskInfoReason,
  type RiskInfoStatus,
  type WorkStartSource,
} from "@/lib/prevention/risk-information"
import { isEffectiveSignature, missingSignatureRoles } from "@/lib/prevention/signatures"
import {
  getRiskInformationFormContext,
  listRiskInformationForWorker,
  type RiskInformationAccess,
  type RiskInformationListItem,
} from "@/lib/services/prevention-risk-information"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import { RiskInformationForm } from "./risk-information-form"
import { RiskInformationRecordActions } from "./risk-information-record-actions"

export interface RiskInformationCardProps {
  workerId: string
  worksiteId: string
  /** Puede registrar (prevention:risk_information:record) en esta faena. */
  canRecord: boolean
}

const STATUS_VARIANT: Record<RiskInfoStatus, "signal" | "warning" | "success" | "neutral"> = {
  pendiente: "signal",
  firma_pendiente: "warning",
  firmado: "success",
  anulado: "neutral",
}

/** Resultado de acreditar la N°15 del PDTP con un registro firmado (`null`: aún sin intento). */
const ACCREDITATION_TEXT: Record<string, { variant: "success" | "warning" | "danger"; label: string }> = {
  acreditada: { variant: "success", label: "N°15 del PDTP acreditada" },
  sin_obligacion: { variant: "warning", label: "N°15 del PDTP: sin obligación abierta, se reintenta cada día" },
  error: { variant: "danger", label: "N°15 del PDTP: no se pudo acreditar, se reintenta cada día" },
}
const NEVER_TRIED_TEXT = { variant: "warning", label: "N°15 del PDTP: aún sin acreditar, se reintenta cada día" } as const

function missingRolesOf(record: RiskInformationListItem): Array<"trabajador" | "informante"> {
  return missingSignatureRoles(["trabajador", "informante"], record.signatures) as Array<"trabajador" | "informante">
}

export async function RiskInformationCard({ workerId, canRecord }: RiskInformationCardProps) {
  const session = await requireAuth()
  const access: RiskInformationAccess = {
    userId: session.user.id,
    userEmail: session.user.email ?? undefined,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions ?? [],
  }
  const records = await listRiskInformationForWorker(workerId, access)
  const today = todayInChile()

  const form = canRecord ? await getRiskInformationFormContext(workerId, access) : null
  const preview = form?.preview ?? null
  const hasSigned = records.some((r) => r.status === "firmado")
  const pending = records.find((r) => r.status === "pendiente") ?? null
  // La firma efectiva de la persona en el acta de trabajador nuevo (el servicio la mezcla en `signatures`).
  const actaSignature = pending?.sstEvaluationId
    ? pending.signatures.find((s) => s.role === "trabajador" && s.subjectType === "sst_evaluation" && isEffectiveSignature(s))
    : undefined
  const roleSlug = session.user.roles?.[0]
  const informerRole = SYSTEM_ROLES.find((role) => role.name === roleSlug)?.label ?? ""
  const informerName = session.user.name ?? ""
  const shownRecords = records.filter((r) => r.status !== "anulado")
  const voided = records.length - shownRecords.length

  return (
    <Card as="section" id="informacion-riesgos" aria-labelledby="ficha-riesgos-titulo" className="mb-6 space-y-4 p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ficha-riesgos-titulo" className="text-base font-semibold">Información de riesgos laborales (art. 15 DS 44)</h2>
          <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
            Se entrega antes de iniciar labores y cuando cambia el proceso, la tecnología, los materiales o las sustancias, con la firma de la persona y de quien informa.
          </p>
        </div>
        {preview && (
          <RiskInformationForm
            workerId={workerId}
            workerName={preview.worker.name}
            content={preview.content}
            pendingRecordId={pending?.id ?? null}
            defaultReason={(pending?.reason as RiskInfoReason | undefined) ?? (hasSigned ? "reinduccion" : "ingreso")}
            informerName={informerName}
            informerRole={informerRole}
            workStartKnown={Boolean(pending?.workStartedOn) || Boolean(form?.workStartKnown)}
            triggerLabel={pending ? "Registrar la información" : "Nuevo registro"}
            triggerVariant={pending ? "primary" : "secondary"}
            actaSignedOn={actaSignature?.signedAt ?? null}
          />
        )}
      </div>

      {preview && !preview.linked && <Callout tone="warning">Este cargo no tiene puesto en la MIPER vigente: se registra con el contenido general de la faena.</Callout>}

      {shownRecords.length === 0 ? (
        <Callout tone="warning" title="Sin información de riesgos registrada">
          Esta persona no tiene un registro del art. 15. {canRecord ? "Usa «Nuevo registro» para informarle los riesgos de su puesto y recoger las firmas." : "Pídele a Prevención que lo registre."}
        </Callout>
      ) : (
        <ul className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
          {shownRecords.map((record) => {
            const informedOn = record.informedAt ? formatDateTime(record.informedAt) : null
            const missing = missingRolesOf(record)
            const late = record.timing === "despues_inicio"
            return (
              <li key={record.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={STATUS_VARIANT[record.status as RiskInfoStatus]}>{RISK_INFO_STATUS_LABELS[record.status as RiskInfoStatus]}</Badge>
                    <span className="font-medium">{RISK_INFO_REASON_LABELS[record.reason as RiskInfoReason] ?? record.reason}</span>
                    {late && <Badge variant="danger">{LATE_DELIVERY_LABEL}</Badge>}
                    {record.status === "firmado" && (() => {
                      const info = (record.pdtpAccreditationStatus ? ACCREDITATION_TEXT[record.pdtpAccreditationStatus] : null) ?? NEVER_TRIED_TEXT
                      return <MetaBadge meta={info} />
                    })()}
                  </div>
                  {record.status === "pendiente" ? (
                    <p className="text-[var(--color-text-muted)]">{pendingDueMessage(record.dueOn, today)}{record.dueOn ? ` (${formatDate(record.dueOn)})` : ""}</p>
                  ) : (
                    <p className="text-[var(--color-text-muted)]">
                      Informó {record.informerName}{record.informerRole ? ` (${record.informerRole})` : ""} el {informedOn}
                      {record.medium ? ` · ${RISK_INFO_MEDIUM_LABELS[record.medium as RiskInfoMedium] ?? record.medium}` : ""}
                    </p>
                  )}
                  {record.status === "firma_pendiente" && (
                    <p className="text-[var(--color-warning-ink)]">
                      Falta la firma de {missing.map((role) => (role === "trabajador" ? "la persona trabajadora" : "quien informa")).join(" y de ")}
                      {record.dueOn ? `. Plazo interno: ${formatDate(record.dueOn)}.` : "."}
                    </p>
                  )}
                  {record.workStartedOn && (
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      Inicio de labores: {formatDate(record.workStartedOn)}
                      {record.workStartedSource ? ` (${WORK_START_SOURCE_LABELS[record.workStartedSource as WorkStartSource] ?? record.workStartedSource})` : ""}
                    </p>
                  )}
                  {record.content && !record.content.riesgos.linked && record.status !== "pendiente" && (
                    <p className="text-xs text-[var(--color-text-subtle)]">Sin puesto en la MIPER: se informó el contenido general de la faena.</p>
                  )}
                </div>
                <RiskInformationRecordActions
                  recordId={record.id}
                  workerId={workerId}
                  workerName={preview?.worker.name ?? "la persona"}
                  status={record.status as RiskInfoStatus}
                  missingRoles={missing}
                  informerName={informerName}
                  canRecord={canRecord}
                />
              </li>
            )
          })}
        </ul>
      )}
      {voided > 0 && <p className="text-xs text-[var(--color-text-subtle)]">{voided === 1 ? "1 registro anulado no se muestra." : `${voided} registros anulados no se muestran.`}</p>}
    </Card>
  )
}
