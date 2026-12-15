import type { Metadata } from "next"
import { ExportLink } from "@/components/ui/export-button"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ArrowLeft, LockKeyOpen } from "@phosphor-icons/react/dist/ssr"
import { can, requirePermission } from "@/lib/auth/can"
import { auditIncidentSensitiveAccess } from "@/lib/services/prevention-incident-access"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { addDaysToPlainDate, cn, formatDateTime, todayInChile } from "@/lib/utils"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/field"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import {
  INCIDENT_EVENT_LABELS,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  incidentChangeLabel,
  incidentStatusBadgeVariant,
  incidentStatusLabel,
  NOTIFICATION_CHANNEL_LABELS,
  hasOverdueNotice,
  isImmediateNoticeType,
  isNoticeDone,
  noticeTimingLabel,
  notificationLaneLabel,
  notificationStatusLabel,
  suspensionLabel,
  type NotificationChannel,
} from "@/lib/prevention/incidents"
import { EmergencyCallCard, FoldedEmergencyCallCard } from "@/components/prevention/emergency-call-card"
import { getPreventionCompanyProfile } from "@/lib/services/system-settings"
import {
  getPreventionIncidentDetail,
  getPreventionIncidentRe20SensitivePayload,
  getPreventionIncidentRe20Workspace,
  listIncidentDiffusions,
  listIncidentFollowups,
  listIncidentOnePageDiffusions,
  listIncidentNotificationResponsibles,
  listIncidentRe20Participants,
  listIncidentTransitionIssues,
  type IncidentStatus,
} from "@/lib/services/prevention-incidents"
import { listWorksiteAssignableUsers } from "@/lib/services/prevention-capa"
import type { Re20PublicData } from "@/lib/services/prevention-incident-re20-schema"
import { IncidentWorkflowPanel } from "./incident-workflow-panel"
import { isCommitteeOnlyUser } from "@/lib/services/incident-committee-only"
import { Re20WorkspaceShell } from "./re20/re20-workspace-shell"
import { re20ChangeSummary } from "./re20/workspace-data"
import { SensitivePersonForm } from "./sensitive-person-form"
import { IncidentPeopleEditor } from "./incident-people-editor"
import { DiepSection } from "./_components/diep-section"
import { CphsRulingCard } from "./_components/cphs-ruling-card"
import { listIncidentRoster } from "@/lib/services/prevention-incident-people"
import { Re20PwaRegister } from "@/components/pwa/re20-pwa-register"
import { cardSurface } from "@/components/ui/card"

export const metadata: Metadata = { title: "Detalle de incidente" }

type PageProps = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ sensitive?: string; purpose?: string; etapa?: string }>
}

function dateTime(value: string | null) {
  return value ? formatDateTime(value) : "—"
}

export default async function IncidentDetailPage({ params, searchParams }: PageProps) {
  const { id } = await params
  const query = await searchParams
  let session
  try { session = await requirePermission("prevention:incidents:view") }
  catch { redirect(`/forbidden?desde=${encodeURIComponent("/prevencion/incidentes")}`) }
  const access = { ctx: { userId: session.user.id }, scope: resolveWorksiteScope(session), permissions: session.user.permissions, roles: session.user.roles ?? [] }
  // Sin `view_sensitive`, un enlace con `?sensitive=1` (compartido por alguien que sí lo tiene)
  // devolvía 404 del caso entero; se muestra la vista normal con el velo y el servicio sigue
  // sin entregar nada reservado.
  const askedSensitive = query.sensitive === "1" && Boolean(query.purpose?.trim())
  const requestSensitive = askedSensitive && can(session, "prevention:incidents:view_sensitive")
  let bundle
  try {
    bundle = await getPreventionIncidentDetail({
      incidentId: id,
      access,
      includeSensitive: requestSensitive,
      purpose: query.purpose,
    })
  } catch {
    notFound()
  }
  if (!bundle) notFound()
  // El intento sin permiso no abre nada, pero queda auditado como «denegado», con su propósito.
  if (askedSensitive && !requestSensitive) {
    await auditIncidentSensitiveAccess({
      access, incidentId: id, worksiteId: bundle.incident.worksiteId,
      purpose: query.purpose?.trim() ?? "", outcome: "denied", reasonCode: "permission",
    })
  }
  const canConfigureRe20 = can(session, "prevention:incidents:configure_re20")
  const re20 = await getPreventionIncidentRe20Workspace({ incidentId: id, access, includeInactiveOptions: canConfigureRe20 })
  if (!re20) notFound()
  const canSensitive = can(session, "prevention:incidents:view_sensitive")
  // INC-05: agregar o corregir personas (sexo incluido) mientras el expediente siga abierto.
  const canEditPeople = bundle.incident.status !== "closed" && (can(session, "prevention:incidents:report") || can(session, "prevention:incidents:triage") || can(session, "prevention:incidents:investigate"))
  const peopleRoster = canEditPeople ? await listIncidentRoster([bundle.incident.worksiteId]) : []
  const defaultEmployer = bundle.incident.companyName ?? ""
  let re20Sensitive: Record<string, unknown> | null = null
  let re20SensitiveError: string | null = null
  if (requestSensitive && canSensitive) {
    try {
      const loaded = await getPreventionIncidentRe20SensitivePayload({ incidentId: id, purpose: query.purpose ?? "", access }) as (Record<string, unknown> & { declarations?: Array<Record<string, unknown>>; historicalStatements?: Array<Record<string, unknown>> }) | null
      if (loaded) {
        const declarations = loaded.declarations ?? []
        const known = new Set(declarations.map((entry) => String(entry.id)))
        const historic = (loaded.historicalStatements ?? []).filter((entry) => !known.has(String(entry.id))).map((entry) => ({
          id: String(entry.id),
          kind: entry.kind,
          name: entry.name,
          role: entry.role,
          statement: entry.statement,
          reserveIdentity: false,
          attachmentReferences: [],
          signedAt: entry.createdAt,
        }))
        re20Sensitive = { ...loaded, declarations: [...declarations, ...historic] }
      }
    } catch (error) {
      re20SensitiveError = error instanceof Error ? error.message : "No se pudo abrir la información sensible RE-20."
      re20Sensitive = null
    }
  }
  const incident = bundle.incident
  // Una sola hora de referencia para todos los cálculos de plazo de la página (INC-18).
  const nowMs = new Date().getTime()
  const hasOverdue = hasOverdueNotice(bundle.notifications, nowMs)
  const pendingImmediateNotice = bundle.notifications.some((lane) => isImmediateNoticeType(lane.notificationType) && !isNoticeDone(lane))
  // INC-01: «Llamar a Prevención» en la tarjeta, si Prevención declaró su teléfono en Departamento.
  const preventionPhone = pendingImmediateNotice ? (await getPreventionCompanyProfile().catch(() => null))?.preventionPhone || null : null
  const restartLane = bundle.notifications.find((lane) => lane.notificationType === "restart_authorization")
  const responsibles = can(session, "prevention:incidents:triage")
    ? await listIncidentNotificationResponsibles(access, incident.worksiteId)
    : []
  // AR-4: el responsable de la CAPA del incidente se elige entre quien puede cumplirla; la medida de la investigación sin CAPA la precarga.
  const capaAssignees = can(session, "prevention:capa:manage")
    ? await listWorksiteAssignableUsers({ worksiteId: incident.worksiteId, scope: access.scope, context: { sourceType: "incident", sourceId: incident.id } })
    : []
  // Una medida ya tiene su CAPA si quedó vinculada (`capaId`) o si la CAPA manual la nombró como origen (`sourceItemId`).
  const re20Data = re20.workspace?.data as Re20PublicData | undefined
  const coveredMeasureIds = new Set(bundle.capa.map((action) => action.sourceItemId?.replace(/^re20-measure:/, "")))
  const openMeasure = re20Data?.measures?.find((measure) => !measure.capaId && !coveredMeasureIds.has(measure.id) && measure.description.trim().length >= 3)
  const openMeasureRoot = openMeasure?.rootCauseId
    ? re20Data?.causalTree.events.find((event) => event.id === openMeasure.rootCauseId)?.description.trim() || null
    : null
  const capaPrefill = openMeasure
    ? { measureId: openMeasure.id, finding: openMeasureRoot ?? openMeasure.description, actionDescription: openMeasure.description, responsibleUserId: openMeasure.responsibleUserId ?? null }
    : null
  // IR-5: lo que falta para el paso siguiente del caso, con la misma regla y los mismos hechos que valida el servidor.
  const transition = await listIncidentTransitionIssues({ incidentId: id, access })
  const canExport = can(session, "prevention:incidents:export")
  // D16: «No lo sé» en el reporte quedó en la historia (`reported.potentialUnsure`); el potencial guardado es Baja, no una evaluación.
  // Tras el triage Prevención ya lo evaluó: la marca deja de aplicar.
  const potentialUnsure = !bundle.history.some((item) => item.changeType === "triage")
    && bundle.history.some((item) => item.changeType === "reported" && (item.changeSet as { potentialUnsure?: unknown } | null)?.potentialUnsure === true)
  const re20People = await listIncidentRe20Participants(access, incident.worksiteId)
  const re20UpdatedBy = re20.workspace?.updatedByUserId ? re20People.find((person) => person.id === re20.workspace?.updatedByUserId)?.name ?? null : null
  const personName = (id: string | null | undefined) => (id ? re20People.find((person) => person.id === id)?.name ?? null : null)
  const [shiftDiffusionRows, followupRows, onePageRows] = await Promise.all([
    listIncidentDiffusions(incident.id),
    listIncidentFollowups(incident.id),
    listIncidentOnePageDiffusions(incident.id),
  ])
  const diffusions = shiftDiffusionRows.map((d) => ({
    id: d.id,
    kind: d.kind as "shift" | "corrective_measures",
    summary: d.summary,
    status: d.status as "pending_confirmation" | "confirmed",
    markedAt: d.markedAt,
    confirmedAt: d.confirmedAt,
    markedByUserId: d.markedByUserId,
    markedByName: personName(d.markedByUserId),
    confirmedByName: personName(d.confirmedByUserId),
  }))
  const followups = followupRows.map((row) => ({
    id: row.id,
    kind: (row.kind === "damage" ? "damage" : "accident") as "accident" | "damage",
    followupDate: row.followupDate,
    note: row.note,
    measureId: row.measureId ?? null,
    implementedAt: row.implementedAt ?? null,
    verified: Boolean(row.verified),
    effective: Boolean(row.effective),
    verifierUserId: row.verifierUserId ?? null,
    verifiedAt: row.verifiedAt ?? null,
    residualRisk: row.residualRisk ?? null,
    lostDays: row.lostDays ?? null,
    lossDescription: row.lossDescription ?? null,
    createdAt: row.createdAt,
  }))
  const onePageDiffusions = [...onePageRows]
    .sort((a, b) => b.diffusedAt.localeCompare(a.diffusedAt))
    .map((row) => ({ id: row.id, diffusedAt: row.diffusedAt, createdByName: personName(row.createdByUserId) }))
  // UIUX-30: el plazo de la acción CAPA se calcula en días civiles de Chile.
  // `toISOString()` medía en UTC y después de las 20:00 sumaba un día.
  const defaultTargetDate = addDaysToPlainDate(todayInChile(incident.updatedAt), 7)

  // IR-9: quien entra como integrante del Comité Paritario abre en su parte (etapa 7) y no trabaja las etapas 1 a 6.
  // F106: «sólo del comité» es la regla de la cola y del aviso «Te toca» (`committeeOnlyUserSql`): quien además investiga
  // por otro rol (`jefe_terreno`, `supervisor_terreno`) sigue abriendo en el primer paso pendiente. Sin el rol `cphs`
  // en la sesión no se consulta nada.
  const committeeView = (session.user.roles ?? []).includes("cphs") && await isCommitteeOnlyUser(session.user.id)

  return (
    <PageContainer width="workbench">
      <Re20PwaRegister />
      <PageHeader
        title={incident.code}
        description={`${INCIDENT_EVENT_LABELS[incident.eventType] ?? incident.eventType} · ${bundle.worksiteName}`}
        breadcrumb={<Breadcrumbs items={[{ label: "Inicio", href: "/dashboard" }, { label: "Prevención", href: "/prevencion" }, { label: "Incidentes", href: "/prevencion/incidentes" }, { label: incident.code }]} />}
        actions={<div className="flex gap-2">
          <Button asChild variant="secondary"><Link href="/prevencion/incidentes"><ArrowLeft className="size-4" />Bandeja</Link></Button>
          {canExport && <ExportLink href={`/api/prevencion/incidentes/${incident.id}/expediente`} label="Expediente Excel" size="default" />}
        </div>}
      />

      <div className="space-y-5">
        {/* Trazabilidad: el código aleatorio previo a la serie EV-AAAA-NNNN sigue
            citado en notificaciones, tareas CAPA y documentos ya emitidos. */}
        {incident.legacyCode && (
          <p className="text-xs text-[var(--color-text-subtle)]">Código anterior: {incident.legacyCode}</p>
        )}
        {/* INC-01: grave o fatal con aviso a la autoridad pendiente: qué hacer y a quién llamar, arriba de todo. */}
        {pendingImmediateNotice && !committeeView && <EmergencyCallCard variant="detail" preventionPhone={preventionPhone} />}
        <section className={cn(cardSurface(), "grid gap-4 p-4 md:grid-cols-2 lg:grid-cols-4")}>
          <div><p className="text-eyebrow">Estado</p><MetaBadge meta={{ label: `${INCIDENT_STATUS_LABELS[incident.status as IncidentStatus] ?? incident.status}`, variant: incidentStatusBadgeVariant(incident.status) }} className="mt-2" /></div>
          <div><p className="text-eyebrow">Ocurrencia</p><p className="mt-2 text-sm font-medium">{dateTime(incident.occurredAt)}</p></div>
          <div><p className="text-eyebrow">Gravedad real</p><p className="mt-2 text-sm font-medium">{INCIDENT_SEVERITY_LABELS[incident.actualSeverity] ?? incident.actualSeverity}</p></div>
          <div>
            <p className="text-eyebrow">Avisos legales</p>
            <p className={`mt-2 text-sm font-medium ${hasOverdue ? "text-[var(--color-danger)]" : ""}`}>
              {bundle.notifications.length === 0 ? "No hay avisos obligatorios" : hasOverdue ? "Hay avisos atrasados" : pendingImmediateNotice ? "Aviso inmediato pendiente" : "Sin avisos atrasados"}
            </p>
          </div>
        </section>

        {/* El expediente RE-20 es el trabajo principal del caso: va a ancho completo,
            antes del ciclo de vida y sus carriles, para que el árbol de causas tenga espacio. */}
        <Re20WorkspaceShell
          incident={{
            id: incident.id,
            code: incident.code,
            companyName: incident.companyName,
            location: incident.location,
            // ISO: los datos reservados del RE-20 validan fechas ISO 8601 y Postgres entrega otro formato.
            occurredAt: new Date(incident.occurredAt).toISOString(),
            knownAt: new Date(incident.knownAt).toISOString(),
            potentialSeverity: incident.potentialSeverity,
            potentialUnsure,
            narrative: incident.initialNarrative,
            status: incident.status,
            actualSeverity: incident.actualSeverity,
            eventType: incident.eventType,
            isFatalOrSerious: incident.isFatalOrSerious,
            worksiteName: bundle.worksiteName,
            version: incident.version,
          }}
          workspace={re20.workspace ? { version: re20.workspace.version, data: re20.workspace.data, updatedAt: re20.workspace.updatedAt, updatedByName: re20UpdatedBy } : null}
          policy={re20.policy}
          options={re20.options.map((option) => ({ category: option.category, code: option.code, name: option.name, isActive: option.isActive, sortOrder: "sortOrder" in option ? option.sortOrder : null }))}
          qualityReviews={re20.qualityReviews.map((review) => ({ ...review, reviewerName: personName(review.reviewerUserId) }))}
          legacyInvestigation={bundle.investigation ? {
            methodology: bundle.investigation.methodology,
            preliminaryReportText: bundle.investigation.preliminaryReportText,
            preliminaryReportAt: bundle.investigation.preliminaryReportAt,
            conclusions: bundle.investigation.conclusions,
            immediateCauses: bundle.investigation.immediateCauses,
            basicCauses: bundle.investigation.basicCauses,
            organizationalCauses: bundle.investigation.organizationalCauses,
          } : null}
          sensitivePayload={re20Sensitive}
          sensitiveLoadError={re20SensitiveError}
          permissions={{
            canInvestigate: can(session, "prevention:incidents:investigate"),
            canSensitive,
            canNotify: can(session, "prevention:incidents:notify"),
            canReview: can(session, "prevention:incidents:review_quality"),
            canConfigure: canConfigureRe20,
            // D17: confirmar la difusión (etapa 6) también se puede después del cierre.
            canConfirmDiffusion: can(session, "prevention:incidents:diffuse"),
          }}
          currentUser={{ id: session.user.id, name: session.user.name ?? session.user.email ?? "Usuario" }}
          userId={session.user.id}
          people={re20People}
          involvedPeople={bundle.people.map((person) => ({ id: person.id, displayLabel: person.displayLabel, relationshipType: person.relationshipType, employerName: person.employerName ?? null }))}
          diffusions={diffusions}
          followups={followups}
          renderedAt={new Date().toISOString()}
          onePageDiffusions={onePageDiffusions}
          notifications={bundle.notifications.map((item) => ({ notificationType: item.notificationType, status: item.status, deadlineAt: item.deadlineAt, sentAt: item.sentAt, evidenceReference: item.evidenceReference }))}
          capa={bundle.capa.map((item) => ({ id: item.id, code: item.code, status: item.status }))}
          initialPurpose={query.purpose ?? ""}
          initialStage={query.etapa ?? null}
          committeeView={committeeView}
        />

        {/* F101: al integrante del Comité (que no hace el aviso por teléfono) la tarjeta roja no le tapa «Tu parte»: queda plegada. */}
        {pendingImmediateNotice && committeeView && <FoldedEmergencyCallCard preventionPhone={preventionPhone} />}

        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(18rem,0.55fr)]">
          <div className="space-y-5">
            <section className={cn(cardSurface(), "p-4")}>
              <h2 className="font-semibold">Reporte inicial</h2>
              <dl className="mt-3 grid gap-3 text-sm md:grid-cols-2">
                <div><dt className="text-[var(--color-text-subtle)]">Empresa</dt><dd>{incident.companyName}</dd></div>
                <div><dt className="text-[var(--color-text-subtle)]">Lugar</dt><dd>{incident.location}</dd></div>
                <div><dt className="text-[var(--color-text-subtle)]">Conocimiento</dt><dd>{dateTime(incident.knownAt)}</dd></div>
                <div><dt className="text-[var(--color-text-subtle)]">Reportante</dt><dd>{bundle.reporterName}</dd></div>
              </dl>
              <p className="mt-4 whitespace-pre-wrap text-sm">{incident.initialNarrative}</p>
              {incident.immediateMeasures && <div className="mt-4 rounded-lg bg-[var(--color-surface-2)] p-3"><p className="text-eyebrow">Medidas inmediatas</p><p className="mt-1 whitespace-pre-wrap text-sm">{incident.immediateMeasures}</p></div>}
              {incident.isFatalOrSerious && incident.eventType !== "commute_accident" && (
                <div className="mt-3 text-sm font-semibold text-[var(--color-danger)]">
                  <p>
                    Grave o fatal ·{" "}
                    {incident.operationsSuspended
                      ? suspensionLabel({ suspendedAt: incident.suspendedAt, suspendedByName: incident.suspendedByName }, formatDateTime)
                      : "la operación ya reanudó"}
                  </p>
                  {restartLane?.restartAuthorizedAt && (
                    <p className="mt-1 text-[var(--color-text)]">
                      Reinicio autorizado el {formatDateTime(restartLane.restartAuthorizedAt)}{restartLane.administratorName ? ` por ${restartLane.administratorName}` : ""}.
                    </p>
                  )}
                </div>
              )}
            </section>

            <IncidentWorkflowPanel
              incident={{ ...incident, potentialUnsure }}
              notifications={bundle.notifications}
              capa={bundle.capa}
              transition={transition}
              capaAssignees={capaAssignees}
              capaPrefill={capaPrefill}
              people={bundle.people}
              responsibles={responsibles}
              permissions={session.user.permissions}
              defaultTargetDate={defaultTargetDate}
              renderedAt={new Date(nowMs).toISOString()}
              currentUserName={session.user.name ?? ""}
            />

            {/* INC-07: la enfermedad profesional lleva DIEP (agente, puesto y exposición), no DIAT. */}
            {incident.eventType === "suspected_occupational_disease" && <DiepSection incidentId={incident.id} />}

            <CphsRulingCard incidentId={incident.id} />
          </div>

          <aside className="space-y-5">
            <section className={cn(cardSurface(), "p-4")}>
              <h2 className="font-semibold">Avisos legales</h2>
              {bundle.notifications.length === 0 ? <p className="mt-2 text-sm text-[var(--color-text-subtle)]">Este tipo de evento no exige DIAT, DIEP ni aviso a la autoridad.</p> : <ul className="mt-3 space-y-3">{bundle.notifications.map((lane) => {
                const timing = noticeTimingLabel(lane, incident.knownAt, nowMs)
                const channel = lane.channel ? NOTIFICATION_CHANNEL_LABELS[lane.channel as NotificationChannel] ?? null : null
                return (
                  <li key={lane.id} className="border-b border-[var(--color-border)] pb-3 last:border-0">
                    <div className="flex justify-between gap-2"><strong className="text-sm">{notificationLaneLabel(lane.notificationType)}</strong><MetaBadge meta={{ label: notificationStatusLabel(lane.status), variant: lane.status === "overdue" ? "danger" : lane.status === "pending" ? "warning" : "success" }} /></div>
                    <p className={`mt-1 text-xs ${timing.tone === "late" ? "font-medium text-[var(--color-danger-ink)]" : "text-[var(--color-text-subtle)]"}`}>{timing.text}</p>
                    {lane.sentAt && <p className="mt-1 text-xs">Hora del aviso: {dateTime(lane.sentAt)}{channel ? ` · ${channel}` : ""}{lane.notifiedByName ? ` · avisó ${lane.notifiedByName}` : ""}{lane.receivedByName ? ` · recibió ${lane.receivedByName}` : ""}</p>}
                    {lane.evidenceReference && <p className="mt-1 break-all text-xs">Folio o referencia: {lane.evidenceReference}</p>}
                  </li>
                )
              })}</ul>}
            </section>

            <section id="incident-people" className={cn(cardSurface(), "p-4")}>
              <h2 className="font-semibold">Personas involucradas</h2>
              <IncidentPeopleEditor
                incidentId={incident.id}
                people={bundle.people.map((person) => ({ id: person.id, workerId: person.workerId, displayLabel: person.displayLabel, employerName: person.employerName, sex: person.sex, relationshipType: person.relationshipType }))}
                roster={canEditPeople ? peopleRoster : []}
                defaultEmployer={defaultEmployer}
                canEdit={canEditPeople}
              />
              {canSensitive && !requestSensitive && <form method="get" className="mt-4 space-y-2"><input type="hidden" name="sensitive" value="1" /><Label htmlFor="sensitive-purpose">Propósito de acceso</Label><Input id="sensitive-purpose" name="purpose" required minLength={3} maxLength={300} placeholder="Investigación del incidente…" /><Button type="submit" variant="secondary" size="sm"><LockKeyOpen className="size-4" />Abrir vista reservada</Button></form>}
              {requestSensitive && <div className="mt-4 rounded-lg border border-[var(--color-warning-line)] bg-[var(--color-warning-tint)] p-3"><p className="text-xs font-semibold">Vista reservada auditada · propósito: {query.purpose}</p>{bundle.sensitivePeople.length === 0 ? <p className="mt-2 text-xs">No hay payload sensible.</p> : <ul className="mt-2 space-y-2">{bundle.sensitivePeople.map((entry) => <li key={entry.personId} className="text-xs"><pre className="whitespace-pre-wrap font-sans">{JSON.stringify(entry.payload, null, 2)}</pre></li>)}</ul>}
                {/* El reporte promete que la identidad y la lesión se completan
                    aquí; con el expediente cerrado la ficha queda de sólo lectura. */}
                {canSensitive && incident.status !== "closed" && bundle.people.length > 0 && <div className="mt-3 space-y-4 border-t border-[var(--color-warning-line)] pt-3">{bundle.people.map((person) => <SensitivePersonForm key={`${person.id}-${incident.version}`} incidentId={incident.id} personId={person.id} personLabel={person.displayLabel} purpose={query.purpose ?? ""} payload={bundle.sensitivePeople.find((entry) => entry.personId === person.id)?.payload ?? null} />)}</div>}
              </div>}
            </section>

            <section className={cn(cardSurface(), "p-4")}>
              <h2 className="font-semibold">Línea de tiempo</h2>
              <ol className="mt-3 space-y-3">{bundle.history.map((item) => <li key={item.id} className="border-l-2 border-[var(--color-border)] pl-3 text-sm"><p className="font-medium">{incidentChangeLabel(item.changeType)}</p><p className="text-xs text-[var(--color-text-subtle)]">{dateTime(item.createdAt)}{item.fromStatus || item.toStatus ? ` · ${item.fromStatus ? incidentStatusLabel(item.fromStatus) : "Inicio"} → ${item.toStatus ? incidentStatusLabel(item.toStatus) : "—"}` : ""}</p>{item.actorName && <p className="text-xs">{item.actorName}</p>}{item.reason && <p className="mt-1 text-xs">{item.reason}</p>}{re20ChangeSummary(item.changeSet) && <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Cambió: {re20ChangeSummary(item.changeSet)}</p>}</li>)}</ol>
            </section>
          </aside>
        </div>
      </div>
    </PageContainer>
  )
}
