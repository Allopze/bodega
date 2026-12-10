import type { Metadata } from "next"
import {redirect} from "next/navigation"
import {inArray} from "drizzle-orm"
import {requireAuth, can} from "@/lib/auth/can"
import {resolveWorksiteScope} from "@/lib/auth/scope"
import {getDocumentBundle, listDocumentCategories, listDocumentRecipientOptions, listDocumentTypes} from "@/lib/services/prevention-documents-library"
import {listRiohsRolloutStatus, listRiohsRolloutWorksiteIds} from "@/lib/services/pdtp-adapters/riohs-rollout-connector"
import {db} from "@/db"
import {sstDocumentTypes, users, worksites} from "@/db/schema"
import {PageContainer} from "@/components/ui/page-container"
import {ExportLink} from "@/components/ui/export-button"
import {PageHeader, Breadcrumbs} from "@/components/ui/page-header"
import {DocumentDetailView} from "./document-detail-view"
import {RiohsChecklist} from "./riohs-checklist"
import {ClassifyDocumentDialog} from "./classify-document-dialog"
import {RiohsRolloutCard, type RiohsRolloutRow} from "./riohs-rollout-card"
import {RiohsFilingCard} from "./riohs-filing-card"
import {RiohsDocumentProvider} from "./riohs-document-context"
import {PtsRisksCard} from "./pts-risks-card"
import {PtsSectionsCard} from "./pts-sections-card"
import {PtsEquipmentCard} from "./pts-equipment-card"
import {getPtsEquipmentLabel, listPtsEquipmentOptions} from "@/lib/services/prevention-documents/pts-equipment"
import {getPtsRiskStatus, listLinkableRisks, listPtsRiskLinks} from "@/lib/services/prevention-documents/pts-risks"
import {PTS_DOCUMENT_TYPE_CODE, type PtsMetadata} from "@/lib/prevention/document-sections"
import {getRiohsFilingView} from "@/lib/services/prevention-riohs-filings"
import {todayInChile} from "@/lib/utils"
import {RIOHS_DOCUMENT_TYPE_CODE, type RiohsMetadata} from "@/lib/prevention/riohs"
import {and, asc, eq as eqOp} from "drizzle-orm"

export const metadata: Metadata = { title: "Detalle documental SST" }

interface Props {
  params: Promise<{ id: string }>
}

export default async function DocumentDetailPage({ params }: Props) {
  const { id } = await params

  let session
  try { session = await requireAuth() }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/documentacion")}`) }
  if (!can(session, "prevention:docs:view")) redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/documentacion")}`)

  const scope = resolveWorksiteScope(session)
  const bundle = await getDocumentBundle(id, scope, session.user.permissions)
  if (!bundle) redirect("/prevencion/documentacion")

  // Hidratar nombres mínimos para el visor y el historial de versiones.
  const userIds = Array.from(new Set([
    bundle.doc.uploadedBy,
    session.user.id,
    ...bundle.versions.map((v) => v.uploadedBy),
    ...bundle.versions.flatMap((v) => [v.reviewedBy, v.approvedBy]),
    ...bundle.distribution.flatMap((target) => [target.userId, target.assignedByUserId, target.exemptedByUserId]),
  ].filter(Boolean) as string[]))

  const worksiteIds = Array.from(new Set([
    bundle.doc.worksiteId ?? "",
  ].filter(Boolean) as string[]))

  const canDistribute = can(session, "prevention:docs:distribute")
  const [userRows, worksiteRows, recipientOptions] = await Promise.all([
    userIds.length ? db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, userIds)) : Promise.resolve([] as Array<{ id: string; name: string; email: string }>),
    worksiteIds.length ? db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(inArray(worksites.id, worksiteIds)) : Promise.resolve([] as Array<{ id: string; name: string }>),
    canDistribute ? listDocumentRecipientOptions(scope) : Promise.resolve([]),
  ])

  const userMap = Object.fromEntries(userRows.map((u) => [u.id, u]))
  const worksiteMap = Object.fromEntries(worksiteRows.map((w) => [w.id, w]))

  // El Reglamento Interno tiene un contenido mínimo exigido (DS 44 art. 58) que
  // el gate de publicación verifica; acá se declara.
  const [docType] = bundle.doc.typeId
    ? await db.select({ code: sstDocumentTypes.code }).from(sstDocumentTypes).where(eqOp(sstDocumentTypes.id, bundle.doc.typeId))
    : [undefined]
  const isRiohs = docType?.code === RIOHS_DOCUMENT_TYPE_CODE
  const riohsSections = ((bundle.doc.extraMetadata ?? {}) as RiohsMetadata).riohsSections ?? []
  const riohsPages = ((bundle.doc.extraMetadata ?? {}) as RiohsMetadata).riohsSectionPages ?? {}

  const isPts = docType?.code === PTS_DOCUMENT_TYPE_CODE
  const ptsMetadata = (bundle.doc.extraMetadata ?? {}) as PtsMetadata

  const canManage = can(session, "prevention:docs:manage")
  const canArchive = can(session, "prevention:docs:archive")
  const currentVersion = bundle.versions.find((version) => version.id === bundle.doc.currentVersionId) ?? null

  // Clasificar: los mismos tipos y faenas que ofrece la subida tipada.
  const [types, categories, visibleWorksites] = canManage
    ? await Promise.all([
        listDocumentTypes(),
        listDocumentCategories(),
        scope.mode === "none"
          ? Promise.resolve([] as Array<{ id: string; name: string }>)
          : db.select({ id: worksites.id, name: worksites.name }).from(worksites)
            .where(scope.mode === "all"
              ? eqOp(worksites.isActive, true)
              : and(eqOp(worksites.isActive, true), inArray(worksites.id, scope.ids)))
            .orderBy(asc(worksites.name)),
      ])
    : [[], [], []] as [
        Awaited<ReturnType<typeof listDocumentTypes>>,
        Awaited<ReturnType<typeof listDocumentCategories>>,
        Array<{ id: string; name: string }>,
      ]
  const categoryName = new Map(categories.map((category) => [category.slug, category.name]))
  const typeOptions = types.map((type) => ({
    id: type.id,
    name: type.name,
    code: type.code,
    categoryName: categoryName.get(type.categorySlug) ?? type.categorySlug,
    requiresApproval: type.requiresApproval,
    defaultValidityMonths: type.defaultValidityMonths,
  }))

  // GOB-25 y GOB-26: riesgos de la MIPER que controla el PTS y su contenido mínimo.
  const ptsView = isPts
    ? await Promise.all([
        getPtsRiskStatus(id),
        listPtsRiskLinks(id),
        canManage && bundle.doc.status !== "archivado" ? listLinkableRisks(id, scope) : Promise.resolve([]),
        canManage && bundle.doc.status !== "archivado" ? listPtsEquipmentOptions(scope) : Promise.resolve([]),
        getPtsEquipmentLabel(bundle.doc.equipmentVehicleId ?? null),
      ]).then(([status, links, linkable, equipmentOptions, equipmentLabel]) => ({ status, links, linkable, equipmentOptions, equipmentLabel }))
    : null

  // N°18: entrega de la versión vigente del RIOHS a la dotación, por faena.
  let rolloutRows: RiohsRolloutRow[] = []
  if (isRiohs && currentVersion?.status === "vigente") {
    const candidates = await listRiohsRolloutWorksiteIds(bundle.doc.worksiteId)
    const inScope = scope.mode === "all" ? candidates : candidates.filter((id) => scope.mode === "some" && scope.ids.includes(id))
    const status = await listRiohsRolloutStatus(currentVersion.id, inScope)
    rolloutRows = status.map((row) => ({
      ...row,
      pendingTargetIds: bundle.distribution
        .filter((target) => target.versionId === currentVersion.id && target.status === "pendiente" && target.worksiteId === row.worksiteId)
        .map((target) => target.id),
    }))
  }

  // GOB-02: tramitación del reglamento (remisión, observaciones, ingreso en la DT, revisión anual).
  const filingView = isRiohs
    ? await getRiohsFilingView({ documentId: id, scope, permissions: session.user.permissions })
    : null
  const canEditFiling = can(session, "prevention:docs:publish") && (Boolean(bundle.doc.worksiteId) || scope.mode === "all")

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={bundle.doc.title}
        description={currentVersion?.fileName ?? "Archivo sin versión cargada"}
        breadcrumb={<Breadcrumbs items={[
          { label: "Prevención", href: "/prevencion" },
          { label: "Registro documental", href: "/prevencion/documentacion" },
          { label: bundle.doc.title.slice(0, 48) },
        ]} />}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {canManage && bundle.doc.status !== "archivado" ? (
              <ClassifyDocumentDialog
                documentId={id}
                currentTypeId={bundle.doc.typeId}
                currentWorksiteId={bundle.doc.worksiteId}
                types={typeOptions}
                worksites={visibleWorksites}
                canUseCorporate={scope.mode === "all"}
              />
            ) : null}
            <ExportLink href={`/api/prevencion/documentacion/${id}/expediente`} label="Exportar expediente" />
          </div>
        )}
      />
      {ptsView && (
        <>
          <PtsRisksCard
            documentId={id}
            status={ptsView.status}
            links={ptsView.links}
            linkable={ptsView.linkable}
            canManage={canManage && bundle.doc.status !== "archivado"}
            corporate={!bundle.doc.worksiteId}
          />
          <PtsEquipmentCard
            documentId={id}
            vehicleId={bundle.doc.equipmentVehicleId ?? null}
            currentLabel={ptsView.equipmentLabel}
            options={ptsView.equipmentOptions}
            canManage={canManage && bundle.doc.status !== "archivado"}
          />
          <PtsSectionsCard
            documentId={id}
            sections={ptsMetadata.ptsSections ?? []}
            pages={ptsMetadata.ptsSectionPages ?? {}}
            notApplicable={ptsMetadata.ptsSectionsNotApplicable ?? {}}
            riskLinkCount={ptsView.status.linkCount}
            published={bundle.doc.status === "vigente"}
            canManage={canManage && bundle.doc.status !== "archivado"}
          />
        </>
      )}
      {isRiohs && (
        <RiohsChecklist documentId={id} currentVersionId={bundle.doc.currentVersionId} sections={riohsSections} pages={riohsPages} canManage={canManage} canDistribute={canDistribute} />
      )}
      {isRiohs && filingView?.version && (
        <RiohsFilingCard
          documentId={id}
          versionNumber={filingView.version.version}
          today={todayInChile()}
          canEdit={canEditFiling}
          filing={filingView.filing ? {
            consultationSentOn: filingView.filing.consultationSentOn,
            consultationRecipients: Array.isArray(filingView.filing.consultationRecipients)
              ? (filingView.filing.consultationRecipients as unknown[]).filter((item): item is string => typeof item === "string")
              : [],
            consultationMedium: filingView.filing.consultationMedium,
            observationsDueOn: filingView.filing.observationsDueOn,
            observationsSummary: filingView.filing.observationsSummary,
            observationsResolution: filingView.filing.observationsResolution,
            effectiveFrom: filingView.filing.effectiveFrom,
            dtFiledOn: filingView.filing.dtFiledOn,
            dtFilingReference: filingView.filing.dtFilingReference,
            dtEvidencePath: filingView.filing.dtEvidencePath,
            nextReviewDueOn: filingView.filing.nextReviewDueOn,
          } : null}
        />
      )}
      {isRiohs && currentVersion?.status === "vigente" && (
        <RiohsRolloutCard
          documentId={id}
          versionId={currentVersion.id}
          versionNumber={currentVersion.version}
          rows={rolloutRows}
          canDistribute={canDistribute}
        />
      )}
      <RiohsDocumentProvider isRiohs={isRiohs}>
      <DocumentDetailView
        bundle={bundle}
        userMap={userMap}
        worksiteMap={worksiteMap}
        linkEnrichment={{}}
        canManage={canManage}
        canArchive={canArchive}
        canSubmitReview={can(session, "prevention:docs:submit_review")}
        canReview={can(session, "prevention:docs:review")}
        canApprove={can(session, "prevention:docs:approve")}
        canPublish={can(session, "prevention:docs:publish")}
        canDistribute={canDistribute}
        canAck={can(session, "prevention:docs:ack")}
        canLink={can(session, "prevention:docs:link")}
        recipientOptions={recipientOptions}
        currentUserId={session.user.id}
        currentUserName={userMap[session.user.id]?.name ?? session.user.email ?? "Yo"}
      />
      </RiohsDocumentProvider>
    </PageContainer>
  )
}
