import { Card } from "@/components/ui/card"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { can, requireAuth } from "@/lib/auth/can"
import { listPdtpTemplatesWithVersions } from "@/lib/services/prevention-pdtp"
import { getPdtpOperationalYears } from "@/lib/services/pdtp/operational-years"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { PdtpNoActiveProgramState } from "@/components/prevention/pdtp-no-active-program-state"
import { countOf, formatDate } from "@/lib/utils"
import { readPdtpYearProgramState } from "../pdtp-year-program"

export const metadata: Metadata = { title: "Plantillas de programas preventivos" }

export default async function PdtpTemplatesPage() {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:program:manage")) redirect("/forbidden")
  const [templates, year] = await Promise.all([
    listPdtpTemplatesWithVersions(),
    getPdtpOperationalYears().then((years) => years.primary),
  ])
  const yearState = await readPdtpYearProgramState(year)
  // Con un programa del año ya existente «Crear programa» no lleva a ninguna
  // parte útil: el formulario responde que ya existe (UIUX-12).
  const canCreateProgram = yearState.state === "ninguno"
  return (
    <PageContainer width="workbench">
      <PageHeader
        title="Plantillas de programas preventivos"
        description="Versiones reutilizables y los programas creados desde cada una."
        breadcrumb={<Breadcrumbs items={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Prevención", href: "/prevencion" },
          { label: "Programa de trabajo", href: "/prevencion/pdtp" },
          { label: "Plantillas" },
        ]} />}
        actions={canCreateProgram
          ? <Button asChild size="sm"><Link href="/prevencion/pdtp/nuevo">Crear programa</Link></Button>
          : undefined}
      />

      {templates.length === 0 ? (
        <EmptyState
          title="Aún no hay plantillas publicadas"
          description="Una plantilla es la estructura de un programa ya publicado, sin ejecuciones ni firmas. Sirve para armar el programa de otra faena o de otro año sin partir de cero ni copiar el anterior con sus registros. Para tener la primera, completa un programa borrador y publícalo desde el paso Revisión."
          action={<Button asChild><Link href="/prevencion/pdtp">Abrir programas</Link></Button>}
        />
      ) : (
        <div className="space-y-4">
          {yearState.state === "borrador" || yearState.state === "en revisión" ? (
            <PdtpNoActiveProgramState
              year={year}
              state={yearState.state}
              programId={yearState.programId}
              programVersion={yearState.programVersion}
              programStatus={yearState.programStatus}
              canManage
              compact
              align="start"
              description={`Una plantilla se fija a un programa nuevo, no al de ${year}.`}
            />
          ) : null}
          {templates.map((template) => (
            <Card as="section" key={template.id} className="overflow-hidden">
              {/* Reflow 390 px: el bloque de texto es un ítem flex; sin `min-w-0`
                  crece hasta el min-content de la descripción (una palabra
                  larga, como un nombre de archivo) y se salía 76 px del pozo. */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-4">
                <div className="min-w-0 flex-1 basis-60">
                  <h2 className="break-words font-semibold text-[var(--color-text)]">{template.name}</h2>
                  <p className="mt-1 break-words text-sm text-[var(--color-text-muted)]">{template.description || "Base reutilizable sin descripción."}</p>
                </div>
                <MetaBadge meta={{ label: `${template.isActive ? "Activa" : "Inactiva"}`, variant: template.isActive ? "success" : "default" }} />
              </div>
              <div className="divide-y divide-[var(--color-border)]">
                {template.versions.map((version, index) => (
                  <div key={version.id} className="grid grid-cols-1 gap-3 px-4 py-3 lg:grid-cols-[12rem_minmax(0,1fr)]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--color-text)]">Versión {version.version}</span>
                        {index === 0 && <MetaBadge meta={{ label: "Actual", variant: "info" }} />}
                      </div>
                      {/* La huella SHA-256 identifica la foto para auditoría: va
                          en el detalle, no como texto de la tarjeta (UIUX-245). */}
                      <details className="mt-1">
                        <summary className="cursor-pointer py-1 pointer-coarse:py-3.5 text-xs text-[var(--color-text-muted)]">Ver huella de contenido</summary>
                        <p className="mt-1 break-all font-mono text-2xs text-[var(--color-text-subtle)]">{version.contentDigest}</p>
                      </details>
                      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                        Publicada {formatDate(version.publishedAt)}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-eyebrow">
                        {countOf(version.programs.length, "programa creado", "programas creados")} desde esta versión
                      </p>
                      {version.programs.length === 0 ? (
                        <p className="mt-2 text-sm text-[var(--color-text-muted)]">Todavía no se ha creado ningún programa desde esta versión.</p>
                      ) : (
                        <ul className="mt-2 flex flex-wrap gap-2">
                          {version.programs.map((program) => (
                            <li key={program.id} className="max-w-full">
                              {/* `Button` es `whitespace-nowrap`: con un título largo el
                                  chip no envolvía y salía del pozo a 390 px. */}
                              <Button asChild variant="secondary" size="sm" className="h-auto min-h-11 max-w-full whitespace-normal break-words py-1.5 text-left sm:min-h-[30px]">
                                <Link href={`/prevencion/pdtp/${program.id}`}>{program.title} · {program.year} v{program.version}</Link>
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </PageContainer>
  )
}
