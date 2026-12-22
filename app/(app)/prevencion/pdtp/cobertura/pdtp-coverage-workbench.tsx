"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useSafeShellHeader } from "@/components/layout/header-context"
import { Pagination } from "@/components/ui/pagination"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmptyState } from "@/components/ui/empty-state"
import { Callout } from "@/components/ui/callout"
import { Textarea } from "@/components/ui/textarea"
import { countOf, formatDate, matchesQuery, todayInChile } from "@/lib/utils"
import { plainDaysUntil, type PdtpMiperClock } from "@/lib/prevention/pdtp/miper-coverage-shared"
import { useOperation } from "@/lib/hooks/use-operation"
import { Field } from "@/components/ui/field"
import type { getPdtpCoverage } from "@/lib/services/prevention-risk-legal"
import { linkPdtpActivitySourceAction, resolvePdtpUpdateObligationAction } from "./actions"

type Coverage = Awaited<ReturnType<typeof getPdtpCoverage>>
type Source = { id: string; worksiteId: string; label: string }
/** Opciones seleccionables por `sourceType`, completas (sin tope) y de todas las faenas visibles. */
type SourceOptionsByType = Partial<Record<string, Source[]>>

const SOURCE_LABELS: Record<string, string> = {
  risk_control: "Control MIPER", legal_requirement: "Requisito legal", incident_capa: "Incidente/CAPA",
  audit: "Auditoría", contractual_obligation: "Obligación contractual",
  capacitacion: "Capacitación", inspeccion: "Inspección", cphs: "CPHS", epp: "EPP", emergencia: "Emergencia", campana: "Campaña",
  protocolo_minsal: "Protocolo MINSAL",
}

function sourceHref(sourceType: string, sourceId: string) {
  if (sourceType === "risk_control") return `/prevencion/miper/controles/${sourceId}`
  if (sourceType === "legal_requirement") return `/prevencion/requisitos-legales/${sourceId}`
  if (sourceType === "incident_capa") return `/prevencion/capa/${sourceId}`
  // Una auditoría es una corrida del motor de inspecciones; su detalle vive ahí.
  if (sourceType === "audit" || sourceType === "inspeccion") return `/prevencion/inspecciones/${sourceId}`
  if (sourceType === "protocolo_minsal") return "/prevencion/higiene?tab=protocols"
  if (sourceType === "contractual_obligation") return `/prevencion/coordinacion/${sourceId}`
  return null
}

const ACTIVITIES_PER_PAGE = 30

export function PdtpCoverageWorkbench({ coverage, sourceOptions = {}, worksites, canManage }: {
  coverage: Coverage
  sourceOptions?: SourceOptionsByType
  worksites: Array<{ id: string; name: string }>
  canManage: boolean
}) {
  return (
    <div className="space-y-4">
      <CoverageSummary coverage={coverage} />
      {coverage.coverage.unsourcedActivities > 0 && (
        <Callout tone="warning" title="El programa todavía tiene actividades sin fuente demostrable." className="p-4">
          No se vinculan solas a la MIPER ni a un requisito legal: vincula cada una con su fuente.
        </Callout>
      )}
      <section id="relojes" className="space-y-2">
        <h2 className="font-semibold">Plazos de actualización</h2>
        {coverage.obligations.length === 0 ? <p className="text-sm text-[var(--color-text-subtle)]">No hay actualizaciones MIPER/legal pendientes de incorporar.</p> : coverage.obligations.map((item) => {
          const clock = coverage.miperClocks?.find((candidate: PdtpMiperClock) => candidate.obligationId === item.id)
          return (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] p-3">
              <div>
                <div className="flex flex-wrap gap-2">
                  <strong>{clock ? `${clock.worksiteName} · ${clock.matrixLabel}` : item.sourceVersionSnapshot}</strong>
                  <MetaBadge meta={{ label: item.status === "overdue" ? "Vencido" : `Vence ${formatDate(item.dueAt)}`, variant: item.status === "overdue" ? "danger" : "warning" }} />
                </div>
                <p className="text-xs text-[var(--color-text-subtle)]">{item.sourceType === "risk_matrix" ? "Actualización MIPER: plazo reglamentario de 30 días para modificar el programa." : "Requisito aplicable que aún no tiene una actividad vinculada."}</p>
                {clock && <ClockProgress clock={clock} />}
              </div>
              {canManage && <ResolveObligationDialog obligationId={item.id} programId={coverage.program.id} />}
            </div>
          )
        })}
      </section>
      <ActivitySources coverage={coverage} sourceOptions={sourceOptions} worksites={worksites} canManage={canManage} />
    </div>
  )
}

function CoverageSummary({ coverage }: { coverage: Coverage }) {
  const pathname = usePathname()
  const cell = "px-4 py-3 hover:bg-[var(--color-surface-2)]"
  return (
    <div className="grid grid-cols-2 overflow-hidden border-y border-[var(--color-border)] lg:grid-cols-4">
      <a href="#actividades" className={`border-r border-[var(--color-border)] ${cell}`}><span className="text-eyebrow">Actividades con fuente</span><strong className="block text-xl">{coverage.coverage.sourcedActivities}/{coverage.coverage.totalActivities}</strong></a>
      <Link href={`${pathname}?fuente=sin#actividades`} replace className={`border-r border-[var(--color-border)] ${cell}`}><span className="text-eyebrow">Sin origen</span><strong className="block text-xl">{coverage.coverage.unsourcedActivities}</strong></Link>
      <a href="#relojes" className={`border-r border-[var(--color-border)] ${cell}`}><span className="text-eyebrow">Actualizaciones pendientes</span><strong className="block text-xl">{coverage.coverage.pendingUpdates}</strong></a>
      <a href="#actividades" className={cell}><span className="text-eyebrow">Programa</span><strong className="block text-xl">{coverage.program.year}</strong></a>
    </div>
  )
}

function ActivitySources({ coverage, sourceOptions, worksites, canManage }: {
  coverage: Coverage
  sourceOptions: SourceOptionsByType
  worksites: Array<{ id: string; name: string }>
  canManage: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { searchQuery } = useSafeShellHeader()
  const onlyUnsourced = searchParams.get("fuente") === "sin"
  const requestedPage = Number.parseInt(searchParams.get("page") ?? "1", 10)
  const pageFromUrl = Number.isSafeInteger(requestedPage) && requestedPage > 1 ? requestedPage : 1
  const [page, setPage] = useState(pageFromUrl)
  useEffect(() => setPage(pageFromUrl), [pageFromUrl])
  // Una búsqueda nueva parte en la primera página.
  const [previousQuery, setPreviousQuery] = useState(searchQuery)
  if (previousQuery !== searchQuery) {
    setPreviousQuery(searchQuery)
    setPage(1)
  }

  const unsourced = coverage.activities.filter((activity) => activity.sources.length === 0).length
  const matching = coverage.activities.filter((activity) =>
    (!onlyUnsourced || activity.sources.length === 0)
    && matchesQuery(searchQuery, [
      `N°${activity.n} · ${activity.activity}`,
      `N° ${activity.n}`,
      ...activity.sources.map((source) => `${SOURCE_LABELS[source.sourceType] ?? source.sourceType} · ${source.sourceVersionSnapshot}`),
    ]))
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matching.length / ACTIVITIES_PER_PAGE)))
  const visible = matching.slice((currentPage - 1) * ACTIVITIES_PER_PAGE, currentPage * ACTIVITIES_PER_PAGE)

  function goToPage(next: number) {
    setPage(next)
    const params = new URLSearchParams(searchParams.toString())
    if (next > 1) params.set("page", String(next))
    else params.delete("page")
    router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false })
    document.getElementById("actividades")?.scrollIntoView?.()
  }

  return (
    <section id="actividades" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Actividades y fuentes</h2>
        <SegmentedControl
          ariaLabel="Mostrar actividades"
          items={[
            { key: "todas", label: `Todas (${coverage.activities.length})`, href: pathname, active: !onlyUnsourced },
            { key: "sin", label: `Sin fuente (${unsourced})`, href: `${pathname}?fuente=sin`, active: onlyUnsourced },
          ]}
        />
      </div>
      {coverage.activities.length === 0 ? (
        <EmptyState title="Programa sin actividades" description="Agrega actividades antes de evaluar su cobertura." />
      ) : matching.length === 0 ? (
        <EmptyState
          title={searchQuery.trim() ? "Ninguna actividad coincide con la búsqueda" : "Todas las actividades tienen fuente"}
          description={searchQuery.trim() ? `No hay resultados entre ${countOf(coverage.activities.length, "actividad", "actividades")}. Borra o cambia el texto del buscador.` : "No queda ninguna por vincular."}
        />
      ) : visible.map((activity) => (
        <div key={activity.id} className="flex flex-col items-start justify-between gap-3 rounded-lg border border-[var(--color-border)] p-4 sm:flex-row">
          <div className="min-w-0">
          <strong className="break-words">N°{activity.n} · {activity.activity}</strong>
          <div className="mt-2 flex flex-wrap gap-2">
            {activity.sources.length === 0 ? <MetaBadge meta={{ label: "Sin fuente", variant: "warning" }} /> : activity.sources.map((source) => {
              const href = sourceHref(source.sourceType, source.sourceId)
              const label = `${SOURCE_LABELS[source.sourceType] ?? source.sourceType} · ${source.sourceVersionSnapshot}`
              return href
                ? <Button key={source.id} asChild size="sm" variant="secondary"><Link href={href}>{label}</Link></Button>
                : <MetaBadge key={source.id} className="whitespace-normal" meta={{ label, variant: "default" }} />
            })}
          </div>
          </div>
          {canManage && (
            <div className="shrink-0">
              <LinkSourceDialog activityId={activity.id} activityNumber={activity.n} worksites={worksites} sourceOptions={sourceOptions} />
            </div>
          )}
        </div>
      ))}
      <Pagination page={currentPage} total={matching.length} perPage={ACTIVITIES_PER_PAGE} onPage={goToPage} />
    </section>
  )
}

function LinkSourceDialog({ activityId, activityNumber, worksites, sourceOptions }: { activityId: string; activityNumber: number | string; worksites: Array<{ id: string; name: string }>; sourceOptions: SourceOptionsByType }) {
  const [open, setOpen] = useState(false); const [worksiteId, setWorksiteId] = useState(worksites[0]?.id ?? ""); const [sourceType, setSourceType] = useState("risk_control"); const [sourceId, setSourceId] = useState(""); const operation = useOperation()
  const options = (sourceOptions[sourceType] ?? []).filter((item) => item.worksiteId === worksiteId)
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const v = new FormData(event.currentTarget); operation.run(() => linkPdtpActivitySourceAction({ activityId, worksiteId, sourceType, sourceId, justification: v.get("justification") }), () => setOpen(false)) }
  // El diálogo sigue montado tras vincular: sin partir de cero, volvía a
  // ofrecer preseleccionada la fuente recién vinculada.
  return <Dialog open={open} onOpenChange={(value) => { if (value) { setWorksiteId(worksites[0]?.id ?? ""); setSourceType("risk_control"); setSourceId("") } setOpen(value) }}><DialogTrigger asChild><Button size="sm" variant="secondary" aria-label={`Vincular fuente a la actividad N° ${activityNumber}`}>Vincular fuente</Button></DialogTrigger><DialogContent><form onSubmit={submit} className="space-y-4"><DialogHeader><DialogTitle>Vincular origen de la medida</DialogTitle><DialogDescription>El vínculo no cierra el requisito ni baja el riesgo. Sólo muestra de dónde nace la actividad.</DialogDescription></DialogHeader>{/* Cambiar faena o tipo invalida la fuente elegida: sin el reset, el hidden
    input enviaba un sourceId de otra faena y el servidor lo rechazaba con un
    "fuera de alcance" difícil de interpretar. */}
<Field label="Faena" htmlFor="pdtp-link-worksite"><Select value={worksiteId} onValueChange={(value) => { setWorksiteId(value); setSourceId("") }}><SelectTrigger id="pdtp-link-worksite"><SelectValue placeholder="Selecciona faena" /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="worksiteId" value={worksiteId} /></Field><Field label="Tipo" htmlFor="pdtp-link-source-type"><Select value={sourceType} onValueChange={(value) => { setSourceType(value); setSourceId("") }}><SelectTrigger id="pdtp-link-source-type"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="risk_control">Control MIPER</SelectItem><SelectItem value="legal_requirement">Requisito legal</SelectItem><SelectItem value="incident_capa">Incidente / CAPA</SelectItem><SelectItem value="capacitacion">Capacitación</SelectItem><SelectItem value="inspeccion">Inspección</SelectItem><SelectItem value="cphs">CPHS</SelectItem><SelectItem value="epp">EPP</SelectItem><SelectItem value="emergencia">Emergencia</SelectItem><SelectItem value="campana">Campaña</SelectItem><SelectItem value="protocolo_minsal">Protocolo MINSAL</SelectItem><SelectItem value="audit">Auditoría</SelectItem><SelectItem value="contractual_obligation">Obligación contractual (coordinación)</SelectItem></SelectContent></Select><input type="hidden" name="sourceType" value={sourceType} /></Field>{options.length > 0 ? <Field label="Fuente" htmlFor="pdtp-link-source"><Select value={sourceId} onValueChange={setSourceId}><SelectTrigger id="pdtp-link-source"><SelectValue placeholder="Selecciona fuente" /></SelectTrigger><SelectContent>{options.map((item) => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent></Select></Field> : <p className="text-sm text-[var(--color-text-muted)]">No hay registros de este tipo en esta faena.</p>}<Field label="Justificación" htmlFor="pdtp-link-justification" required helper="Mínimo 10 caracteres."><Textarea id="pdtp-link-justification" name="justification" required minLength={10} /></Field>{operation.message && <p role="status" className="text-sm">{operation.message}</p>}<DialogFooter><Button type="submit" disabled={operation.pending || !sourceId}>Crear vínculo</Button></DialogFooter></form></DialogContent></Dialog>
}

function ResolveObligationDialog({ obligationId, programId }: { obligationId: string; programId: string }) {
  const [open, setOpen] = useState(false); const operation = useOperation()
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const v = new FormData(event.currentTarget); operation.run(() => resolvePdtpUpdateObligationAction({ obligationId, programId, resolution: v.get("resolution") }), () => setOpen(false)) }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="sm" variant="secondary">Declarar incorporada</Button></DialogTrigger><DialogContent><form onSubmit={submit} className="space-y-4"><DialogHeader><DialogTitle>Marcar la actualización como incorporada</DialogTitle><DialogDescription>Si es una actualización de la MIPER, se comprobará que cada riesgo Importante e Intolerable tenga una medida vinculada a una actividad del programa. Si es un requisito legal, que alguna actividad esté vinculada a él.</DialogDescription></DialogHeader><Field label="Resultado" htmlFor="pdtp-resolve-resolution" required helper="Qué se agregó o cambió en el programa. Mínimo 10 caracteres."><Textarea id="pdtp-resolve-resolution" name="resolution" required minLength={10} /></Field>{operation.message && <p role="status" className="text-sm">{operation.message}</p>}<DialogFooter><Button type="submit" disabled={operation.pending}>Confirmar incorporación</Button></DialogFooter></form></DialogContent></Dialog>
}

/** Plazo de 30 días de la MIPER sellada y cuántos de sus riesgos exigidos ya están en el programa. */
function ClockProgress({ clock }: { clock: PdtpMiperClock }) {
  const left = plainDaysUntil(todayInChile(), clock.dueAt)
  const when = left < 0 ? `vencido hace ${-left} ${-left === 1 ? "día" : "días"}` : left === 0 ? "vence hoy" : `faltan ${left} ${left === 1 ? "día" : "días"}`
  return <p className="mt-1 text-xs text-[var(--color-text-muted)]">Plazo para actualizar el programa: {formatDate(clock.dueAt)} ({when}) · <span className="tabular-nums">{clock.covered} de {clock.required}</span> riesgos Importantes e Intolerables con medida vinculada.</p>
}
