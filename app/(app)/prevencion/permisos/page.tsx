import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import Link from "next/link"
import { ExportLink } from "@/components/ui/export-button"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { CHOME_PERMIT_TYPES } from "@/lib/prevention/permits"
import {
  listPermitPtsOptions,
  listPermitSupervisors,
  listPermitTypes,
  listPermitWorkers,
  listPermitWorksites,
  listWorkPermits,
} from "@/lib/services/prevention-permits"
import { PermitCreateButton, SeedChomeTypesButton } from "./permit-dialogs"
import { PermitTypeCategoryNotice } from "./permit-type-config"
import { WorkPermitList } from "./work-permit-list"

export const metadata: Metadata = { title: "Permisos de trabajo" }

export default async function PermisosPage() {
  let session
  try { session = await requirePermission("prevention:permits:view") }
  catch { redirect("/forbidden") }

  const access = {
    userId: session.user.id,
    scope: resolveWorksiteScope(session),
    permissions: session.user.permissions,
  }
  const canManage = session.user.permissions.includes("prevention:permits:manage")
  const canRequest = session.user.permissions.includes("prevention:permits:request")

  const [permits, types, worksites, workers, supervisors, ptsOptions] = await Promise.all([
    listWorkPermits(access),
    listPermitTypes(access),
    // La alta de tipo/permiso sólo la necesita quien puede administrar o
    // solicitar: para el resto son consultas sobre catálogo y dotación que
    // nadie va a mirar.
    canManage || canRequest ? listPermitWorksites(access) : Promise.resolve([]),
    canRequest ? listPermitWorkers(access) : Promise.resolve([]),
    canRequest ? listPermitSupervisors(access) : Promise.resolve([]),
    canRequest ? listPermitPtsOptions(access) : Promise.resolve([]),
  ])
  // «Cargar tipos de Chome» sólo se ofrece mientras falte alguno de los cinco.
  const existingCodes = new Set(types.map((item) => item.code))
  // La siembra tampoco crea un tipo si ya hay uno activo de la misma categoría.
  const activeCategories = new Set(types.filter((item) => item.isActive).map((item) => item.category))
  const chomeTypesMissing = CHOME_PERMIT_TYPES.some((seed) => !existingCodes.has(seed.code) && !activeCategories.has(seed.category))

  const activeTypes = types.flatMap((item) => item.isActive ? [{
    id: item.id,
    code: item.code,
    name: item.name,
    requiresIsolation: item.requiresIsolation,
    requiresMeasurement: item.requiresMeasurement,
    requiresJsa: item.requiresJsa,
    requiresCrewAcknowledgement: item.requiresCrewAcknowledgement,
    maxDurationHours: item.maxDurationHours,
    category: item.category,
    minimumControls: item.minimumControls,
  }] : [])
  const workerOptions = workers.map((worker) => ({
    id: worker.id,
    name: `${worker.lastName}, ${worker.firstName}`,
    position: worker.position,
    worksiteId: worker.worksiteId,
  }))

  return (
    <PageContainer>
      <PageHeader
        title="Permisos de trabajo"
        description="Tareas críticas con AST, controles y aislamiento de energías."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención" },
          { label: "Permisos de trabajo" },
        ]} />}
        actions={
          <div className="flex items-center gap-2">
            {canManage && chomeTypesMissing && activeTypes.length > 0 && <SeedChomeTypesButton />}
            {session.user.permissions.includes("prevention:lifting:manage") && (
              <Button asChild size="sm" variant="secondary" className="min-h-11 sm:min-h-0">
                <Link href="/prevencion/permisos/izaje">Accesorios de izaje</Link>
              </Button>
            )}
            {session.user.permissions.includes("prevention:permits:export") && (
              <ExportLink href="/api/prevencion/permisos/export" />
            )}
            <PermitCreateButton
              canManage={canManage}
              canRequest={canRequest}
              types={activeTypes}
              worksites={worksites}
              workers={workerOptions}
              supervisors={supervisors}
              currentUserId={session.user.id}
              ptsOptions={ptsOptions}
            />
          </div>
        }
      />
      {activeTypes.length === 0 && (
        <Callout tone="info" title="Aún no hay tipos de permiso cargados">
          <p>
            Sin tipos no se puede pedir un permiso de trabajo.{" "}
            {canManage
              ? "Carga los cinco tipos de Chome (altura, caliente, espacio confinado, bloqueo de energías e izaje) o crea uno propio."
              : "Pide a prevención de riesgos que los cargue; en cuanto existan podrás solicitar tu permiso desde esta pantalla."}
          </p>
          {canManage && chomeTypesMissing && <div className="mt-2"><SeedChomeTypesButton variant="primary" /></div>}
        </Callout>
      )}
      {canManage && <PermitTypeCategoryNotice types={activeTypes.map((item) => ({ id: item.id, code: item.code, name: item.name, category: item.category, minimumControls: item.minimumControls }))} />}
      <WorkPermitList
        permits={permits.map((row) => ({
          id: row.permit.id,
          code: row.permit.code,
          legacyCode: row.permit.legacyCode,
          status: row.permit.status,
          taskDescription: row.permit.taskDescription,
          location: row.permit.location,
          plannedStartAt: row.permit.plannedStartAt,
          plannedEndAt: row.permit.plannedEndAt,
          extendedUntilAt: row.permit.extendedUntilAt,
          suspensionReason: row.permit.suspensionReason,
          version: row.permit.version,
          worksiteId: row.permit.worksiteId,
          worksiteName: row.worksiteName,
          typeName: row.typeName,
          crewCount: row.crewCount,
          acknowledgedCount: row.acknowledgedCount,
          openIsolationCount: row.openIsolationCount,
        }))}
        canManage={canManage}
        canRequest={canRequest}
        canSuspend={session.user.permissions.includes("prevention:permits:suspend")}
        canActivate={session.user.permissions.includes("prevention:permits:activate")}
        types={activeTypes}
        worksites={worksites}
        workers={workerOptions}
        supervisors={supervisors}
        currentUserId={session.user.id}
        ptsOptions={ptsOptions}
      />
    </PageContainer>
  )
}
