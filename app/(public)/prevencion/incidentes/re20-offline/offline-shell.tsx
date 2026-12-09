"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { toast } from "@/lib/toast"
import { cn, formatDateTime } from "@/lib/utils"
import {
  countRe20OfflineDraftsByOwner,
  clearRe20VerifiedUser,
  deleteRe20OfflineDraft,
  recentRe20VerifiedUser,
  rememberRe20VerifiedUser,
  listRe20OfflineDrafts,
  type OfflineDraft,
} from "@/lib/prevention/re20-offline-drafts"
import { Re20WorkspaceShell } from "@/app/(app)/prevencion/incidentes/[id]/re20/re20-workspace-shell"
import type { Re20LocalDraft } from "@/app/(app)/prevencion/incidentes/[id]/re20/types"
import { IncidentReportForm } from "@/app/(app)/prevencion/incidentes/reportar/incident-report-form"
import type { RosterWorker } from "@/app/(app)/prevencion/incidentes/reportar/incident-people-fields"
import { cardSurface } from "@/components/ui/card"

type OfflineReportConfig = { worksites: Array<{ id: string; name: string; code: string }>; defaultDate: string; defaultTime: string; defaultCompanyName?: string; roster?: RosterWorker[] }

function currentChileDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date())
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return { date: `${value.year}-${value.month}-${value.day}`, time: `${value.hour}:${value.minute}` }
}

/**
 * Resultado de verificar la sesión: `user` (sesión viva), `none` (el servidor
 * dice que no hay sesión) o `network` (no se pudo preguntar: sin red o error del
 * servidor). La pantalla es pública: sin una persona verificada no se muestra ni
 * se envía nada de nadie (INC-10).
 */
async function verifySession(): Promise<{ kind: "user"; userId: string } | { kind: "none" } | { kind: "network" }> {
  try {
    const response = await fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" })
    if (response.status === 401 || response.status === 403) return { kind: "none" }
    if (!response.ok) return { kind: "network" }
    const body = await response.json() as { user?: { id?: unknown } } | null
    return typeof body?.user?.id === "string" && body.user.id ? { kind: "user", userId: body.user.id } : { kind: "none" }
  } catch {
    return { kind: "network" }
  }
}

/**
 * Trabajo sin conexión de Incidentes / RE-20. Sólo muestra los borradores de la
 * persona cuya sesión se verifica contra el servidor; los de otra cuenta (o
 * todos, si no hay sesión verificable) quedan guardados y esperando a su dueña:
 * aquí sólo se informa cuántos son, sin mostrar su contenido ni borrarlos.
 */
export function Re20OfflineShell() {
  const [loaded, setLoaded] = useState(false)
  const [ownerUserId, setOwnerUserId] = useState<string | null>(null)
  const [sessionVerified, setSessionVerified] = useState(false)
  /** Borradores de otras cuentas (o todos si no se verificó la sesión): sólo el conteo. */
  const [foreignCount, setForeignCount] = useState(0)
  const [drafts, setDrafts] = useState<Array<OfflineDraft<unknown>>>([])
  const [workspaceDrafts, setWorkspaceDrafts] = useState<Array<OfflineDraft<Re20LocalDraft>>>([])
  const [selectedDraftId, setSelectedDraftId] = useState("")
  const [reportConfig, setReportConfig] = useState<OfflineReportConfig | null>(null)
  const [showOfflineReportForm, setShowOfflineReportForm] = useState(false)
  const [confirmingPurge, setConfirmingPurge] = useState(false)
  const [purging, setPurging] = useState(false)

  const load = useCallback(async () => {
    try {
      const session = await verifySession()
      let sessionUserId: string | null = null
      if (session.kind === "user") {
        sessionUserId = session.userId
        rememberRe20VerifiedUser(session.userId)
      } else if (session.kind === "none") {
        clearRe20VerifiedUser()
      } else {
        // Sin red: vale la última persona verificada en este turno (12 h).
        sessionUserId = recentRe20VerifiedUser()
      }
      const counts = await countRe20OfflineDraftsByOwner()
      const owner = sessionUserId && counts[sessionUserId] ? sessionUserId : null
      const stored = owner ? await listRe20OfflineDrafts<unknown>(owner) : []
      setSessionVerified(sessionUserId !== null)
      setForeignCount(Object.entries(counts).filter(([id]) => id !== sessionUserId).reduce((sum, [, n]) => sum + n, 0))
      const workspaces = stored.filter((draft): draft is OfflineDraft<Re20LocalDraft> => draft.kind === "incident_workspace")
      setOwnerUserId(owner)
      setDrafts(stored)
      setWorkspaceDrafts(workspaces)
      setReportConfig(stored.find((draft) => draft.kind === "incident_report_config")?.payload as OfflineReportConfig | undefined ?? null)
      setSelectedDraftId((current) => (workspaces.some((draft) => draft.id === current) ? current : workspaces[0]?.id ?? ""))
    } catch {
      /* sin almacenamiento local no hay nada que mostrar: queda el estado vacío */
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** Borra sólo lo de la persona con sesión verificada: lo de otras cuentas espera a su dueña. */
  async function purgeLocalData() {
    setPurging(true)
    try {
      if (ownerUserId) for (const draft of drafts) await deleteRe20OfflineDraft(ownerUserId, draft.id)
      toast.success("Se borró lo tuyo guardado en este equipo")
      setShowOfflineReportForm(false)
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo borrar lo guardado en este equipo")
    } finally {
      setPurging(false)
      setConfirmingPurge(false)
    }
  }

  const selectedDraft = workspaceDrafts.find((draft) => draft.id === selectedDraftId) ?? workspaceDrafts[0]
  const payload = selectedDraft?.payload
  const context = payload?.context
  const reportCount = drafts.filter((item) => item.kind === "incident_report").length
  const hasWork = reportCount > 0 || workspaceDrafts.length > 0

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 bg-[var(--color-bg)] px-4 py-6 text-[var(--color-text)] md:px-8">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Trabajo sin conexión</h1>
        <p className="max-w-3xl text-sm text-[var(--color-text-muted)]">Aquí sigues los borradores de investigación y los reportes guardados en este equipo. Para enviarlos, abre la aplicación con sesión y conexión. No cierres sesión hasta entonces: al cerrarla, lo guardado aquí se borra.</p>
      </header>

      {loaded && foreignCount > 0 && (
        <Callout tone="warning" role="status" title="Hay trabajo guardado de otra cuenta en este equipo">
          <p>
            {sessionVerified
              ? `Hay ${foreignCount} ${foreignCount === 1 ? "registro guardado" : "registros guardados"} de otra cuenta en este equipo. No se muestran ni se envían con tu sesión: quedan esperando a su dueña. Para enviarlos, que inicie sesión con esa cuenta.`
              : `Hay ${foreignCount} ${foreignCount === 1 ? "registro guardado" : "registros guardados"} en este equipo y no se pudo comprobar de quién es la sesión actual (sin conexión o sin sesión iniciada, o la última verificación tiene más de 12 horas). No se muestran ni se envían. Abre esta pantalla con conexión y sesión iniciada para verlos y enviarlos.`}
          </p>
        </Callout>
      )}

      {loaded && !ownerUserId && (
        <EmptyState
          align="start"
          title={foreignCount > 0 ? "No hay trabajo tuyo guardado en este equipo" : "No hay trabajo guardado en este equipo"}
          description="Lo que escribas sin conexión en un reporte o en un expediente de investigación se guarda aquí solo. Para tener un expediente a mano, ábrelo con conexión y sigue trabajando aunque se corte la señal."
          action={<Button asChild variant="secondary" size="sm"><Link href="/prevencion/incidentes">Ir a incidentes</Link></Button>}
        />
      )}

      {ownerUserId && <>
        <Callout tone="warning" role="status" title="Este equipo guarda casos abiertos">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>Lo que ves aquí lo guardaste tú con tu sesión actual. Lo guardado por otras cuentas no se muestra.</p>
            <Button type="button" size="sm" variant="ghost-danger" onClick={() => setConfirmingPurge(true)}>Borrar lo guardado en este equipo</Button>
          </div>
        </Callout>
        <ConfirmDialog
          open={confirmingPurge}
          onOpenChange={setConfirmingPurge}
          title="Borrar lo guardado en este equipo"
          description="Se borran tus reportes sin enviar y tus borradores de investigación en este equipo (lo de otras cuentas no se toca). Lo que no se haya enviado se pierde y no se puede deshacer."
          confirmLabel="Borrar todo"
          variant="destructive"
          loading={purging}
          onConfirm={() => { void purgeLocalData() }}
        />
        <Callout tone="info" role="status">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>
              {hasWork
                ? `${reportCount} ${reportCount === 1 ? "reporte guardado" : "reportes guardados"} en este equipo · ${workspaceDrafts.length} ${workspaceDrafts.length === 1 ? "expediente" : "expedientes"} de investigación con cambios sin enviar.`
                : "No hay reportes ni expedientes con cambios sin enviar en este equipo."}
            </p>
            <Button type="button" size="sm" variant="secondary" onClick={() => void load()}>Actualizar lista</Button>
          </div>
        </Callout>

        {workspaceDrafts.length === 0 ? (
          <EmptyState
            compact
            align="start"
            title="No hay expedientes con cambios guardados en este equipo"
            description="Lo que escribas en un expediente sin conexión se guarda aquí solo. Para trabajar uno sin señal, ábrelo con conexión antes de salir a terreno."
          />
        ) : <>
          {workspaceDrafts.length > 1 && (
            <nav aria-label="Expedientes guardados en este equipo" className="flex gap-2 overflow-x-auto pb-1">
              {workspaceDrafts.map((draft) => {
                const active = (selectedDraft?.id ?? "") === draft.id
                return (
                  <button key={draft.id} type="button" aria-current={active ? "page" : undefined} onClick={() => setSelectedDraftId(draft.id)} className={`min-h-11 shrink-0 rounded-[var(--radius-lg)] border px-3 py-2 text-left text-sm transition-colors duration-150 ${active ? "border-[var(--color-primary)] bg-[var(--color-primary-tint)] text-[var(--color-primary-ink)]" : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-2)]"}`}>
                    <span className="block font-semibold">{draft.payload.context?.incident?.code ?? "Incidente"}</span>
                    <span className="block text-xs tabular-nums text-[var(--color-text-muted)]">Guardado {formatDateTime(draft.updatedAt)}</span>
                  </button>
                )
              })}
            </nav>
          )}
          {payload && context ? (
            <Re20WorkspaceShell
              key={selectedDraft?.id}
              incident={{ ...context.incident, location: context.incident.location ?? "", isFatalOrSerious: context.incident.isFatalOrSerious ?? false }}
              workspace={{ version: payload.baseVersion, data: payload.baseData, updatedAt: payload.savedAt }}
              policy={context.policy}
              options={context.options}
              qualityReviews={context.qualityReviews}
              legacyInvestigation={context.legacyInvestigation}
              sensitivePayload={(payload.sensitive as Record<string, unknown> | undefined) ?? null}
              sensitiveLoadError={null}
              permissions={{
                canInvestigate: true,
                canSensitive: context.canSensitive,
                canNotify: context.canNotify,
                canReview: context.canReview,
                canConfigure: false,
                canConfirmDiffusion: context.canConfirmDiffusion,
              }}
              currentUser={context.currentUser}
              userId={ownerUserId}
              people={context.people ?? []}
              involvedPeople={context.involvedPeople ?? []}
              diffusions={context.diffusions}
              notifications={context.notifications}
              capa={context.capa}
              initialPurpose=""
              offlineOnly
              initialLocalDraft={payload}
            />
          ) : (
            <Callout tone="warning">Este borrador se guardó con una versión anterior y no trae lo necesario para abrirlo sin conexión. Sus datos se conservan: ábrelo con conexión desde el incidente.</Callout>
          )}
        </>}

        <section aria-labelledby="offline-report-title" className={cn(cardSurface(), "space-y-3 p-4")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="offline-report-title" className="font-semibold">Nuevo reporte de incidente</h2>
              <p className="mt-1 text-sm text-[var(--color-text-muted)]">Se guarda en este equipo y se envía solo cuando abras la aplicación con conexión.</p>
            </div>
            {reportConfig && <Button type="button" variant="secondary" onClick={() => setShowOfflineReportForm((visible) => !visible)}>{showOfflineReportForm ? "Cerrar formulario" : "Crear reporte sin conexión"}</Button>}
          </div>
          {!reportConfig && <p className="text-sm text-[var(--color-text-muted)]">Para reportar sin conexión, abre «Reportar incidente» una vez con conexión: así quedan guardadas en este equipo las faenas que puedes usar.</p>}
          {showOfflineReportForm && reportConfig && (() => { const now = currentChileDateTime(); return <IncidentReportForm key={ownerUserId} worksites={reportConfig.worksites} defaultDate={now.date} defaultTime={now.time} userId={ownerUserId} defaultCompanyName={reportConfig.defaultCompanyName ?? ""} roster={reportConfig.roster} offlineOnly /> })()}
        </section>
      </>}
    </main>
  )
}
