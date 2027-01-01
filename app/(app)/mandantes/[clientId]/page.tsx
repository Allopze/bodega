import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { EquipmentTable } from "@/components/client-portal/equipment-table"
import { SectionView, type FigureSectionKey } from "@/components/client-portal/section-view"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { StageTabs } from "@/components/ui/stage-tabs"
import { can, requirePermission } from "@/lib/auth/can"
import { isGlobalRole, serviceWorksiteScope } from "@/lib/auth/scope"
import { sectionsFor } from "@/lib/client-portal/blocks"
import { canEnter } from "@/lib/client-portal/next-step"
import { listPortalPeople } from "@/lib/services/client-portal/access"
import { loadClientEquipment } from "@/lib/services/client-portal/equipment"
import { countUnassignedByWorksite, findClient } from "@/lib/services/client-portal/overview"
import { listReportTargets, listStaffReports } from "@/lib/services/client-portal/reports"
import { configurableClients, getPortalBlocks } from "@/lib/services/client-portal/settings"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { countOf } from "@/lib/utils"
import { InvitePerson } from "../_components/invite-person"
import { PeopleTable } from "../_components/people-table"
import { PublishReport } from "../_components/publish-report"
import { ReportsTable } from "../_components/reports-table"

export const metadata: Metadata = { title: "Mandante" }

export default async function MandantePage({ params, searchParams }: {
  params: Promise<{ clientId: string }>
  searchParams: Promise<{ vista?: string; mes?: string; anio?: string }>
}) {
  const session = await requirePermission("mandantes:view").catch(() => redirect("/forbidden"))
  const [{ clientId }, query] = await Promise.all([params, searchParams])
  const worksites = serviceWorksiteScope(session)
  const client = await findClient(clientId, worksites)
  if (!client) notFound()

  const scope = { clientIds: [clientId], worksites }
  const blocks = await getPortalBlocks(clientId)
  const canPublish = can(session, "mandantes:publish")
  // Quien entra ve todos los contratos del mandante: dar acceso exige alcanzarlos todos (también lo exige el servicio).
  const canManageAccess = can(session, "mandantes:manage_access") && isGlobalRole(session)
  const worksiteNames = new Map(client.contracts.flatMap((contract) => (contract.worksiteId ? [[contract.worksiteId, contract.worksiteName ?? "la faena"] as const] : [])))
  // La ficha de la faena se abre con un permiso y asigna con otro.
  const canAssign = can(session, "admin:worksites") && can(session, "mant:equipment:manage")
  const [firstWorksite] = worksiteNames.keys()
  const [equipment, reports, people, targets, unassigned, configurable, { warningDays }] = await Promise.all([
    loadClientEquipment(scope, { blocks }),
    listStaffReports(clientId, worksites),
    listPortalPeople(clientId),
    canPublish ? listReportTargets(clientId, worksites) : [],
    countUnassignedByWorksite([...worksiteNames.keys()]),
    configurableClients([clientId], worksites),
    getFleetAdminSettings(),
  ])
  const readers = people.filter(canEnter).length
  const canInvite = canManageAccess && client.isActive && client.contracts.length > 0
  const canUpload = canPublish && client.isActive && targets.length > 0 && blocks.includes("informes")
  const canConfigure = can(session, "mandantes:configure") && client.isActive && configurable.has(clientId)

  // Las mismas secciones que su portal, y al final quién entra. Un informe ya subido no se pierde de vista aunque se apague.
  const sections = sectionsFor(blocks)
  const shown = [
    ...sections.map(({ key, label }) => ({ key: key as string, label: key === "equipos" ? "Equipos" : label })),
    ...(!blocks.includes("informes") && reports.length > 0 ? [{ key: "informes", label: "Informes" }] : []),
    { key: "personas", label: "Quién tiene acceso" },
  ]
  const vista = shown.find(({ key }) => key === query.vista)?.key ?? shown[0]!.key
  const counts: Record<string, number | undefined> = {
    equipos: equipment.length, informes: reports.filter((report) => !report.withdrawnAt).length, personas: readers,
  }

  return (
    <PageContainer>
      <PageHeader
        title={client.name}
        description={vista === "personas" ? "Su gente invitada al portal y cuándo entró por última vez."
          : vista === "informes" ? "Los que Chome le ha subido y quién los abrió."
          : `Lo mismo que ${client.isActive ? "ve" : "vería"} el mandante en su portal, ahora${worksites === "all" ? "" : ", en tus faenas"}.`}
        breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Mandantes", href: "/mandantes" }, { label: client.name }]}
        actions={(
          <>
            {canInvite && <InvitePerson clients={[{ id: client.id, name: client.name }]} />}
            {vista === "informes" && canUpload && (
              <PublishReport client={{ id: client.id, name: client.name, targets: targets.map(({ value, label }) => ({ value, label })), readers }} />
            )}
            {canConfigure && (
              <Button asChild variant={vista === "informes" && canUpload ? "secondary" : "primary"}>
                <Link href={`/admin/portal-mandantes?mandante=${client.id}`}>Elegir qué ve</Link>
              </Button>
            )}
          </>
        )}
      />
      <div className="space-y-4">
        {!client.isActive && (
          <Callout tone="warning" title="Su portal está cerrado">
            Este mandante está inactivo en Facturación. Su gente puede entrar, pero no ve nada.
          </Callout>
        )}
        <StageTabs
          ariaLabel="Secciones del mandante"
          param="vista"
          historyMode="replace"
          tabs={shown.map(({ key, label }, index) => ({ value: index === 0 ? "" : key, label, count: counts[key] }))}
        />
        {sections.length === 0 && (
          <Callout tone="warning" title="Todavía no ve nada">{canConfigure ? "Elige qué información le muestra la plataforma." : "La jefatura define qué información le muestra la plataforma."}</Callout>
        )}
        {vista === "informes" && !blocks.includes("informes") && (
          <Callout tone="info" title="El mandante no ve estos informes">Están apagados en lo que ve en su portal.</Callout>
        )}
        {vista === "informes" ? <ReportsTable reports={reports} canPublish={canPublish} canUpload={canUpload} clientName={client.name} />
          : vista === "personas" ? <PeopleTable people={people} canManage={canManageAccess} canInvite={canInvite} portalOpen={client.isActive} clientName={client.name} />
          : vista !== "equipos" ? <SectionView section={vista as FigureSectionKey} scope={scope} blocks={blocks} query={query} staff />
          : (
            <>
              {/* Sin ningún equipo, la tabla vacía ya dice qué hacer. */}
              {equipment.length > 0 && <Unassigned counts={unassigned} names={worksiteNames} canAssign={canAssign} />}
              <EquipmentTable
                items={equipment}
                blocks={blocks}
                warningDays={warningDays}
                hrefBase={can(session, "flota:view") ? "/flota/" : undefined}
                emptyDescription={client.contracts.length === 0 ? "El mandante no tiene un contrato vigente."
                  : !firstWorksite ? "Su contrato no tiene faena donde asignarlos. Lo corrige un administrador de la plataforma."
                  : `El mandante ve los asignados a su contrato.${canAssign ? "" : " Los asigna un administrador de la plataforma."}`}
                emptyAction={canAssign && firstWorksite
                  ? <Button asChild><Link href={`/admin/faenas/${firstWorksite}`}>Asignar equipos</Link></Button> : undefined}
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
