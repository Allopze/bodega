import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { EquipmentTable } from "@/components/client-portal/equipment-table"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { StageTabs } from "@/components/ui/stage-tabs"
import { can, requirePermission } from "@/lib/auth/can"
import { isGlobalRole, serviceWorksiteScope } from "@/lib/auth/scope"
import { listPortalPeople } from "@/lib/services/client-portal/access"
import { loadClientEquipment } from "@/lib/services/client-portal/equipment"
import { countUnassignedByWorksite, findClient } from "@/lib/services/client-portal/overview"
import { listReportTargets, listStaffReports } from "@/lib/services/client-portal/reports"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { countOf } from "@/lib/utils"
import { InvitePerson } from "../_components/invite-person"
import { PeopleTable } from "../_components/people-table"
import { PublishReport } from "../_components/publish-report"
import { ReportsTable } from "../_components/reports-table"

export const metadata: Metadata = { title: "Mandante" }

export default async function MandantePage({ params, searchParams }: {
  params: Promise<{ clientId: string }>
  searchParams: Promise<{ vista?: string }>
}) {
  const session = await requirePermission("mandantes:view").catch(() => redirect("/forbidden"))
  const [{ clientId }, { vista }] = await Promise.all([params, searchParams])
  const worksites = serviceWorksiteScope(session)
  const client = await findClient(clientId, worksites)
  if (!client) notFound()

  const canPublish = can(session, "mandantes:publish")
  // Quien entra ve todos los contratos del mandante: dar acceso exige alcanzarlos todos (también lo exige el servicio).
  const canManageAccess = can(session, "mandantes:manage_access") && isGlobalRole(session)
  const worksiteNames = new Map(client.contracts.flatMap((contract) => (contract.worksiteId ? [[contract.worksiteId, contract.worksiteName ?? "la faena"] as const] : [])))
  const [equipment, reports, people, targets, unassigned, { warningDays }] = await Promise.all([
    loadClientEquipment({ clientIds: [clientId], worksites }),
    listStaffReports(clientId, worksites),
    listPortalPeople(clientId),
    canPublish ? listReportTargets(clientId, worksites) : [],
    countUnassignedByWorksite([...worksiteNames.keys()]),
    getFleetAdminSettings(),
  ])
  const readers = people.filter((person) => person.status !== "sin_acceso").length

  return (
    <PageContainer>
      <PageHeader
        title={client.name}
        description={`Lo mismo que ${client.isActive ? "ve" : "vería"} el mandante en su portal, ahora${worksites === "all" ? "" : ", en tus faenas"}.`}
        breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Mandantes", href: "/mandantes" }, { label: client.name }]}
        actions={(
          <>
            {canManageAccess && client.isActive && <InvitePerson client={{ id: client.id, name: client.name }} />}
            {canPublish && client.isActive && targets.length > 0 && (
              <PublishReport client={{ id: client.id, name: client.name }} targets={targets.map(({ value, label }) => ({ value, label }))} readers={readers} />
            )}
          </>
        )}
      />
      <div className="space-y-4">
        {!client.isActive && (
          <Callout tone="warning" title="Su portal está cerrado">
            Este mandante está inactivo en Facturación. Su gente puede entrar, pero no ve equipos ni informes.
          </Callout>
        )}
        <StageTabs
          ariaLabel="Secciones del mandante"
          param="vista"
          historyMode="replace"
          tabs={[
            { value: "", label: "Equipos", count: equipment.length },
            { value: "informes", label: "Informes", count: reports.filter((report) => !report.withdrawnAt).length },
            { value: "personas", label: "Personas", count: readers },
          ]}
        />
        {vista === "informes" ? <ReportsTable reports={reports} canPublish={canPublish} clientName={client.name} />
          : vista === "personas" ? <PeopleTable people={people} canManage={canManageAccess} clientName={client.name} />
          : (
            <>
              <Unassigned counts={unassigned} names={worksiteNames} canAssign={can(session, "admin:worksites")} />
              <EquipmentTable
                items={equipment}
                warningDays={warningDays}
                hrefBase={can(session, "flota:view") ? "/flota/" : undefined}
                emptyDescription="El mandante ve los equipos asignados a sus contratos vigentes, y hoy no hay ninguno."
              />
            </>
          )}
      </div>
    </PageContainer>
  )
}

/** Equipos de la faena que el mandante no ve porque nadie los asignó a un contrato. */
function Unassigned({ counts, names, canAssign }: { counts: Map<string, number>; names: Map<string, string>; canAssign: boolean }) {
  if (counts.size === 0) return null
  return (
    <Callout tone="info" title="Hay equipos que el mandante no ve">
      <ul className="space-y-0.5">
        {[...counts].map(([worksiteId, total]) => (
          <li key={worksiteId}>
            {countOf(total, "equipo")} de {names.get(worksiteId)} sin contrato.
            {canAssign && <> <Link href={`/admin/faenas/${worksiteId}`} className="font-medium underline underline-offset-2">Asignar</Link></>}
          </li>
        ))}
      </ul>
    </Callout>
  )
}
