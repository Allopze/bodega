import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import {
  getActivePdtpProgram,
  getPdtpProgram,
  listActionsByProgram,
  listPdtpProgramActivities,
  listPdtpProgramWorksites,
  resolveProgramWorksiteIds,
} from "@/lib/services/prevention-pdtp"
import { listScopedWorksites } from "@/lib/services/ppa"
import { currentPdtpPeriod } from "@/lib/services/pdtp/period"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PdtpNoWorksitesState } from "@/components/prevention/pdtp-no-worksites-state"
import { PdtpNoActiveProgramState } from "@/components/prevention/pdtp-no-active-program-state"
import { AccionesTable } from "./acciones-table"
import { CreatePdtpRevisionButton } from "../[programId]/create-pdtp-revision-button"
import { readPdtpYearProgramState } from "../pdtp-year-program"

export const metadata: Metadata = { title: "Acciones por hallazgo" }

type Props = {
  searchParams: Promise<{
    estado?: string | string[]
    prioridad?: string | string[]
    faena?: string | string[]
    vencidas?: string | string[]
    programa?: string | string[]
    anio?: string | string[]
  }>
}

const one = (value?: string | string[]) => Array.isArray(value) ? value[0] : value

export default async function PdtpAccionesPage({ searchParams }: Props) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:view")) redirect("/forbidden")
  const query = await searchParams
  const estado = one(query.estado)
  const prioridad = one(query.prioridad)
  const worksiteId = one(query.faena)
  const soloVencidas = one(query.vencidas) === "1"
  const requestedProgramId = one(query.programa)
  const scope = resolveWorksiteScope(session)
  const worksiteIds: string[] | "all" = scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []
  const worksites = await listScopedWorksites(worksiteIds)
  const requestedYear = Number(one(query.anio))
  const year = Number.isInteger(requestedYear) && requestedYear >= 2024 && requestedYear <= 2100 ? requestedYear : currentPdtpPeriod().year
  const requestedProgram = requestedProgramId ? await getPdtpProgram(requestedProgramId) : null
  const program = requestedProgram?.year === year ? requestedProgram : await getActivePdtpProgram(year)
  const yearState = program ? null : await readPdtpYearProgramState(year)
  const programMembers = program ? await listPdtpProgramWorksites(program.id) : []
  const effectiveWorksiteIds = program
    ? resolveProgramWorksiteIds(
        programMembers.map((member) => member.worksiteId),
        worksiteIds,
        worksites.map((worksite) => worksite.id),
        program.appliesToAllWorksites,
      )
    : []
  const effectiveWorksiteId = worksiteId && effectiveWorksiteIds.includes(worksiteId) ? worksiteId : undefined
  const effectiveWorksites = worksites.filter((worksite) => effectiveWorksiteIds.includes(worksite.id))
  const hasUndeclaredScope = Boolean(program) && !program?.appliesToAllWorksites && programMembers.length === 0
  const hasUndeclaredActiveScope = program?.status === "active" && hasUndeclaredScope
  const hasNoAccessibleWorksites = Boolean(program) && effectiveWorksites.length === 0 && !hasUndeclaredActiveScope
  const [items, activities] = program
    ? await Promise.all([
        listActionsByProgram(program.id, effectiveWorksiteIds, { estado, prioridad, worksiteId: effectiveWorksiteId, soloVencidas }),
        listPdtpProgramActivities(program.id),
      ])
    : [[], []]
    const activityLabelById = new Map(activities.map((a) => [a.id, `N°${a.n} ${a.activity}`]))
  const worksiteNameById = new Map(worksites.map((w) => [w.id, w.name]))
  const canManage = can(session, "prevention:pdtp:action:manage")
  // Crear el programa o su revisión v+1 exige el permiso del programa, no el de
  // las acciones: con el de acciones, «Crear programa» llevaba a /forbidden
  // (`pdtp/nuevo` pide `program:manage`, igual que Actividades y Aplicabilidad).
  const canManageProgram = can(session, "prevention:pdtp:program:manage")
  const canVerify = can(session, "prevention:pdtp:action:verify")
  return (
    <PageContainer>
      <PageHeader
        title="Acciones por hallazgo"
        description="Acciones correctivas que nacen de hallazgos de las actividades del programa activo. Las medidas por riesgo de la MIPER están en Cobertura MIPER y legal."
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: "Acciones por hallazgo" },
          ]} />
        }
      />

      {!program ? (
        <PdtpNoActiveProgramState
          year={year}
          state={yearState?.state ?? "ninguno"}
          programId={yearState?.programId}
          programVersion={yearState?.programVersion}
          programStatus={yearState?.programStatus}
          canManage={canManageProgram}
          description={`Las acciones correctivas de las actividades del programa se registran aquí.`}
        />
      ) : hasUndeclaredActiveScope ? (
        <EmptyState
          tone="warning"
          title="Alcance de faenas no declarado"
          description={canManageProgram
            ? "La versión activa no tiene faenas asignadas ni declara alcance corporativo. Crea una revisión para definir dónde se puede ejecutar."
            : "La versión activa no tiene faenas asignadas ni declara alcance corporativo. Solicita a quien administra el programa que cree una revisión."}
          action={canManageProgram ? <CreatePdtpRevisionButton sourceProgramId={program.id} /> : undefined}
        />
      ) : hasUndeclaredScope ? (
        <PdtpNoWorksitesState program={program} canChoose={canManageProgram && scope.mode === "all"} />
      ) : hasNoAccessibleWorksites ? (
        <EmptyState
          tone="warning"
          title="Sin faenas accesibles para este programa"
          description="No tienes una faena de este programa dentro de tu alcance autorizado. Solicita la asignación correspondiente antes de revisar sus acciones por hallazgo."
          action={<Button asChild size="sm" variant="secondary"><Link href={`/prevencion/pdtp/${program.id}`}>Revisar programa</Link></Button>}
        />
      ) : (
        <AccionesTable
          items={items}
          activityLabelById={Object.fromEntries(activityLabelById)}
          worksiteNameById={Object.fromEntries(worksiteNameById)}
          worksites={effectiveWorksites}
          filters={{ estado, prioridad, worksiteId: effectiveWorksiteId, soloVencidas }}
          canManage={canManage}
          canVerify={canVerify}
          programId={program.id}
        />
      )}
    </PageContainer>
  )
}
