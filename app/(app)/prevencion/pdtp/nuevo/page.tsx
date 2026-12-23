import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireAuth, can } from "@/lib/auth/can"
import { resolveWorksiteScope } from "@/lib/auth/scope"
import { listCurrentMiperByWorksite } from "@/lib/services/pdtp/miper-coverage"
import { getCurrentPdtpBase2026Version, listPdtpCopySourceCandidates, listPdtpPrograms } from "@/lib/services/prevention-pdtp"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { codeYear } from "@/lib/utils"
import { getPdtpAnnualEvaluation } from "@/lib/services/pdtp/annual-evaluation"
import { PdtpCreateProgramForm } from "./create-form"
import { createPdtpProgramFromEvaluationAction } from "./create-from-evaluation"
import { readEvaluationImprovements, type EvaluationImprovementsOffer } from "./evaluation-improvements"

export const metadata: Metadata = { title: "Nuevo programa PDTP" }

export default async function PdtpCreateProgramPage({ searchParams }: { searchParams: Promise<{ desdeEvaluacion?: string | string[]; anio?: string | string[] }> }) {
  let session
  try { session = await requireAuth() }
  catch { redirect("/forbidden") }
  if (!can(session, "prevention:pdtp:program:manage")) redirect("/forbidden")

  const scope = resolveWorksiteScope(session)
  const [existingPrograms, copyCandidates, base, currentMiper] = await Promise.all([
    listPdtpPrograms(),
    listPdtpCopySourceCandidates(),
    getCurrentPdtpBase2026Version(),
    listCurrentMiperByWorksite(scope.mode === "all" ? "all" : scope.mode === "some" ? scope.ids : []),
  ])
  const existingYearSet = new Set(existingPrograms.map((program) => program.year))
  const { desdeEvaluacion: fromParam, anio } = await searchParams
  const fromProgramId = typeof fromParam === "string" ? fromParam : null
  // El año pedido: `?anio=`, o el siguiente al del programa cuya evaluación anual trajo hasta acá.
  const evaluatedYear = existingPrograms.find((program) => program.id === fromProgramId)?.year
  const urlYear = typeof anio === "string" && /^\d{4}$/.test(anio) ? Number(anio) : null
  const requestedYear = urlYear !== null && urlYear >= 2024 && urlYear <= 2100
    ? urlYear
    : evaluatedYear !== undefined ? evaluatedYear + 1 : null
  // PRG-16: si ese año (o el año en curso) ya tiene programa, se sugiere el siguiente libre.
  let suggestedYear = requestedYear ?? codeYear()
  while (existingYearSet.has(suggestedYear)) suggestedYear++
  const yearNotice = requestedYear !== null && requestedYear !== suggestedYear
    ? `El año ${requestedYear} ya tiene programa. Se propone ${suggestedYear}.`
    : null
  // PRG-05: `?desdeEvaluacion=<programId>` ofrece las medidas de mejora de la
  // evaluación anual FIRMADA de ese programa como sugerencias; no crea nada.
  const evaluation = fromProgramId ? await getPdtpAnnualEvaluation(fromProgramId) : null
  const offerItems = evaluation?.signedAt ? readEvaluationImprovements(evaluation.improvements) : []
  const improvementsOffer: EvaluationImprovementsOffer | null = evaluation && fromProgramId && offerItems.length > 0
    ? { fromProgramId, year: evaluation.year, items: offerItems }
    : null
  const snapshot = base?.version.snapshotJson as { activities?: unknown[] } | undefined

  return (
    <PageContainer width="form">
      <PageHeader
        title="Nuevo programa preventivo"
        description="Crea el programa anual copiando la versión vigente del año anterior o desde la Base preventiva 2026."
        breadcrumb={
          <Breadcrumbs items={[
            { label: "Inicio", href: "/dashboard" },
            { label: "Prevención", href: "/prevencion" },
            { label: "Programa de trabajo", href: "/prevencion/pdtp" },
            { label: "Nuevo" },
          ]} />
        }
      />
      <PdtpCreateProgramForm
        suggestedYear={suggestedYear}
        yearNotice={yearNotice}
        existingPrograms={existingPrograms.map((program) => ({
          year: program.year,
          id: program.id,
          version: program.version,
          status: program.status,
          creationMode: program.creationMode,
        }))}
        copyCandidates={copyCandidates}
        improvementsOffer={improvementsOffer}
        createFromEvaluationAction={createPdtpProgramFromEvaluationAction}
        currentMiper={currentMiper}
        // Cambiar la cobertura del programa exige alcance global.
        canChooseWorksites={scope.mode === "all"}
        baseRevision={base ? {
          version: base.version.version,
          activityCount: Array.isArray(snapshot?.activities) ? snapshot.activities.length : 0,
          contentDigest: base.version.contentDigest,
        } : null}
      />
    </PageContainer>
  )
}
