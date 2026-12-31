import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { listPdtpPrograms, getPdtpComplianceIndicatorsForScope, listPdtpProgramWorksites, resolveProgramWorksiteIds } from "@/lib/services/prevention-pdtp"
import { listScopedWorksites } from "@/lib/services/ppa"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Button } from "@/components/ui/button"
import { Plus } from "@phosphor-icons/react/dist/ssr"
import { buildPdtpProgramHref, resolvePdtpYear } from "../pdtp-context"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { PdtpYearPicker } from "../pdtp-sheet-table-ui"
import { MetaBadge } from "@/components/states/state-badge"
import { pdtpProgramStatusLabel, pdtpProgramStatusVariant } from "@/lib/prevention/pdtp"
import { isUnactivatedPdtpStatus } from "@/lib/prevention/pdtp/new-program-year"
import { countOf, pluralize } from "@/lib/utils"

export const metadata: Metadata = { title: "Programas anuales" }

type PdtpProgramasQuery = { hoja?: string; faena?: string; vista?: string; anio?: string }

type PdtpProgramasListPageProps = {
  searchParams: Promise<PdtpProgramasQuery>
}

export default async function PdtpProgramasListPage({ searchParams }: PdtpProgramasListPageProps) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:view")) redirect("/forbidden")

  const query = await searchParams
  const canManageProgram = can(session, "prevention:pdtp:program:manage")
  const year = resolvePdtpYear(query.anio)
  const allPrograms = await listPdtpPrograms()
  // Los que aún no se activan (borrador o en revisión) se ven todos, sean del año que sean:
  // son trabajo por terminar. El selector de año sólo reparte los demás.
  const unactivated = allPrograms.filter((program) => isUnactivatedPdtpStatus(program.status))
  const issued = allPrograms.filter((program) => !isUnactivatedPdtpStatus(program.status))
  const issuedForYear = issued.filter((program) => program.year === year)
  const unactivatedOfYear = unactivated.find((program) => program.year === year)

  const scope = resolveWorksiteScope(session)
  const scopedWorksites = await listScopedWorksites(scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : [])
  const worksiteIds = scopedWorksites.map((w) => w.id)

  const complianceEntries = await Promise.all([...unactivated, ...issuedForYear].map(async (program) => {
    try {
      const members = await listPdtpProgramWorksites(program.id)
      const effectiveIds = resolveProgramWorksiteIds(
        members.map((member) => member.worksiteId),
        scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : [],
        worksiteIds,
        program.appliesToAllWorksites,
      )
      return [program.id, await getPdtpComplianceIndicatorsForScope(program.id, effectiveIds)] as const
    } catch {
      return [program.id, null] as const
    }
  }))
  const complianceByProgram = new Map(complianceEntries)

  const renderGrid = (programs: typeof allPrograms) => (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {programs.map((program) => (
        <ProgramCard
          key={program.id}
          program={program}
          indicators={complianceByProgram.get(program.id) ?? null}
          canManageProgram={canManageProgram}
          query={query}
        />
      ))}
    </div>
  )

  return (
    <PageContainer>
      <PageHeader
        title="Programas anuales"
        description={canManageProgram
          ? "Gestiona versiones, plantillas y accesos por faena."
          : "Revisa cada programa y sus actividades."}
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Prevención", href: "/prevencion" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: "Listado de programas" },
          ]} />
        }
        actions={
          canManageProgram && (
            <div className="flex items-center gap-2">
              <Button asChild size="sm" variant="secondary">
                <Link href="/prevencion/pdtp/plantillas">Plantillas</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/prevencion/pdtp/nuevo">
                  <Plus size={14} />
                  Nuevo programa
                </Link>
              </Button>
            </div>
          )
        }
      />

      <div className="space-y-6">
        {unactivated.length > 0 && (
          <section aria-labelledby="pdtp-programas-por-activar">
            <h2 id="pdtp-programas-por-activar" className="mb-3 text-sm font-semibold text-[var(--color-text)]">En borrador o en revisión</h2>
            {renderGrid(unactivated)}
          </section>
        )}

        {(issued.length > 0 || unactivated.length === 0) && (
          <section aria-labelledby="pdtp-programas-anio">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="pdtp-programas-anio" className="text-sm font-semibold text-[var(--color-text)]">Programas {year}</h2>
              <ListingToolbar className="mb-0">
                <PdtpYearPicker current={year} years={issued.map((program) => program.year)} hrefBase="/prevencion/pdtp/programas" />
              </ListingToolbar>
            </div>
            {issuedForYear.length > 0 ? renderGrid(issuedForYear) : unactivatedOfYear ? (
              <p className="text-sm text-[var(--color-text-muted)]">El programa {year} sigue {unactivatedOfYear.status === "in_review" ? "en revisión" : "en borrador"}.</p>
            ) : (
              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-8 text-center">
                <p className="font-medium text-[var(--color-text)]">Sin programa para {year}</p>
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                  No hay programas de trabajo preventivo registrados para este año.{" "}
                  {canManageProgram ? "Crea el primero para comenzar." : "Lo crea quien administra el programa preventivo."}
                </p>
                {canManageProgram && (
                  <Button asChild className="mt-4" size="sm">
                    <Link href={`/prevencion/pdtp/nuevo?anio=${year}`}>Crear programa</Link>
                  </Button>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </PageContainer>
  )
}

function ProgramCard({ program, indicators, canManageProgram, query }: {
  program: Awaited<ReturnType<typeof listPdtpPrograms>>[number]
  indicators: Awaited<ReturnType<typeof getPdtpComplianceIndicatorsForScope>> | null
  canManageProgram: boolean
  query: PdtpProgramasQuery
}) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 transition-colors hover:bg-[var(--color-surface-2)]">
      <div className="flex items-start justify-between">
        <div>
          <p className="font-semibold text-[var(--color-text)]">{program.title} <span className="font-mono text-xs font-normal text-[var(--color-text-muted)]">v{program.version}</span></p>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            Año {program.year}
          </p>
        </div>
        <MetaBadge meta={{ label: pdtpProgramStatusLabel(program.status), variant: pdtpProgramStatusVariant(program.status) }} dot />
      </div>
      <div className="mt-3 flex items-center gap-4 text-xs text-[var(--color-text-subtle)]">
        {indicators?.annual && (
          <span title={`Plan / ejecutado agregado sobre ${countOf(indicators.worksiteCount, "faena autorizada", "faenas autorizadas")}`}>
            {/* PREV-I15: a la fecha, y el avance anual como dato aparte. */}
            Cumplimiento a la fecha ({indicators.worksiteCount} {pluralize(indicators.worksiteCount, "faena")}): {indicators.toDate.percent !== null ? `${Math.round(indicators.toDate.percent * 100)}%` : "—"}
            {" · "}avance anual {indicators.annual.percent !== null ? `${Math.round(indicators.annual.percent * 100)}%` : "—"}
          </span>
        )}
        <span>Elaborado por: {program.elaboratedByName}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {canManageProgram && program.status === "draft" && (
          <Button asChild size="sm">
            <Link href={`/prevencion/pdtp/${program.id}/editar?agregar=1`} aria-label={`Agregar actividades a ${program.title} v${program.version}`}>
              <Plus size={14} aria-hidden />
              Agregar actividades
            </Link>
          </Button>
        )}
        <Button asChild size="sm" variant={canManageProgram && program.status === "draft" ? "secondary" : undefined}><Link href={`/prevencion/pdtp/actividades?programa=${program.id}&anio=${program.year}&vista=anual${query.faena ? `&faena=${query.faena}` : ""}`}>Ver actividades</Link></Button>
        {/* La ficha sólo pide ver y es donde firma quien revisa lo legal. */}
        <Button asChild size="sm" variant="secondary"><Link href={buildPdtpProgramHref(program.id, query)}>{canManageProgram ? "Gestionar programa" : "Ver programa"}</Link></Button>
      </div>
    </div>
  )
}
