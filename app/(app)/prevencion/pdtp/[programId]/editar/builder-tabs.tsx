"use client"

import { Card, cardSurface } from "@/components/ui/card"
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Plus } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type {
  pdtpActivities,
  pdtpActivitySchedule,
  pdtpPrograms,
  pdtpSheets,
} from "@/db/schema"
import type { PdtpBaseComparison, PdtpRevisionDiff } from "@/lib/services/prevention-pdtp"
import { countOf } from "@/lib/utils"
import { deriveScheduleHorizon } from "@/lib/services/pdtp/recurrence"
import { AddActivityDialog } from "./add-activity-dialog"
import type { PdtpActivityPickerOption } from "@/components/prevention/pdtp-activity-picker"
import { ImportExcelSection } from "./import-excel-section"
import { WorksiteAdjustmentsPanel } from "./worksite-adjustments-panel"
import { ActividadesTab } from "./tabs/actividades-tab"
import { MetadataTab, WorksiteScopePanel } from "./tabs/metadata-tab"
import { ObjetivosTab } from "./tabs/objetivos-tab"
import { PlanificacionTab, ScheduleOverview } from "./tabs/planificacion-tab"
import { ReviewTab } from "./tabs/revision-tab"
import { SheetsTab } from "./tabs/sheets-tab"
import { ExecutorAssignmentsPanel } from "./executor-assignments-panel"
import { DocumentRequirementsPanel } from "./document-requirements-panel"
import type { PdtpObjective } from "@/lib/services/prevention-pdtp"
import type { CreatorCapabilityOption, CreatorConnectorOption, CreatorWorksiteOption, PopulationHints } from "@/components/prevention/pdtp-activity-creator"
import type { pdtpActivityExecutionConfigs, pdtpActivityReminderRules } from "@/db/schema"
import type { SavedActivity } from "@/components/prevention/pdtp-activity-creator/types"
import type { PdtpActivityLinkStateRow } from "./tabs/actividades-tab"

export { ActividadesTab } from "./tabs/actividades-tab"
export { MetadataTab, WorksiteScopePanel } from "./tabs/metadata-tab"
export { ObjetivosTab } from "./tabs/objetivos-tab"
export { PlanificacionTab } from "./tabs/planificacion-tab"
export { AudiencePreviewPanel } from "./tabs/revision-tab"
export type { PdtpActivityRow, PdtpScheduleRow } from "./tabs/types"

type WorksiteParam = {
  activityId: string
  worksiteId: string
  expectedSubjectCount: number | null
  targetCoveragePercent: string | number | null
  responsibleSlugs: unknown
  responsibleDisplay: string | null
}
type ScheduleOverride = {
  activityId: string
  worksiteId: string
  month: number
  week: number
  plannedQuantity: number
}

type PdtpBuilderTabsProps = {
  program: typeof pdtpPrograms.$inferSelect
  sheets: Array<typeof pdtpSheets.$inferSelect>
  activities: Array<typeof pdtpActivities.$inferSelect>
  schedule: Array<typeof pdtpActivitySchedule.$inferSelect>
  objectives: PdtpObjective[]
  userId: string
  canDelete: boolean
  /** `admin:pdtp_catalog`: puede escribir una actividad nueva del catálogo al planificar. */
  canCreateCatalogActivity?: boolean
  /** Por actividad, el título de la revisión de catálogo que este programa adoptó. */
  adoptedTitles?: Record<string, string>
  responsibleCatalog: Array<{ slug: string; displayName: string }>
  catalogActivities: Array<PdtpActivityPickerOption & { executionGuidance: string; currentRevision: number }>
  visibleWorksites: Array<{ id: string; name: string; code: string }>
  canManageWorksiteMembership: boolean
  memberWorksiteIds: string[]
  activityWorksiteExclusions: Array<{ activityId: string; worksiteId: string; reason: string }>
  activityWorksiteParams: WorksiteParam[]
  activityScheduleOverrides: ScheduleOverride[]
  activityExecutionConfigs: Array<typeof pdtpActivityExecutionConfigs.$inferSelect>
  activityReminderRules: Array<typeof pdtpActivityReminderRules.$inferSelect>
  baseComparison: (PdtpBaseComparison | PdtpRevisionDiff) | null
  coverageIssues: Array<{
    n: number
    status: string
    reason: string
    destinationModule?: string
    requiredPermission?: string
    suggestedExecutorRoleIds?: string[]
  }>
  executorAssignments: Array<{ activityId: string; roleId: string; roleName: string; roleLabel: string }>
  executorRoleOptions: Array<{ id: string; name: string; label: string; permissions: string[] }>
  /** Carpeta de requisitos legales (N°19); `null` si el programa no tiene esa actividad. */
  legalFolder?: Omit<React.ComponentProps<typeof DocumentRequirementsPanel>, "programId"> | null
  revisionDiffDecisions: Array<{ activityIdentity: string; decision: "applied" | "kept"; decidedAt: string }>
  initialStep?: string
  initialCatalogActivityId?: string
  /** Llegó con `?agregar=1` o con una actividad del catálogo: abre «Agregar actividad». */
  initialAddOpen?: boolean
  connectors: CreatorConnectorOption[]
  /** Faenas del programa donde se puede vincular un instrumento. */
  programWorksites?: CreatorWorksiteOption[]
  canLinkAllWorksites?: boolean
  capabilities?: CreatorCapabilityOption[]
  populationHints?: PopulationHints
  /** Estado de vinculación por actividad, para la tabla. */
  linkStates?: PdtpActivityLinkStateRow[]
  /** Lo que hoy impide enviar a revisión, según el servidor. */
  submitBlockers?: string[]
  /** `prevention:pdtp:view`: sin él no se ofrecen enlaces a la ficha ni al Centro. */
  canViewProgram?: boolean
}

const STEPS = [
  { value: "actividades", label: "Actividades" },
  { value: "faenas", label: "Ajustes por faena" },
  { value: "revision", label: "Revisión" },
] as const
type Step = (typeof STEPS)[number]["value"]

function isStep(value: string | null): value is Step {
  return STEPS.some((step) => step.value === value)
}

export function PdtpBuilderTabs({
  program,
  sheets,
  activities,
  schedule,
  objectives,
  userId,
  canDelete,
  canCreateCatalogActivity = false,
  adoptedTitles,
  responsibleCatalog,
  catalogActivities,
  visibleWorksites,
  canManageWorksiteMembership,
  memberWorksiteIds,
  activityWorksiteExclusions,
  activityWorksiteParams,
  activityScheduleOverrides,
  activityExecutionConfigs,
  activityReminderRules,
  baseComparison,
  coverageIssues,
  executorAssignments,
  executorRoleOptions,
  legalFolder = null,
  revisionDiffDecisions,
  initialStep,
  initialCatalogActivityId,
  initialAddOpen = false,
  connectors,
  programWorksites,
  canLinkAllWorksites,
  capabilities,
  populationHints,
  linkStates,
  submitBlockers,
  canViewProgram = false,
}: PdtpBuilderTabsProps) {
  const storageKey = `pdtp-builder-step:${program.id}`
  // Se fija al montar: al cerrar el diálogo se limpia la URL y eso no debe
  // devolver a la persona a otra pestaña.
  const [requestedStep] = React.useState<Step | null>(() =>
    initialStep && isStep(initialStep) ? initialStep : initialAddOpen ? "actividades" : null)
  // Sin faenas el programa no se puede enviar: el panel para elegirlas se muestra abierto. Se fija
  // al montar para que no se pliegue solo al guardar.
  const [scopeOpen] = React.useState(!program.appliesToAllWorksites && memberWorksiteIds.length === 0)
  const router = useRouter()
  const [addOpen, setAddOpen] = React.useState(initialAddOpen)
  const [catalogToAdd, setCatalogToAdd] = React.useState(initialCatalogActivityId)
  const [savedActivity, setSavedActivity] = React.useState<SavedActivity | null>(null)
  const [activeStep, setActiveStep] = React.useState<Step>(() => requestedStep ?? "actividades")

  // La pestaña guardada sólo puede leerse en el cliente. Cuando no hay una
  // sección solicitada por URL, `restored` mantiene los paneles fuera hasta
  // que la pestaña real está resuelta, de modo que nunca se interactúa con un
  // panel provisional durante la hidratación. Una sección solicitada se toma
  // desde el primer render y la página remonta este editor si cambia.
  const [restored, setRestored] = React.useState(() => Boolean(requestedStep))
  const restoreStorageKey = requestedStep ? null : storageKey

  React.useEffect(() => {
    if (!restoreStorageKey) return
    try {
      const saved = window.sessionStorage.getItem(storageKey)
      if (isStep(saved)) setActiveStep(saved)
    } catch {
      // El editor sigue operativo aunque sessionStorage no esté disponible.
    } finally {
      setRestored(true)
    }
  }, [restoreStorageKey, storageKey])

  function changeStep(value: string) {
    const next: Step = isStep(value) ? value : "actividades"
    setActiveStep(next)
    try {
      window.sessionStorage.setItem(storageKey, next)
    } catch {
      // Persistir la pestaña es una mejora, no un requisito para editar.
    }
  }

  function openAdd() {
    changeStep("actividades")
    setAddOpen(true)
  }

  /** Quita de la URL lo que abre el diálogo, para que recargar o volver no lo reabra. */
  function closeAdd() {
    setAddOpen(false)
    setCatalogToAdd(undefined)
    const params = new URLSearchParams(window.location.search)
    if (!params.has("agregar") && !params.has("catalogActivityId")) return
    params.delete("agregar")
    params.delete("catalogActivityId")
    const query = params.toString()
    router.replace(`${window.location.pathname}${query ? `?${query}` : ""}`, { scroll: false })
  }

  // Las demás secciones nombran la actividad igual que la tabla de Actividades: por su título, no por su descripción.
  const titledActivities = activities.map((activity) => ({
    ...activity,
    activity: adoptedTitles?.[activity.id]
      ?? catalogActivities.find((entry) => entry.id === activity.catalogActivityId)?.title
      ?? activity.activity,
  }))
  const activeActivities = titledActivities.filter((activity) => activity.status === "active")
  // La grilla de semanas es de las actividades anteriores; las demás llevan su propia fecha o frecuencia.
  const gridActivities = activeActivities.filter((activity) => {
    const definition = activity.scheduleDefinition as { kind?: string } | null
    return !definition || definition.kind === "legacy_grid"
  })
  // Una actividad del catálogo entra una sola vez por programa, también si se retiró.
  const inProgram = new Set(activities.map((activity) => activity.catalogActivityId).filter(Boolean))
  const activitiesToAdd = catalogActivities.map((activity) => ({ ...activity, inProgram: inProgram.has(activity.id) }))
  const ownCalendarCount = activeActivities.length - gridActivities.length
  const scheduleHorizon = deriveScheduleHorizon({ year: program.year, periodStart: program.periodStart, periodEnd: program.periodEnd })
  const generalViewCode = sheets.find((sheet) => sheet.programId === program.id && sheet.code === "pdtp_general")?.code
    ?? sheets.find((sheet) => sheet.programId === program.id)?.code
    ?? "pdtp_general"

  return (
    <Tabs value={activeStep} onValueChange={changeStep}>
      <Card as="section" className="mb-4 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-h3 text-[var(--color-text)]">Editor del programa anual</p>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              {countOf(activeActivities.length, "actividad activa", "actividades activas")} · {countOf(activities.length - activeActivities.length, "retirada", "retiradas")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="secondary"><Link href={`/prevencion/pdtp/${program.id}`}>Ver programa</Link></Button>
            <Button type="button" size="sm" onClick={openAdd}><Plus size={14} aria-hidden />Agregar actividad</Button>
          </div>
        </div>
      </Card>

      <TabsList className="w-full justify-start overflow-x-auto" aria-label="Secciones del editor">
        {STEPS.map((step, index) => (
          <TabsTrigger key={step.value} value={step.value}>{index + 1}. {step.label}</TabsTrigger>
        ))}
      </TabsList>

      {!restored ? (
        <p className="py-6 text-sm text-[var(--color-text-muted)]">Abriendo el editor…</p>
      ) : (
      <>
      <TabsContent value="actividades" className="space-y-5">
        <section>
          <h3 className="mb-2 text-h3 text-[var(--color-text)]">Actividades guardadas ({activities.length})</h3>
          <ActividadesTab
            programId={program.id}
            programYear={program.year}
            periodStart={program.periodStart}
            periodEnd={program.periodEnd}
            activities={activities}
            schedule={schedule}
            responsibleCatalog={responsibleCatalog}
            catalogActivities={catalogActivities}
            objectives={objectives}
            connectors={connectors}
            programWorksites={programWorksites}
            adoptedTitles={adoptedTitles}
            canCreateCatalogActivity={canCreateCatalogActivity}
            canLinkAllWorksites={canLinkAllWorksites}
            capabilities={capabilities}
            populationHints={populationHints}
            linkStates={linkStates}
            onAdd={openAdd}
            savedActivity={savedActivity}
            activityExecutionConfigs={activityExecutionConfigs}
            activityReminderRules={activityReminderRules}
          />
        </section>

        <details className={cardSurface()}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--color-text)]">
            Objetivos del programa{objectives.length > 0 ? ` (${objectives.length})` : ""}
          </summary>
          <div className="border-t border-[var(--color-border)] p-4">
            <ObjetivosTab programId={program.id} objectives={objectives} activities={titledActivities} />
          </div>
        </details>

        <details className={cardSurface()}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--color-text)]">
            Programación global avanzada
          </summary>
          <div className="space-y-4 border-t border-[var(--color-border)] p-4">
            {ownCalendarCount > 0 && (
              <p className="text-sm text-[var(--color-text-muted)]">
                {countOf(ownCalendarCount, "actividad se planifica", "actividades se planifican")} con su propia fecha o frecuencia y no {ownCalendarCount === 1 ? "aparece" : "aparecen"} en esta grilla: cámbiala en «Editar».
              </p>
            )}
            <ScheduleOverview activities={gridActivities} schedule={schedule} horizon={scheduleHorizon} />
            <PlanificacionTab
              programId={program.id}
              year={program.year}
              periodStart={program.periodStart}
              periodEnd={program.periodEnd}
              activities={gridActivities}
              schedule={schedule}
              responsibleCatalog={responsibleCatalog}
            />
          </div>
        </details>
      </TabsContent>

      <TabsContent value="faenas" className="space-y-5">
        {visibleWorksites.length === 0 ? (
          <EmptyState
            title="No tienes faenas visibles"
            description="Los ajustes se definen únicamente sobre las faenas que tu cuenta puede administrar."
          />
        ) : (
          <>
            {canManageWorksiteMembership && (
              <details className={cardSurface()} open={scopeOpen}>
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--color-text)]">
                  Faenas del programa
                </summary>
                <div className="border-t border-[var(--color-border)] p-4">
                  <WorksiteScopePanel
                    programId={program.id}
                    visibleWorksites={visibleWorksites}
                    memberWorksiteIds={memberWorksiteIds}
                    appliesToAllWorksites={program.appliesToAllWorksites}
                  />
                </div>
              </details>
            )}
            <WorksiteAdjustmentsPanel
              programId={program.id}
              activities={titledActivities}
              schedule={schedule}
              visibleWorksites={visibleWorksites}
              memberWorksiteIds={memberWorksiteIds}
              appliesToAllWorksites={program.appliesToAllWorksites}
              exclusions={activityWorksiteExclusions}
              params={activityWorksiteParams}
              overrides={activityScheduleOverrides}
              responsibleCatalog={responsibleCatalog}
            />
          </>
        )}
      </TabsContent>

      <TabsContent value="revision" className="space-y-5">
        {legalFolder && (
          <DocumentRequirementsPanel programId={program.id} {...legalFolder} />
        )}
        <ExecutorAssignmentsPanel
          programId={program.id}
          activities={titledActivities}
          roleOptions={executorRoleOptions}
          assignments={executorAssignments}
          coverageIssues={coverageIssues}
        />
        <ReviewTab
          onOpenActivities={() => changeStep("actividades")}
          onOpenWorksites={() => changeStep("faenas")}
          canChooseWorksites={canManageWorksiteMembership}
          program={program}
          activities={titledActivities}
          submitBlockers={submitBlockers}
          canViewProgram={canViewProgram}
          responsibleCatalog={responsibleCatalog}
          visibleWorksites={visibleWorksites}
          memberWorksiteIds={memberWorksiteIds}
          appliesToAllWorksites={program.appliesToAllWorksites}
          activityWorksiteExclusions={activityWorksiteExclusions}
          baseComparison={baseComparison}
          revisionDiffDecisions={revisionDiffDecisions}
        />

        <details className={cardSurface()}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--color-text)]">Datos del programa</summary>
          <div className="border-t border-[var(--color-border)] p-4">
            <MetadataTab program={program} canDelete={canDelete} activities={activities} />
          </div>
        </details>

        <details className={cardSurface()}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--color-text)]">Vistas operativas e importación administrativa</summary>
          <div className="space-y-6 border-t border-[var(--color-border)] p-4">
            <SheetsTab programId={program.id} sheets={sheets} userId={userId} />
            <ImportExcelSection programId={program.id} visibleWorksites={visibleWorksites} catalogActivities={catalogActivities} />
          </div>
        </details>
      </TabsContent>
      </>
      )}
      <AddActivityDialog
        open={addOpen}
        onClose={closeAdd}
        onSaved={(saved) => { setSavedActivity(saved); closeAdd() }}
        programId={program.id}
        responsibleCatalog={responsibleCatalog}
        catalogActivities={activitiesToAdd}
        generalViewCode={generalViewCode}
        programYear={program.year}
        programPeriodStart={program.periodStart}
        programPeriodEnd={program.periodEnd}
        connectors={connectors}
        programWorksites={programWorksites}
        canLinkAllWorksites={canLinkAllWorksites}
        capabilities={capabilities}
        populationHints={populationHints}
        initialCatalogActivityId={catalogToAdd}
        canCreateCatalogActivity={canCreateCatalogActivity}
      />
    </Tabs>
  )
}
