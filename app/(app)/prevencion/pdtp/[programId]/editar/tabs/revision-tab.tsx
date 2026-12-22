"use client"

import { Card } from "@/components/ui/card"
import * as React from "react"
import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

import type { pdtpPrograms } from "@/db/schema"
import type { PdtpBaseComparison, PdtpRevisionDiff } from "@/lib/services/prevention-pdtp"
import { RevisionDiffDecisions } from "../revision-diff-decisions"
import { countOf, pluralize } from "@/lib/utils"

import type { PdtpActivityRow } from "./types"

const REVIEW_LINK = "inline-flex min-h-6 items-center font-medium text-[var(--color-primary)] hover:underline pointer-coarse:min-h-11"

export function ReviewTab({
  program,
  activities,
  responsibleCatalog,
  visibleWorksites,
  memberWorksiteIds,
  appliesToAllWorksites,
  activityWorksiteExclusions,
  baseComparison,
  revisionDiffDecisions,
  submitBlockers = [],
  canViewProgram = false,
  onOpenActivities,
}: {
  program: typeof pdtpPrograms.$inferSelect
  activities: PdtpActivityRow[]
  responsibleCatalog: Array<{ slug: string; displayName: string }>
  visibleWorksites: Array<{ id: string; name: string; code: string }>
  memberWorksiteIds: string[]
  appliesToAllWorksites: boolean
  activityWorksiteExclusions: Array<{ activityId: string; worksiteId: string; reason: string }>
  baseComparison: (PdtpBaseComparison | PdtpRevisionDiff) | null
  revisionDiffDecisions: Array<{ activityIdentity: string; decision: "applied" | "kept"; decidedAt: string }>
  submitBlockers?: string[]
  canViewProgram?: boolean
  /** La URL puede traer ya `?seccion=actividades`: sin cambiar la pestaña, el enlace no hacía nada. */
  onOpenActivities?: () => void
}) {
  const activeActivities = activities.filter((activity) => activity.status === "active")
  const missingSchedule = activeActivities.filter((activity) => (
    (activity.scheduleMode ?? "scheduled") === "scheduled" && !activity.recurrenceRule && activity.sourceSheetRow === 0
  ) || (activity.scheduleMode === "triggered" && !activity.triggerDescription))
  const unclassified = activeActivities.filter((activity) => activity.scheduleClassificationStatus === "needs_review")
  /* El checklist dejó de contar como evidencia declarada: su motor se retiró y
   * nadie puede crear uno. Lo único que queda es el requisito explícito. */
  const missingEvidenceActivities = activeActivities.filter((activity) => !activity.evidenceRequirement?.trim())
  const missingEvidence = missingEvidenceActivities.length
  const checks = [
    { label: "Datos básicos", ok: !!program.title.trim(), detail: program.title },
    { label: "Actividades", ok: activeActivities.length > 0, detail: activeActivities.length > 0 ? `${activeActivities.length} ${pluralize(activeActivities.length, "activa")}` : "Agrega al menos una actividad activa" },
    { label: "Cuándo se realiza", ok: unclassified.length === 0, detail: unclassified.length === 0 ? "Todas lo tienen confirmado" : unclassified.length === 1 ? "1 necesita que decidas cuándo se realiza" : `${unclassified.length} necesitan que decidas cuándo se realizan`, missing: unclassified, fix: "Confirmar cuándo se hacen en Actividades" },
    { label: "Programación", ok: missingSchedule.length === 0, detail: missingSchedule.length === 0 ? "Todas tienen sus fechas o su frecuencia" : `${missingSchedule.length} sin decir cada cuánto o cuándo se ${missingSchedule.length === 1 ? "realiza" : "realizan"}`, missing: missingSchedule, fix: "Completar la programación en Actividades" },
    { label: "Evidencia mínima", ok: missingEvidence === 0, detail: missingEvidence === 0 ? "Requisito definido en cada actividad" : `${missingEvidence} sin requisito de evidencia declarado`, missing: missingEvidenceActivities, fix: "Definir evidencia en Actividades" },
  ]
  const ready = checks.every((check) => check.ok) && submitBlockers.length === 0

  return (
    <Card as="section" className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-4">
        <div>
          <h3 className="text-base font-semibold text-[var(--color-text)]">Revisión antes de enviar</h3>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">Comprueba que no falte nada antes de enviar el programa a revisión.</p>
        </div>
        <MetaBadge meta={{ label: `${ready ? "Listo para revisar" : "Faltan datos"}`, variant: ready ? "success" : "warning" }} dot />
      </div>
      <ul className="divide-y divide-[var(--color-border)]">
        {checks.map((check) => (
          <li key={check.label} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
            <div className="min-w-0">
              <span className="font-medium text-[var(--color-text)]">{check.label}</span>
              {check.missing && check.missing.length > 0 && (
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Faltan: {check.missing.slice(0, 6).map((activity) => `N°${activity.n}`).join(", ")}
                  {check.missing.length > 6 ? ` y ${check.missing.length - 6} más` : ""}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 text-right">
              <span className={check.ok ? "text-[var(--color-success-ink)]" : "text-[var(--color-signal-ink)]"}>{check.ok ? "Completo" : check.detail}</span>
              {check.fix && !check.ok && (
                <Link
                  href={`/prevencion/pdtp/${program.id}/editar?seccion=actividades`}
                  className={REVIEW_LINK}
                  onClick={onOpenActivities}
                >
                  {check.fix}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
      {submitBlockers.length > 0 && (
        <Callout tone="warning" className="mx-4 my-4" title="Esto impide enviar a revisión">
          <ul className="list-disc space-y-1 pl-4">
            {submitBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
          </ul>
          {canViewProgram && (
            <Link href={`/prevencion/pdtp/${program.id}/habilitacion?pestana=problemas`} className={REVIEW_LINK}>
              Ver problemas por actividad
            </Link>
          )}
        </Callout>
      )}
      {missingEvidence > 0 && (
        <Callout tone="warning" className="mx-4 my-4" title="Declara el requisito antes de enviar">
          <p>
            Aquí defines qué respaldo mínimo debe quedar para acreditar cada actividad; no adjuntas el archivo en esta revisión.
          </p>
          <p className="mt-1">
            El archivo, registro u observación se incorpora al registrar la ejecución o en el módulo donde se hace la actividad.
          </p>
        </Callout>
      )}
      <div className="border-t border-[var(--color-border)] bg-[var(--color-surface-2)] px-4 py-3 text-xs text-[var(--color-text-muted)]">
        Al enviar a revisión, el contenido queda fijo mientras se aprueba.{" "}
        {canViewProgram
          ? <Link href={`/prevencion/pdtp/${program.id}`} className={REVIEW_LINK}>Enviar a revisión desde la ficha del programa</Link>
          : "Se envía desde la ficha del programa."}
      </div>
      <AudiencePreviewPanel
        activities={activities}
        responsibleCatalog={responsibleCatalog}
        visibleWorksites={visibleWorksites}
        memberWorksiteIds={memberWorksiteIds}
        appliesToAllWorksites={appliesToAllWorksites}
        exclusions={activityWorksiteExclusions}
      />
      {baseComparison && <BaseComparisonPanel comparison={baseComparison} programId={program.id} decisions={revisionDiffDecisions} />}
    </Card>
  )
}

function BaseComparisonPanel({
  comparison,
  programId,
  decisions,
}: {
  comparison: PdtpBaseComparison | PdtpRevisionDiff
  programId: string
  decisions: Array<{ activityIdentity: string; decision: "applied" | "kept"; decidedAt: string }>
}) {
  const metrics = [
    ["Agregadas", comparison.addedActivities],
    ["Retiradas", comparison.retiredActivities],
    ["Modificadas", comparison.modifiedActivities],
    ["Semanas cambiadas", comparison.scheduleCellsChanged],
    ["Ajustes por faena", comparison.worksiteAdjustments],
    ["Exclusiones", comparison.worksiteExclusions],
  ] as const
  return (
    <div className="border-t border-[var(--color-border)] px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-h3 text-[var(--color-text)]">Cambios frente a la Base vigente</h4>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Revisión {comparison.sourceRevision}
          </p>
        </div>
        {comparison.missingActivities > 0 && (
          <MetaBadge meta={{ label: countOf(comparison.missingActivities, "eliminada físicamente", "eliminadas físicamente"), variant: "danger" }} />
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] sm:grid-cols-3">
        {metrics.map(([label, value]) => (
          <div key={label} className="bg-[var(--color-surface)] px-3 py-2">
            <dt className="text-xs text-[var(--color-text-muted)]">{label}</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold text-[var(--color-text)]">{value}</dd>
          </div>
        ))}
      </dl>
      {"items" in comparison && comparison.items.length > 0 && (
        <RevisionDiffDecisions programId={programId} items={comparison.items} decisions={decisions} />
      )}
    </div>
  )
}

/**
 * Previsualiza qué actividades ve cada responsable/audiencia sin crear
 * copias ni consultas nuevas: filtra en el cliente sobre `responsibleSlugs`
 * y `audienceRoles`, que ya son datos generales por actividad (no una tabla
 * especial por hoja). La dimensión de faena reutiliza `pdtpProgramWorksites`
 * (membresía) y `pdtpActivityWorksiteExclusions` (excepción puntual), ya
 * cargadas por la página del editor. La ausencia de membresías sólo equivale
 * a alcance corporativo cuando `appliesToAllWorksites` lo declara; un alcance
 * pendiente queda vacío para no presentar como ejecutable una faena que no
 * está habilitada.
 */
export function AudiencePreviewPanel({
  activities,
  responsibleCatalog,
  visibleWorksites = [],
  memberWorksiteIds = [],
  appliesToAllWorksites,
  exclusions = [],
}: {
  activities: PdtpActivityRow[]
  responsibleCatalog: Array<{ slug: string; displayName: string }>
  visibleWorksites?: Array<{ id: string; name: string; code: string }>
  memberWorksiteIds?: string[]
  appliesToAllWorksites: boolean
  exclusions?: Array<{ activityId: string; worksiteId: string }>
}) {
  const ALL = "__all__"
  const [responsableSlug, setResponsableSlug] = React.useState(ALL)
  const [audienceRole, setAudienceRole] = React.useState(ALL)
  const [worksiteId, setWorksiteId] = React.useState(ALL)

  const labelBySlug = new Map(responsibleCatalog.map((r) => [r.slug, r.displayName]))
  const audienceRoles = [...new Set(activities.flatMap((activity) => (Array.isArray(activity.audienceRoles) ? activity.audienceRoles as string[] : [])))].sort()

  const worksiteSelected = worksiteId !== ALL
  const worksiteCanOperate = !worksiteSelected || (memberWorksiteIds.length > 0
    ? memberWorksiteIds.includes(worksiteId)
    : appliesToAllWorksites)
  const excludedActivityIds = new Set(worksiteSelected ? exclusions.filter((e) => e.worksiteId === worksiteId).map((e) => e.activityId) : [])

  const filtered = !worksiteCanOperate ? [] : activities.filter((activity) => {
    if (worksiteSelected && excludedActivityIds.has(activity.id)) return false
    const responsibleSlugs = Array.isArray(activity.responsibleSlugs) ? activity.responsibleSlugs as string[] : []
    if (responsableSlug !== ALL && !responsibleSlugs.includes(responsableSlug)) return false
    if (audienceRole !== ALL) {
      const roles = Array.isArray(activity.audienceRoles) ? activity.audienceRoles as string[] : []
      if (!roles.includes(audienceRole)) return false
    }
    return true
  })

  return (
    <div className="border-t border-[var(--color-border)] px-4 py-4">
      <h4 className="text-h3 text-[var(--color-text)]">Previsualizar por responsable, audiencia o faena</h4>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">Muestra exactamente qué actividades vería esa combinación, sin crear una copia del programa.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Select value={responsableSlug} onValueChange={setResponsableSlug}>
          <SelectTrigger className="w-56" aria-label="Responsable"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos los responsables</SelectItem>
            {responsibleCatalog.map((r) => <SelectItem key={r.slug} value={r.slug}>{r.displayName}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={audienceRole} onValueChange={setAudienceRole}>
          <SelectTrigger className="w-56" aria-label="Audiencia"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todas las audiencias</SelectItem>
            {audienceRoles.map((role) => <SelectItem key={role} value={role}>{role}</SelectItem>)}
          </SelectContent>
        </Select>
        {visibleWorksites.length > 0 && (
          <Select value={worksiteId} onValueChange={setWorksiteId}>
            <SelectTrigger className="w-56" aria-label="Faena"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas las faenas</SelectItem>
              {visibleWorksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
      {audienceRoles.length === 0 && responsableSlug === ALL && (
        <p className="mt-2 text-xs text-[var(--color-text-subtle)]">Ninguna actividad tiene audiencia asignada todavía; el filtro por responsable sigue disponible.</p>
      )}
      {worksiteSelected && !worksiteCanOperate ? (
        <Callout tone="warning" className="mt-3 text-xs">
          Esta faena no está habilitada para este programa: la membresía declarada no la incluye.
        </Callout>
      ) : (
        <p className="mt-3 text-sm text-[var(--color-text)]">
          {filtered.length} de {countOf(activities.length, "actividad visible", "actividades visibles")} para esta combinación.
        </p>
      )}
      {filtered.length > 0 && (filtered.length !== activities.length) && (
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-[var(--color-text-muted)]">
          {filtered.map((activity) => (
            <li key={activity.id}>
              N°{activity.n} · {activity.activity} · {activity.responsibleDisplay || labelBySlug.get((Array.isArray(activity.responsibleSlugs) ? activity.responsibleSlugs as string[] : [])[0] ?? "") || "Sin responsable"}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── Tab Planificación: matriz semanal editable con bulk-fill por fila ──────
