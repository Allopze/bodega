import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { getInspectionRunDetail, listInspectionReviewers } from "@/lib/services/prevention-inspections"
import { listWorksiteAssignableUsers } from "@/lib/services/prevention-capa"
import { closingActFromDefinition, reviewerIsExecutorOfRecord } from "@/lib/prevention/inspections"
import { getCapaTargets } from "@/lib/settings/prevention"
import type { ChecklistDefinition } from "@/lib/sst/types"
import { InspectionRunDetail } from "./inspection-run-detail"
import type { RunInfo } from "./_components/types"
import { RunRecordActions } from "./_components/run-record-actions"
import { recordActionsAvailability } from "./_components/run-view-helpers"
import { loadRunImputation } from "./run-imputation-data"

/**
 * CTL-20: a cada firma del acta se le suma cómo se firmó (pantalla, papel o «no pudo
 * firmar») cuando hay una captura registrada para ese rol. Sin captura —actas de antes—
 * `method` queda `null` y el acta lo dice: «Firma registrada como nombre (anterior)».
 */
function closingSignaturesWithMethod(
  signatures: NonNullable<RunInfo["closingSignatures"]> | null,
  records: { role: string; method: string; imagePath: string | null; unableReason: string | null }[],
): RunInfo["closingSignatures"] {
  if (!signatures) return null
  return signatures.map((item) => {
    const record = [...records].reverse().find((candidate) => candidate.role === item.role)
    return {
      role: item.role, name: item.name, userId: item.userId, signedAt: item.signedAt,
      method: record ? (record.method as "pantalla" | "papel" | "no_pudo_firmar") : null,
      imageName: record?.imagePath ? record.imagePath.split("/").pop() ?? null : null,
      unableReason: record?.unableReason ?? null,
    }
  })
}

export const metadata: Metadata = { title: "Inspección" }

export default async function InspeccionPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params

  let auth
  try { auth = await requirePermission("prevention:inspections:view") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/inspecciones")}`) }

  const access = {
    userId: auth.user.id,
    scope: resolveWorksiteScope(auth),
    permissions: auth.user.permissions,
  }

  const detail = await getInspectionRunDetail(runId, access)
  if (!detail) notFound()

  const canExecute = auth.user.permissions.includes("prevention:inspections:execute")
  // Responsables de la CAPA derivada: gente de la faena, no gente que sepa
  // ejecutar inspecciones. La guarda de esta pantalla ya la puso `canExecute`.
  const assignees = canExecute
    ? await listWorksiteAssignableUsers({
      worksiteId: detail.run.worksiteId,
      scope: access.scope,
      context: { sourceType: "inspection", sourceId: detail.run.id },
    })
    : []
  // I-08: sólo se resuelve cuando el bloqueo aplica (misma condición que
  // `reviewBlocked` en el cliente) — `getUserIdsWithPermissionForWorksite`
  // son consultas de más que no tienen por qué correr en cada apertura.
  const reviewBlocked = detail.run.status === "completed" && reviewerIsExecutorOfRecord({
    executedByUserId: detail.run.executedByUserId,
    reviewerUserId: auth.user.id,
    executorOfRecord: detail.executorOfRecord,
  })
  const reviewers = reviewBlocked ? await listInspectionReviewers(access, detail.run.worksiteId) : []
  const definition = detail.definitionSnapshot as unknown as ChecklistDefinition
  const canReview = auth.user.permissions.includes("prevention:inspections:review")
  const canManage = auth.user.permissions.includes("prevention:inspections:manage")
  // Plazos de la CAPA derivada (`/admin/parametros/prevencion`). El servidor los
  // lee y los pasa como props: el diálogo de derivación es un componente de
  // cliente y su vista previa tiene que decir la misma fecha que se va a guardar.
  const [capaTargets, imputation] = await Promise.all([
    getCapaTargets(),
    // «Se imputará a / Se imputó a» de la cabecera: calculado aquí para que la ficha no consulte nada al montarse.
    loadRunImputation(auth, {
      templateId: detail.templateId,
      worksiteId: detail.run.worksiteId,
      status: detail.run.status,
      executedAt: detail.run.executedAt,
      reviewedAt: detail.run.reviewedAt,
    }),
  ])
  // Acta PDF, Reabrir y Cancelar son del registro, no de la lista de ítems: van en
  // el encabezado de la página (regla 5 de AGENTS.md), en captura y en lectura.
  const recordActions = recordActionsAvailability(detail.run.status, { canReview, canManage })
  const hasRecordActions = recordActions.pdf || recordActions.reopen || recordActions.cancel

  return (
    <PageContainer>
      <PageHeader
        title={`${detail.templateName} · ${detail.run.code}`}
        description={`${detail.worksiteName}${detail.run.subjectLabel ? ` · ${detail.run.subjectLabel}` : ""}`}
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención" },
          { label: "Inspecciones", href: "/prevencion/inspecciones" },
          { label: detail.run.code },
        ]} />}
        actions={hasRecordActions ? (
          <RunRecordActions
            runId={detail.run.id}
            code={detail.run.code}
            status={detail.run.status}
            version={detail.run.version}
            canReview={canReview}
            canManage={canManage}
          />
        ) : undefined}
      />
      {/* Trazabilidad: el código aleatorio previo a la serie INSP-AAAA-NNNN sigue
          citado en notificaciones, motivos de hallazgo y actas ya emitidas. */}
      {detail.run.legacyCode && (
        <p className="mb-3 text-xs text-[var(--color-text-subtle)]">Código anterior: {detail.run.legacyCode}</p>
      )}
      <InspectionRunDetail
        run={{
          id: detail.run.id,
          code: detail.run.code,
          status: detail.run.status,
          origin: detail.run.origin,
          subjectType: detail.run.subjectType,
          subjectLabel: detail.run.subjectLabel,
          subjectResourceId: detail.run.subjectResourceId,
          subjectVehicleId: detail.run.subjectVehicleId,
          scheduledFor: detail.run.scheduledFor,
          executedAt: detail.run.executedAt,
          reviewedAt: detail.run.reviewedAt,
          reviewComment: detail.run.reviewComment,
          conformingCount: detail.run.conformingCount,
          partialCount: detail.run.partialCount,
          nonConformingCount: detail.run.nonConformingCount,
          notApplicableCount: detail.run.notApplicableCount,
          compliancePercent: detail.run.compliancePercent,
          officialComplianceBasisPoints: detail.run.officialComplianceBasisPoints,
          normalizedComplianceBasisPoints: detail.run.normalizedComplianceBasisPoints,
          executedByUserId: detail.run.executedByUserId,
          executorOfRecord: detail.executorOfRecord,
          closingResult: detail.run.closingResult,
          closingRestrictions: detail.run.closingRestrictions,
          closingSignatures: closingSignaturesWithMethod(detail.run.closingSignatures, detail.closingSignatureRecords),
          locationLatitude: detail.run.locationLatitude,
          locationLongitude: detail.run.locationLongitude,
          version: detail.run.version,
        }}
        imputation={imputation}
        closingAct={closingActFromDefinition(definition)}
        scoringPolicy={definition.scoringPolicy}
        templateKind={detail.templateKind}
        recordsDeviations={detail.recordsDeviations}
        recordsPreventiveActions={detail.recordsPreventiveActions}
        deviationCatalog={detail.deviationCatalog}
        pdtpActivityNumbers={detail.pdtpActivityNumbers ?? []}
        pdtpReviewActivityNumbers={detail.pdtpReviewActivityNumbers ?? []}
        worksiteName={detail.worksiteName}
        assigneeName={detail.assigneeName}
        executorName={detail.executorName}
        reviewerName={detail.reviewerName}
        cancellation={detail.run.status === "cancelled" && detail.run.cancelledAt
          ? { byName: detail.cancelledByName, at: detail.run.cancelledAt, reason: detail.run.cancellationReason }
          : null}
        /* Piso de seguridad ante un `definitionSnapshot` sin `sections` (fixture
           legado insertado a mano, como INSP-DEMO) — mismo criterio que ya
           aplican `itemsFromDefinition` (prevention-inspections.ts) y el acta
           impresa (print/document.tsx); esta pantalla era la única que
           reventaba la ruta entera en vez de degradar a un checklist vacío. */
        sections={(definition.sections ?? []).map((section) => ({
          id: section.id,
          title: section.title,
          items: section.items.map((item) => ({
            id: item.id,
            label: item.label,
            // Sin el kind, el cliente ofrecía "Regular" en ítems cumple/no-cumple
            // y el servidor rechazaba la transacción completa recién al guardar.
            kind: item.kind,
            required: item.required ?? false,
            countsForCompliance: section.countsForCompliance ?? true,
            danoPotencial: item.danoPotencial ?? null,
            // B-08: sin las opciones, un ítem `select` no se puede responder.
            options: item.options,
            placeholder: item.placeholder,
            matrix: item.matrix,
            notLessThanItemId: item.notLessThanItemId,
          })),
        }))}
        answers={detail.answers.map((item) => ({
          answerId: item.id,
          sectionId: item.sectionId,
          itemId: item.itemId,
          result: item.result,
          comment: item.comment,
          value: item.value,
          evidence: item.evidence.map((file) => ({ id: file.id, path: file.path, caption: file.caption })),
          needsConfirmation: item.needsConfirmation,
        }))}
        findings={detail.findings.map((item) => ({
          id: item.id,
          description: item.description,
          criticality: item.criticality,
          status: item.status,
          capaActionId: item.capaActionId,
          origin: item.origin,
          potentialDamageDescription: item.potentialDamageDescription,
          immediateMeasure: item.immediateMeasure,
          applicableLaw: item.applicableLaw,
          evidence: item.evidence.map((file) => ({ id: file.id, path: file.path, caption: file.caption })),
        }))}
        isUnplannedInspection={detail.sourceDefinitionCode === "inspeccion_no_planeada"}
        participants={detail.participants.map((item) => ({ id: item.id, name: item.name, position: item.position, userId: item.userId }))}
        currentUserId={auth.user.id}
        assignees={assignees}
        reviewers={reviewers}
        canIngest={auth.user.permissions.includes("prevention:inspections:ingest")}
        documents={detail.documents.map((item) => ({
          id: item.id,
          path: item.path,
          caption: item.caption,
          createdAt: item.createdAt,
        }))}
        canExecute={canExecute}
        canReview={canReview}
        canManage={canManage}
        canRequestRecharge={auth.user.permissions.includes("admin:worksite_inventory_service")}
        physicalSourceRequired={detail.sourceDefinitionCode === "reporte_equipos"}
        equipmentHold={detail.equipmentHold
          ? {
              id: detail.equipmentHold.hold.id,
              reason: detail.equipmentHold.hold.reason,
              heldAt: detail.equipmentHold.hold.heldAt,
              runId: detail.equipmentHold.runId,
              runCode: detail.equipmentHold.runCode,
              openWorkOrders: detail.equipmentHold.openWorkOrders.map((order) => ({ id: order.id, folio: order.folio })),
            }
          : null}
        currentUserName={auth.user.name ?? ""}
        capaTargets={capaTargets}
      />
    </PageContainer>
  )
}
