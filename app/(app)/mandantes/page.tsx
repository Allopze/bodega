import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { can, requirePermission } from "@/lib/auth/can"
import { isGlobalRole, serviceWorksiteScope } from "@/lib/auth/scope"
import { canEnter, portalStepsFor } from "@/lib/client-portal/next-step"
import { listClientOverviews } from "@/lib/services/client-portal/overview"
import { CONTRACTS_HREF, FirstSteps, type ContractsPlace } from "./_components/first-steps"
import { InvitePerson } from "./_components/invite-person"
import { OverviewTable } from "./_components/overview-table"
import { PublishReport } from "./_components/publish-report"

export const metadata: Metadata = { title: "Mandantes" }

export default async function MandantesPage() {
  const session = await requirePermission("mandantes:view").catch(() => redirect("/forbidden"))
  const worksites = serviceWorksiteScope(session)
  const scoped = worksites !== "all"

  const permissions = {
    contracts: can(session, "admin:worksites"),
    // La ficha de la faena se abre con un permiso y asigna con otro.
    assign: can(session, "admin:worksites") && can(session, "mant:equipment:manage"),
    // Quien entra ve todos los contratos del mandante: dar acceso exige alcanzarlos todos (también lo exige el servicio).
    invite: can(session, "mandantes:manage_access") && isGlobalRole(session),
    publish: can(session, "mandantes:publish"),
  }
  const clients = (await listClientOverviews(worksites)).map((client) => ({ ...client, steps: portalStepsFor(client, permissions) }))
  const open = clients.filter((client) => client.isActive)
  const invitable = permissions.invite ? open.filter((client) => client.contracts.length > 0) : []
  const publishable = permissions.publish ? open.filter((client) => client.reportTargets.length > 0) : []
  const contractsIn: ContractsPlace | null = permissions.contracts ? "faenas" : can(session, "billing:manage_clients") ? "facturacion" : null

  return (
    <PageContainer>
      <PageHeader
        title="Mandantes"
        description={`El portal donde cada mandante ve sus equipos en vivo y sus informes.${scoped ? " Aquí ves lo de tus faenas." : ""}`}
        breadcrumb={[{ label: "Inicio", href: "/dashboard" }, { label: "Mandantes" }]}
        actions={(
          <>
            {invitable.length > 0 && <InvitePerson clients={invitable.map(({ id, name }) => ({ id, name }))} />}
            {publishable.length > 0 && (
              <PublishReport
                clients={publishable.map(({ id, name, people, reportTargets }) => ({
                  id, name, readers: people.filter(canEnter).length, targets: reportTargets.map(({ value, label }) => ({ value, label })),
                }))}
              />
            )}
          </>
        )}
      />
      {clients.length === 0 ? <FirstSteps contractsIn={contractsIn} /> : (
        <>
          <OverviewTable clients={clients} scoped={scoped} actionable={Object.values(permissions).some(Boolean)} />
          <p className="mt-3 text-sm text-[var(--color-text-muted)]">
            Un mandante aparece aquí cuando una faena tiene un contrato con él.
            {contractsIn && <> <Link href={CONTRACTS_HREF[contractsIn]} className="font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline">Agregar un contrato</Link></>}
          </p>
        </>
      )}
    </PageContainer>
  )
}
