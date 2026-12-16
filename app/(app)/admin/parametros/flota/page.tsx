import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import {
  getFleetDailyReportLastRun,
  listFleetReportCandidates,
  listFleetReportRoleUserIds,
  listFleetReportUsersByIds,
  type FleetDailyReportLastRun,
} from "@/lib/services/fleet-daily-report"
import { getIdleTarget } from "@/lib/services/fleet-shifts"
import {
  FLEET_REPORT_SECTION_SPECS,
  FLEET_REPORT_THRESHOLD_SPECS,
  getFleetReportSettings,
} from "@/lib/settings/fleet-report"
import { formatDate, formatDateTime } from "@/lib/utils"
import { FleetReportSettingsForm, type FleetReportPerson } from "./form"
import { FleetReportPreviewButton } from "./preview-button"

export const metadata: Metadata = { title: "Informe diario de flota" }

/** Qué pasó en la última corrida de las 07:00, en una línea que se entiende sin saber de crones. */
function lastRunSummary(run: FleetDailyReportLastRun): { text: string; tone: "ok" | "warning" | "danger" | "muted" } {
  const day = formatDate(run.reportDay)
  switch (run.outcome) {
    case "success":
      return run.sent > 0
        ? { text: `Informe del ${day} enviado a ${run.sent} de ${run.recipients}.`, tone: "ok" }
        : { text: `Informe del ${day}: ya se había enviado a las ${run.recipients} personas de la lista.`, tone: "muted" }
    case "partial":
      return { text: `Informe del ${day} enviado a ${run.sent}; a ${run.failed} no llegó${run.reason ? ` (${run.reason})` : ""}.`, tone: "warning" }
    case "failed":
      return { text: `El informe del ${day} no se pudo enviar${run.reason ? `: ${run.reason}` : "."}`, tone: "danger" }
    case "disabled":
      return { text: `El informe del ${day} no se envió${run.reason ? `: ${run.reason}` : "."}`, tone: "muted" }
  }
}

const TONE_CLASS = {
  ok: "text-[var(--color-success-ink)]",
  warning: "text-[var(--color-warning-ink)]",
  danger: "text-[var(--color-danger-ink)]",
  muted: "text-[var(--color-text-muted)]",
} as const

/**
 * El correo diario de GPS y ralentí: si se envía, a quién, qué secciones lleva
 * y con qué umbrales (`lib/settings/fleet-report.ts`). La meta de ralentí no se
 * repite aquí: es la de Flota › Turnos.
 */
export default async function FleetReportSettingsPage() {
  let session
  try {
    session = await requirePermission("admin:ops_settings")
  } catch {
    redirect("/forbidden")
  }

  const [settings, candidates, lastRun, idleTarget] = await Promise.all([
    getFleetReportSettings(),
    listFleetReportCandidates(),
    getFleetDailyReportLastRun(),
    getIdleTarget(),
  ])
  const recipientsFromRole = settings.recipientIds === null
  const recipientIds = settings.recipientIds ?? await listFleetReportRoleUserIds()

  // Quien sigue en la lista pero ya no es elegible (desactivado o sin correo) se muestra con su aviso.
  const candidateIds = new Set(candidates.map((person) => person.id))
  const missing = await listFleetReportUsersByIds(recipientIds.filter((id) => !candidateIds.has(id)))
  const people: FleetReportPerson[] = [...candidates, ...missing]

  const summary = lastRun ? lastRunSummary(lastRun) : null
  // A quién se puede mandar una prueba: quien no apagó los correos, y siempre uno mismo.
  const previewOptions = candidates
    .filter((person) => person.emailNotifications || person.id === session.user.id)
    .map(({ id, name, email }) => ({ id, name, email }))

  return (
    <PageContainer>
      <PageHeader
        title="Informe diario de flota"
        description="El correo de GPS y ralentí que sale a las 07:00: si se envía, a quién, qué incluye y con qué umbrales."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Parámetros de negocio" },
          { label: "Informe de flota" },
        ]}
        actions={<FleetReportPreviewButton selfId={session.user.id} options={previewOptions} />}
      />

      <FleetReportSettingsForm
        enabled={settings.enabled}
        recipientIds={recipientIds}
        recipientsFromRole={recipientsFromRole}
        people={people}
        sections={settings.sections}
        sectionSpecs={FLEET_REPORT_SECTION_SPECS}
        thresholds={settings.thresholds}
        thresholdSpecs={FLEET_REPORT_THRESHOLD_SPECS}
        lastRunNote={lastRun && summary ? (
          <>
            <span className="font-medium">Último envío: </span>
            <span className={TONE_CLASS[summary.tone]}>{summary.text}</span>{" "}
            <span className="text-[var(--color-text-muted)]">Corrió el {formatDateTime(lastRun.ranAt)}.</span>
          </>
        ) : (
          <span className="text-[var(--color-text-muted)]">
            <span className="font-medium">Último envío:</span> todavía no hay registro.
          </span>
        )}
        idleTargetNote={(
          <>
            La meta de ralentí ({Math.round(idleTarget * 100)} %) se edita en{" "}
            <Link href="/flota/turnos" className="font-semibold text-[var(--color-primary-ink)] hover:underline">
              Flota › Turnos
            </Link>
            . No se repite aquí para que no existan dos números para la misma meta.
          </>
        )}
      />
    </PageContainer>
  )
}
