import { redirect } from "next/navigation"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { requirePermission } from "@/lib/auth/can"
import { HR_CONTRACT_TYPE_LABELS } from "@/lib/hr/catalog"
import type { HrContractType } from "@/lib/hr/types"
import { loadHrActor } from "@/lib/services/hr/actor"
import { listPeople } from "@/lib/services/hr/people"
import { companyEmailDomain, listInviteWorksites } from "@/lib/services/user-invitations"
import { InviteByWorksite } from "./_components/invite-by-worksite"
import { PeopleList, type PeopleView } from "./_components/people-list"

export const metadata = { title: "Personas" }

/** Van todas al navegador: la búsqueda de la barra superior filtra ahí y la tabla pagina. */
const EVERYONE = 10_000

export default async function HrPeoplePage({ searchParams }: {
  searchParams: Promise<{ faena?: string; contrato?: string; ver?: string; vacaciones?: string }>
}) {
  const session = await requirePermission("rrhh:people:manage").catch(() => redirect("/forbidden"))
  const params = await searchParams
  const view: PeopleView = params.vacaciones === "acumuladas" ? "acumuladas"
    : params.ver === "por-completar" || params.ver === "por-terminar" ? params.ver : "todas"
  const contrato = params.contrato && params.contrato in HR_CONTRACT_TYPE_LABELS ? params.contrato as HrContractType : undefined
  const actor = await loadHrActor(session)
  const [{ rows, counts }, worksites, domain] = await Promise.all([
    listPeople(actor, {
      worksiteId: params.faena || undefined,
      contractType: contrato,
      incomplete: view === "por-completar",
      ending: view === "por-terminar",
      accumulated: view === "acumuladas",
      page: 1,
      pageSize: EVERYONE,
    }),
    listInviteWorksites(actor),
    companyEmailDomain(actor.userId),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Personas"
        description="Ficha, contrato y vacaciones de quienes trabajan hoy."
        actions={<InviteByWorksite worksites={worksites} companyDomain={domain} />}
      />
      <PeopleList
        people={rows}
        view={view}
        counts={counts}
        faena={params.faena ?? ""}
        contrato={contrato ?? ""}
        worksites={worksites.map(({ id, name }) => ({ id, name }))}
      />
    </PageContainer>
  )
}
