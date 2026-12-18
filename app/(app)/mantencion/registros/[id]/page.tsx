import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { PhotoGallery } from "@/components/mantencion/jefatura/registros/photo-gallery"
import { photoCaption } from "@/components/mantencion/jefatura/registros/photo-labels"
import { RecordActions } from "@/components/mantencion/jefatura/registros/record-actions"
import { RecordListNav } from "@/components/mantencion/jefatura/registros/record-list-nav"
import { CorrectiveSections, EquipmentSection, PreventiveSection, RecordAlerts, RecordDataSection } from "@/components/mantencion/jefatura/registros/record-sections"
import { RecordAside } from "@/components/mantencion/jefatura/registros/record-aside"
import { RecordStatusBadges } from "@/components/mantencion/jefatura/shared/record-badges"
import { isOwnRecord } from "@/lib/mantencion/record-review-batch"
import { can, canAny, requireAnyPermission } from "@/lib/auth/can"
import { HISTORY_PATH } from "@/lib/mantencion/history-view"
import { recordKindText } from "@/lib/mantencion/format"
import { canObserveRecord, viewerFromSession } from "@/lib/services/mantencion/access"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import { VEHICLE_FICHA_AREA_PERMISSIONS } from "@/lib/services/vehicle-ficha"
import { loadRecordDetail } from "@/lib/services/mantencion/records-detail"
import { correctionHref, parseRecordListContext, recordDetailHref, recordListHref, type RawSearchParams } from "@/lib/services/mantencion/records-filters"
import { loadRecordNeighbors, loadRecordWorkOrderLink } from "@/lib/services/mantencion/records-query"
import { formatDateTime } from "@/lib/utils"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Registro firmado" }

export default async function RecordDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<RawSearchParams> }) {
  let session
  try {
    session = await requireAnyPermission(["mant:records:view_own", "mant:records:view_worksite", "mant:records:view_all"])
  } catch {
    redirect("/forbidden")
  }
  const { id } = await params
  const viewer = viewerFromSession(session)
  // De qué lista se llegó (`?lista=`), si se llegó desde una: da el anterior y el siguiente y el «Volver».
  const context = parseRecordListContext(await searchParams)
  // `null` cubre «no existe» y «no es de tu alcance»: el mismo 404, sin confirmar que el id existe.
  const [detail, neighbors, workOrder] = await Promise.all([
    loadRecordDetail(viewer, id),
    context ? loadRecordNeighbors(viewer, context.query, id) : Promise.resolve(null),
    loadRecordWorkOrderLink(viewer, id),
  ])
  if (!detail) notFound()
  const listHref = context ? recordListHref(context.listQuery, neighbors?.position) : "/mantencion/registros"
  // «Marcar revisado y siguiente» sigue con el siguiente de ESA lista, calculado antes de marcar:
  // en «Por revisar» el registro revisado sale de la lista, y el siguiente sigue siendo el mismo.
  const queue = context
    ? { nextHref: neighbors?.next ? recordDetailHref(neighbors.next.id, context.listQuery) : null, listHref }
    : null

  const photos = detail.photos.map((photo, index) => ({
    id: photo.id,
    caption: photoCaption(detail.photos, index),
    alt: `${photoCaption(detail.photos, index)} del equipo ${detail.equipment.code}; el sello dibujado en la foto trae la fecha, la hora, el código y la patente`,
    stampedAt: photo.stampedAt,
    receivedAt: photo.receivedAt,
  }))
  const folio = detail.folio ?? "Sin folio"
  const equipmentName = `${detail.equipment.code}${detail.equipment.noPlate || detail.equipment.plate === detail.equipment.code ? "" : ` · ${detail.equipment.plate}`}`
  const voided = detail.status === "anulado"
  // La corrección sale de la app del mecánico: sólo la ofrece quien puede usarla y actúa sobre el registro.
  const correct = detail.canAct && can(session, "mant:app:use") ? correctionHref(detail.id, workOrder?.id ?? null) : null
  // Nadie revisa lo que firmó o ejecutó (UI-REG-4): donde iría «Marcar revisado», una línea dice por qué no está.
  const own = isOwnRecord({ registeredBy: detail.registeredById, executorUserId: detail.executorUserId }, session.user.id)
  const mayReview = detail.canAct && can(session, "mant:records:review")
  const mayVoid = detail.canAct && can(session, "mant:records:void")
  // La supervisión observa y revisa pero no anula: «Pedir anulación» avisa a quien sí puede (AR-10, D15).
  const mayRequestVoid = !mayVoid && detail.canAct && can(session, "mant:records:observe") && canObserveRecord(viewer, detail)
  const ownReviewNote = mayReview && own
    ? `${detail.registeredById === session.user.id ? "Lo registraste tú" : "Lo hiciste tú"}: lo revisa otra persona.`
    : null

  // La ficha es de quien tiene un área de Mantención (la regla de `/flota/[id]`); el historial, de quien ve registros de su faena o todos.
  // El mecánico (sólo «propios») no recibe ninguno de los dos enlaces.
  const fichaHref = canAny(session, ...VEHICLE_FICHA_AREA_PERMISSIONS.mantencion) ? vehicleFichaHref(detail.vehicleId, "mantencion") : null
  const historyHref = canAny(session, "mant:records:view_worksite", "mant:records:view_all")
    ? `${HISTORY_PATH}?${new URLSearchParams({ equipo: detail.vehicleId, periodo: "todo" })}`
    : null

  return (
    <PageContainer width="workbench">
      <PageHeader
        title={`${recordKindText(detail.kind, detail.schedule?.intervalValue ?? null, detail.unit)} · ${equipmentName}`}
        description={`${folio} · ${detail.worksiteName}`}
        breadcrumb={[
          { label: "Control operacional", href: "/control-operacional" },
          { label: "Mantención" },
          { label: "Registros firmados", href: listHref },
          { label: folio },
        ]}
        actions={
          // `key` por registro: al pasar al siguiente, el texto a medias de «Observar» no viaja con el componente (UI-REG-2).
          <RecordActions
            key={detail.id}
            recordId={detail.id}
            folio={detail.folio}
            status={detail.status}
            review={detail.review}
            canExport={can(session, "mant:export")}
            canObserve={detail.canAct && can(session, "mant:records:observe") && canObserveRecord(viewer, detail)}
            canReview={mayReview && !own}
            ownReviewNote={ownReviewNote}
            canVoid={mayVoid}
            canRequestVoid={mayRequestVoid}
            workOrderReturn={workOrder?.returnTransition ? { folio: workOrder.folio, transition: workOrder.returnTransition, canReturn: workOrder.canReturn === true } : null}
            correctHref={correct}
            queue={queue}
          />
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <RecordStatusBadges status={detail.status} review={detail.review} showPending />
          {detail.correctedBy && (
            <Link href={`/mantencion/registros/${detail.correctedBy.id}`} className="text-sm font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline">
              Corregido en {detail.correctedBy.folio ?? "otro registro"}
            </Link>
          )}
          {detail.correctsRecord && (
            <Link href={`/mantencion/registros/${detail.correctsRecord.id}`} className="text-sm font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline">
              Corrige a {detail.correctsRecord.folio ?? "un registro anulado"}
            </Link>
          )}
        </div>
        {context && <RecordListNav listHref={listHref} listQuery={context.listQuery} neighbors={neighbors} />}
      </div>

      {!detail.canAct && (
        <Callout tone="info" title="Trabajo hecho en otra faena" className="mb-4">
          <p>
            Este registro es de {detail.worksiteName}. Lo ves porque el equipo {detail.equipment.code} está hoy en tu faena y su hoja de vida lo acompaña.
            Observarlo, revisarlo o anularlo le corresponde a esa faena.
          </p>
        </Callout>
      )}

      {voided && detail.voided && (
        <Callout tone="danger" title="Este registro está anulado" className="mb-4">
          <p>No cuenta en las lecturas, el estado de los equipos ni los indicadores.</p>
          <p className="mt-1.5">Motivo: {detail.voided.reason}</p>
          <p className="mt-0.5">{detail.voided.userName} · {formatDateTime(detail.voided.createdAt)}</p>
          {/* Sin corrección, el camino a ella queda a la vista aunque se haya cerrado el diálogo de anular (UI-REG-20). */}
          {correct && !detail.correctedBy && (
            <Link href={correct} className="mt-2 inline-flex min-h-11 items-center font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-6">
              Crear registro corregido
            </Link>
          )}
        </Callout>
      )}

      <RecordAlerts detail={detail} canConfirmMilestone={detail.canAct && can(session, "mant:schedules:manage")} canVoid={mayVoid} canRequestVoid={mayRequestVoid} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Orden de lectura: lo que se hizo, luego los datos del registro y, al final, el equipo (el aviso va arriba). */}
        <div className="flex min-w-0 flex-col gap-4">
          {detail.kind === "P" ? <PreventiveSection detail={detail} /> : <CorrectiveSections detail={detail} workOrder={workOrder} />}
          <RecordDataSection detail={detail} />
          <EquipmentSection detail={detail} fichaHref={fichaHref} />
        </div>
        <RecordAside detail={detail} photos={<PhotoGallery photos={photos} />} historyHref={historyHref} />
      </div>
    </PageContainer>
  )
}
