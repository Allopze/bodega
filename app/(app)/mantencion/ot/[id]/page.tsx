import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { OtActions } from "@/components/mantencion/jefatura/ot/ot-actions"
import { OtAside } from "@/components/mantencion/jefatura/ot/ot-aside"
import { equipmentText, workOrderTypeText } from "@/components/mantencion/jefatura/ot/ot-labels"
import {
  OtHeaderSection, OtItemsSection, OtObservationsSection, OtPartsRequestsSection, OtProgressSection, OtRejectionNotice, OtRepairSection, OtWorkPerformedSection,
  OtTransferredNotice, OtVoidedNotice,
} from "@/components/mantencion/jefatura/ot/ot-sections"
import type { EntryReadings } from "@/components/mantencion/jefatura/ot/ot-entry-reading"
import { PARTS_NOTES_VIEW_PERMISSIONS } from "@/components/mantencion/jefatura/notas-pedido/parts-notes-format"
import { reservedUnusedNotice } from "@/components/mantencion/jefatura/notas-pedido/reserved-unused"
import { OtSyncRejectionsSection } from "@/components/mantencion/jefatura/ot/ot-sync-rejections"
import { can, canAny, requireAnyPermission } from "@/lib/auth/can"
import { logger } from "@/lib/logger"
import { viewerFromSession } from "@/lib/services/mantencion/access"
import { loadFleet } from "@/lib/services/mantencion/fleet"
import { PARTS_NOTE_OT_STATUSES } from "@/lib/services/mantencion/parts-notes/create"
import { loadWorkOrderPartsOverview } from "@/lib/services/mantencion/parts-notes/query"
import { listSyncRejections } from "@/lib/services/mantencion/sync-rejections"
import { closureBlockerItems } from "@/lib/mantencion/parts-notes-closure"
import { loadWorkOrderRecordForm } from "@/lib/services/mantencion/web-record"
import { suggestedMechanicsForOrders } from "@/lib/services/mantencion/requests/suggested-mechanic"
import { listAssignableMechanics, listExecutionWorksiteOptions, loadWorkOrderDetail, loadWorkOrderEntryCatalogs } from "@/lib/services/mantencion/work-orders/query"
import { getOperationalSettings } from "@/lib/services/system-settings"
import { VEHICLE_FICHA_AREA_PERMISSIONS } from "@/lib/services/vehicle-ficha"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Orden de trabajo" }

/**
 * Las lecturas del equipo con que «Registrar ingreso» dice la última y valida la que se escribe (lo mismo que la app del
 * mecánico). Se lee del mismo estado de flota que usa el registro desde el PC. Si el equipo ya no está activo en el módulo
 * o la consulta falla, el diálogo sigue: lee bien el número, sólo que sin compararlo.
 */
async function loadEntryReadings(vehicleId: string): Promise<EntryReadings | null> {
  try {
    const [row] = await loadFleet({ scope: "all", vehicleIds: [vehicleId], includeRetired: false })
    if (!row) return null
    return {
      readings: row.readings,
      initial: row.initialReading ? { value: row.initialReading.value, date: row.initialReading.date, source: "Lectura inicial" } : null,
    }
  } catch (error) {
    logger.warn("[mantencion-ot] lecturas del equipo para el ingreso fallaron", error)
    return null
  }
}

export default async function WorkOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  let session
  try {
    session = await requireAnyPermission(["mant:ot:view_worksite", "mant:ot:view_all", "mant:ot:execute"], "/mantencion/ot")
  } catch {
    redirect("/forbidden")
  }
  const { id } = await params
  // `null` cubre «no existe» y «fuera de tu alcance»: el mismo 404, sin confirmar que el id existe.
  const viewer = viewerFromSession(session)
  const detail = await loadWorkOrderDetail(viewer, id)
  if (!detail) notFound()

  const allowed = new Set(detail.allowedTransitions)
  const needsEntryCatalogs = allowed.has("start") || (detail.canEditExecution && !!detail.entry)
  // El PDF y la hoja imprimible exigen ver la OT (expone el trabajo enlazado): el
  // mecánico que sólo ejecuta ve la OT y sus acciones, pero no el botón de descarga.
  const canDownloadPdf = can(session, "mant:ot:view_worksite") || can(session, "mant:ot:view_all")
  // «Solicitar compra» precarga equipo, faena y OT en la solicitud (contrato de `/solicitudes/nueva`). Sólo con
  // permiso para crear y mientras la OT siga abierta: una cerrada o anulada ya no recibe repuestos. La solicitud
  // vuelve a validarlo; esto sólo decide si se ofrece. Con `view_own` el enlace a una solicitud ajena daría 404,
  // así que el código sólo es enlace con `view_all`.
  const partsRequestHref = can(session, "repuestos:create") && detail.status !== "cerrada" && detail.status !== "anulada"
    ? `/solicitudes/nueva?tipo=repuestos&ot=${detail.id}`
    : null
  // «Pedir repuestos» abre la nota de pedido de la OT (UI-NP-11): la misma ventana que «Solicitar compra», con el permiso de notas.
  // Los estados salen de la misma constante que el alta de la nota (`PARTS_NOTE_OT_STATUSES`): en «Por asignar», «Por recibir» o
  // «Por conformidad» el servidor la rechazaría y el formulario abriría sin la orden (SIM-OT-11).
  const canCreateNotes = can(session, "mant:np:create")
  const orderOpen = detail.status !== "cerrada" && detail.status !== "anulada"
  const acceptsPartsNote = PARTS_NOTE_OT_STATUSES.includes(detail.status)
  const partsNoteHref = canCreateNotes && acceptsPartsNote ? `/mantencion/notas-pedido/nueva?ot=${detail.id}` : null
  // En las demás etapas abiertas no hay enlace. Sin mecánico («Por asignar») una línea dice cuándo se piden; con el trabajo
  // terminado ya no hay nada que pedir y no se dice nada.
  const partsNoteNotYet = canCreateNotes && orderOpen && detail.status === "solicitada"
  // La identidad del equipo enlaza a su ficha de Mantención sólo a quien la puede abrir (UI-TRV-2; la ficha lo exige en el servidor).
  const equipmentHref = canAny(session, ...VEHICLE_FICHA_AREA_PERMISSIONS.mantencion) ? `/flota/${detail.vehicleId}/mantencion` : null
  const canOpenRequests = can(session, "repuestos:view_all")
  // El nombre del repuesto enlaza a su ficha del catálogo sólo con `repuestos:catalog` (la ficha lo exige en el servidor).
  const canOpenSpareParts = can(session, "repuestos:catalog")
  // Los catálogos sólo se consultan cuando el usuario puede usarlos.
  const needsClassificationForm = detail.canEditRequest || detail.canReclassify
  // Notas de pedido de la OT: quien las ve en la bandeja (`PARTS_NOTES_VIEW_PERMISSIONS`, con el alcance que pone el servidor) las abre desde aquí; quien administra libera reservas.
  const canOpenNotes = canAny(session, ...PARTS_NOTES_VIEW_PERMISSIONS)
  const canManageNotes = can(session, "mant:np:manage")
  // El resumen también alimenta los chips del registro web y el aviso al conformar o anular, así que se pide si se
  // puede ver o registrar. Si falla, la OT se muestra igual con lo de siempre: no se cae la página por esta sección.
  const wantsOverview = canOpenNotes || detail.canRegisterRecord
  const [mechanics, suggestedMechanics, entryCatalogs, entryReadings, recordForm, executionWorksites, settings, partsOverview, syncRejections] = await Promise.all([
    allowed.has("assign") ? listAssignableMechanics() : Promise.resolve(null),
    // Pedida desde la app (MEC-OT-REQ, D26): «Asignar» trae elegido a quien la pidió. Sólo mientras nadie la tenga: reasignar no sugiere.
    allowed.has("assign") && !detail.assignedToUserId ? suggestedMechanicsForOrders([detail.id]) : Promise.resolve(null),
    // Con el taller propio del ingreso (si lo hay): al corregirlo, uno ya desactivado llega con su faena para el aviso.
    needsEntryCatalogs
      ? loadWorkOrderEntryCatalogs({ currentWorkshopId: detail.entry?.workshopKind === "interno" ? detail.entry.workshopId : null })
      : Promise.resolve(null),
    needsEntryCatalogs ? loadEntryReadings(detail.vehicleId) : Promise.resolve(null),
    detail.canRegisterRecord ? loadWorkOrderRecordForm(viewer, detail) : Promise.resolve(null),
    // «Editar orden» y «Corregir tipo de acción» eligen la faena de ejecución y marcan el tipo de acción como obligatorio.
    needsClassificationForm ? listExecutionWorksiteOptions() : Promise.resolve(null),
    needsClassificationForm ? getOperationalSettings() : Promise.resolve(null),
    wantsOverview
      ? loadWorkOrderPartsOverview(viewer, detail.id).catch((error: unknown) => {
          logger.warn("[mantencion-ot] resumen de repuestos falló", error)
          return null
        })
      : Promise.resolve(null),
    // Lo que el teléfono intentó mandar para esta orden y la plataforma no aceptó (MEC-REJ-1). Si falla, la OT se muestra igual.
    listSyncRejections(viewer, { workOrderId: detail.id, limit: 20 })
      .then((result) => result.rows)
      .catch((error: unknown) => {
        logger.warn("[mantencion-ot] envíos rechazados del teléfono fallaron", error)
        return []
      }),
  ])
  // «Registrar salida» se precarga con lo que dicen los registros vigentes de la orden (SIM-OT-5): sólo quien puede registrarla.
  const exitSuggestion = allowed.has("finish") ? detail.linkedWorkSummary : null
  const requestItems = (kind: "anexo" | "mantencion") => detail.items.filter((item) => item.origin === "solicitud" && item.kind === kind).map((item) => item.description)

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={`${detail.folio} · ${equipmentText(detail)}`}
        description={`${workOrderTypeText(detail)} · ${detail.worksiteName}`}
        breadcrumb={[
          { label: "Control operacional", href: "/control-operacional" },
          { label: "Mantención" },
          { label: "Órdenes de trabajo", href: "/mantencion/ot" },
          { label: detail.folio },
        ]}
        actions={(
          <OtActions
            workOrderId={detail.id}
            folio={detail.folio}
            version={detail.version}
            status={detail.status}
            allowedTransitions={detail.allowedTransitions}
            canEditExecution={detail.canEditExecution}
            unit={detail.unit}
            entry={detail.entry}
            estimatedDeliveryDate={detail.estimatedDeliveryDate}
            items={detail.items}
            assignedToUserId={detail.assignedToUserId}
            suggestedMechanicId={suggestedMechanics?.get(detail.id) ?? null}
            mechanics={mechanics}
            equipmentWorksite={{ id: detail.equipmentWorksiteId, name: detail.equipmentWorksiteName }}
            executionWorksite={detail.executionWorksiteId ? { id: detail.executionWorksiteId, name: detail.executionWorksiteName ?? detail.worksiteName } : { id: detail.worksiteId, name: detail.worksiteName }}
            entryCatalogs={entryCatalogs}
            entryReadings={entryReadings}
            actorName={session.user.name ?? ""}
            actorUserId={session.user.id}
            pdfHref={`/api/mantencion/ot/${detail.id}/pdf`}
            canDownloadPdf={canDownloadPdf}
            repair={detail.repair}
            maintenance={detail.maintenance}
            needsLinkedRecord={detail.needsLinkedRecord}
            recordForm={recordForm}
            canEditRequest={detail.canEditRequest}
            canReclassify={detail.canReclassify}
            executionWorksites={executionWorksites}
            actionTypeRequired={settings?.mantencionActionTypeRequired === 1}
            reservedUnused={partsOverview ? reservedUnusedNotice(partsOverview.available) : null}
            hasInspectionCapa={detail.inspectionFinding?.capaActionId != null}
            exitAt={detail.exit?.exitAt ?? null}
            receivedAt={detail.reception?.receivedAt ?? null}
            availableParts={partsOverview?.available}
            exitSuggestion={exitSuggestion}
            closureBlockers={closureBlockerItems({ work: detail.closureBlockers, mechanicName: detail.assignedToName, notes: detail.pendingNotes ?? [], notesCount: detail.pendingNotesCount })}
            request={{
              equipmentLabel: equipmentText(detail),
              worksiteId: detail.worksiteId,
              worksiteName: detail.worksiteName,
              repair: detail.repair,
              maintenance: detail.maintenance,
              requestDate: detail.requestDate,
              requesterName: detail.requesterName,
              repairDescription: detail.repairDescription,
              observations: detail.observations,
              actionType: detail.actionType,
              specialties: detail.specialties,
              executionWorksiteId: detail.executionWorksiteId,
              affectedSystems: detail.affectedSystems,
              canKeepWorking: detail.canKeepWorking,
              // En «Editar orden» no se muestra el dibujo del equipo, sólo los botones de las partes.
              equipment: { code: detail.equipmentCode, drawingKey: null, tracked: detail.equipmentTracked },
              annexItems: requestItems("anexo"),
              maintenanceItems: requestItems("mantencion"),
              laborHours: detail.laborHours,
              workPerformed: detail.workPerformed,
              diagnosis: detail.diagnosis,
              hasExit: detail.exit !== null,
            }}
          />
        )}
      />

      <OtVoidedNotice detail={detail} />
      <OtTransferredNotice detail={detail} />
      <OtRejectionNotice detail={detail} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <OtProgressSection detail={detail} />
          <OtSyncRejectionsSection rows={syncRejections} />
          {/* Lo pedido —qué falla y qué se encargó— va justo bajo «Avance»; los datos de la orden, después (crítica 2026-12-01, P2). */}
          <OtRepairSection detail={detail} />
          <OtItemsSection detail={detail} kind="anexo" />
          <OtItemsSection detail={detail} kind="mantencion" />
          <OtObservationsSection detail={detail} />
          <OtHeaderSection detail={detail} equipmentHref={equipmentHref} />
          <OtPartsRequestsSection
            detail={detail}
            canOpenRequests={canOpenRequests}
            canOpenSpareParts={canOpenSpareParts}
            partsRequestHref={partsRequestHref}
            partsNoteHref={partsNoteHref}
            partsNoteNotYet={partsNoteNotYet}
            overview={partsOverview}
            canOpenNotes={canOpenNotes}
            canManageNotes={canManageNotes}
          />
          <OtWorkPerformedSection detail={detail} />
        </div>
        <OtAside detail={detail} canOpenNotes={canOpenNotes} />
      </div>
    </PageContainer>
  )
}
