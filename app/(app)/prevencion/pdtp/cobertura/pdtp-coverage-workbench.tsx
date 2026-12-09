"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmptyState } from "@/components/ui/empty-state"
import { Callout } from "@/components/ui/callout"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { formatDate, todayInChile } from "@/lib/utils"
import { plainDaysUntil, type PdtpMiperClock } from "@/lib/prevention/pdtp/miper-coverage-shared"
import { useOperation } from "@/lib/hooks/use-operation"
import { Field } from "@/components/ui/field"
import type { getPdtpCoverage } from "@/lib/services/prevention-risk-legal"
import { linkPdtpActivitySourceAction, resolvePdtpUpdateObligationAction } from "./actions"

type Coverage = Awaited<ReturnType<typeof getPdtpCoverage>>
type Source = { id: string; worksiteId: string; label: string }
/** Opciones seleccionables por `sourceType`. Los tipos sin catálogo cargado caen a un identificador de texto libre. */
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

export function PdtpCoverageWorkbench({ coverage, sourceOptions = {}, worksites, canManage }: {
  coverage: Coverage
  sourceOptions?: SourceOptionsByType
  worksites: Array<{ id: string; name: string }>
  canManage: boolean
}) {
  return <div className="space-y-4"><div className="grid grid-cols-2 overflow-hidden border-y lg:grid-cols-4"><a href="#actividades" className="border-r px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Actividades con fuente</span><strong className="block text-xl">{coverage.coverage.sourcedActivities}/{coverage.coverage.totalActivities}</strong></a><a href="#brechas" className="border-r px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Sin origen</span><strong className="block text-xl">{coverage.coverage.unsourcedActivities}</strong></a><a href="#relojes" className="border-r px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Actualizaciones pendientes</span><strong className="block text-xl">{coverage.coverage.pendingUpdates}</strong></a><a href="#actividades" className="px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Programa</span><strong className="block text-xl">{coverage.program.year}</strong></a></div>
    {coverage.coverage.unsourcedActivities > 0 && <Callout id="brechas" tone="warning" title="El PDTP todavía contiene actividades sin fuente demostrable." className="p-4">No se imputan automáticamente a MIPER ni al registro legal; deben conciliarse una a una con una fuente verificable.</Callout>}
    <section id="relojes" className="space-y-2"><h2 className="font-semibold">Relojes de actualización</h2>{coverage.obligations.length === 0 ? <p className="text-sm text-[var(--color-text-subtle)]">No hay actualizaciones MIPER/legal pendientes de incorporar.</p> : coverage.obligations.map((item) => { const clock = coverage.miperClocks?.find((candidate: PdtpMiperClock) => candidate.obligationId === item.id); return <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div><div className="flex gap-2"><strong>{clock ? `${clock.worksiteName} · ${clock.matrixLabel}` : item.sourceVersionSnapshot}</strong><MetaBadge meta={{ label: item.status === "overdue" ? "Vencido" : `Vence ${formatDate(item.dueAt)}`, variant: item.status === "overdue" ? "danger" : "warning" }} /></div><p className="text-xs text-[var(--color-text-subtle)]">{item.sourceType === "risk_matrix" ? "Actualización MIPER: plazo reglamentario de 30 días para modificar el programa." : "Requisito aplicable pendiente de cobertura programática."}</p>{clock && <ClockProgress clock={clock} />}</div>{canManage && <ResolveObligationDialog obligationId={item.id} programId={coverage.program.id} />}</div> })}</section>
    <section id="actividades" className="space-y-2"><h2 className="font-semibold">Actividades y fuentes</h2>{coverage.activities.length === 0 ? <EmptyState title="Programa sin actividades" description="Agrega actividades antes de evaluar su cobertura." /> : coverage.activities.map((activity) => <div key={activity.id} className="rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-3"><strong>N°{activity.n} · {activity.activity}</strong>{canManage && <LinkSourceDialog activityId={activity.id} worksites={worksites} sourceOptions={sourceOptions} />}</div><div className="mt-3 flex flex-wrap gap-2">{activity.sources.length === 0 ? <MetaBadge meta={{ label: "Sin fuente", variant: "warning" }} /> : activity.sources.map((source) => { const href = sourceHref(source.sourceType, source.sourceId); const label = `${SOURCE_LABELS[source.sourceType] ?? source.sourceType} · ${source.sourceVersionSnapshot}`; return href ? <Button key={source.id} asChild size="sm" variant="secondary"><Link href={href}>{label}</Link></Button> : <MetaBadge key={source.id} meta={{ label, variant: "default" }} /> })}</div></div>)}</section>
  </div>
}

function LinkSourceDialog({ activityId, worksites, sourceOptions }: { activityId: string; worksites: Array<{ id: string; name: string }>; sourceOptions: SourceOptionsByType }) {
  const [open, setOpen] = useState(false); const [worksiteId, setWorksiteId] = useState(worksites[0]?.id ?? ""); const [sourceType, setSourceType] = useState("risk_control"); const [sourceId, setSourceId] = useState(""); const operation = useOperation()
  const options = (sourceOptions[sourceType] ?? []).filter((item) => item.worksiteId === worksiteId)
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const v = new FormData(event.currentTarget); operation.run(() => linkPdtpActivitySourceAction({ activityId, worksiteId, sourceType, sourceId: v.get("sourceId") || `${sourceType}:${activityId}`, justification: v.get("justification") }), () => setOpen(false)) }
  // El diálogo sigue montado tras vincular: sin partir de cero, volvía a
  // ofrecer preseleccionada la fuente recién vinculada.
  return <Dialog open={open} onOpenChange={(value) => { if (value) { setWorksiteId(worksites[0]?.id ?? ""); setSourceType("risk_control"); setSourceId("") } setOpen(value) }}><DialogTrigger asChild><Button size="sm">Vincular fuente</Button></DialogTrigger><DialogContent><form onSubmit={submit} className="space-y-4"><DialogHeader><DialogTitle>Vincular origen de la medida</DialogTitle><DialogDescription>El vínculo no cierra el requisito ni reduce el riesgo; sólo demuestra cobertura programática.</DialogDescription></DialogHeader>{/* Cambiar faena o tipo invalida la fuente elegida: sin el reset, el hidden
    input enviaba un sourceId de otra faena y el servidor lo rechazaba con un
    "fuera de alcance" difícil de interpretar. */}
<Field label="Faena" htmlFor="pdtp-link-worksite"><Select value={worksiteId} onValueChange={(value) => { setWorksiteId(value); setSourceId("") }}><SelectTrigger id="pdtp-link-worksite"><SelectValue placeholder="Selecciona faena" /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="worksiteId" value={worksiteId} /></Field><Field label="Tipo" htmlFor="pdtp-link-source-type"><Select value={sourceType} onValueChange={(value) => { setSourceType(value); setSourceId("") }}><SelectTrigger id="pdtp-link-source-type"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="risk_control">Control MIPER</SelectItem><SelectItem value="legal_requirement">Requisito legal</SelectItem><SelectItem value="incident_capa">Incidente / CAPA</SelectItem><SelectItem value="capacitacion">Capacitación</SelectItem><SelectItem value="inspeccion">Inspección</SelectItem><SelectItem value="cphs">CPHS</SelectItem><SelectItem value="epp">EPP</SelectItem><SelectItem value="emergencia">Emergencia</SelectItem><SelectItem value="campana">Campaña</SelectItem><SelectItem value="protocolo_minsal">Protocolo MINSAL</SelectItem><SelectItem value="audit">Auditoría</SelectItem><SelectItem value="contractual_obligation">Obligación contractual (coordinación)</SelectItem></SelectContent></Select><input type="hidden" name="sourceType" value={sourceType} /></Field>{options.length > 0 ? <Field label="Fuente" htmlFor="pdtp-link-source"><Select value={sourceId} onValueChange={setSourceId}><SelectTrigger id="pdtp-link-source"><SelectValue placeholder="Selecciona fuente" /></SelectTrigger><SelectContent>{options.map((item) => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent></Select><input type="hidden" name="sourceId" value={sourceId} /></Field> : <Field label="Identificador de fuente" htmlFor="pdtp-link-source-id"><Input id="pdtp-link-source-id" name="sourceId" required placeholder="Identificador de la fuente" /></Field>}<Field label="Justificación"><Textarea name="justification" required minLength={10} /></Field>{operation.message && <p role="status" className="text-sm">{operation.message}</p>}<DialogFooter><Button type="submit" disabled={operation.pending}>Crear vínculo</Button></DialogFooter></form></DialogContent></Dialog>
}

function ResolveObligationDialog({ obligationId, programId }: { obligationId: string; programId: string }) {
  const [open, setOpen] = useState(false); const operation = useOperation()
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const v = new FormData(event.currentTarget); operation.run(() => resolvePdtpUpdateObligationAction({ obligationId, programId, resolution: v.get("resolution") }), () => setOpen(false)) }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="sm" variant="secondary">Declarar incorporada</Button></DialogTrigger><DialogContent><form onSubmit={submit} className="space-y-4"><DialogHeader><DialogTitle>Cerrar reloj de actualización</DialogTitle><DialogDescription>Para una actualización de la MIPER, el servidor comprobará que cada riesgo Importante e Intolerable de esa MIPER tenga una medida vinculada a una actividad del programa; para un requisito legal, que alguna actividad esté vinculada a él.</DialogDescription></DialogHeader><Field label="Resultado"><Textarea name="resolution" required minLength={10} /></Field>{operation.message && <p role="status" className="text-sm">{operation.message}</p>}<DialogFooter><Button type="submit" disabled={operation.pending}>Confirmar incorporación</Button></DialogFooter></form></DialogContent></Dialog>
}

/** Plazo de 30 días de la MIPER sellada y cuántos de sus riesgos exigidos ya están en el programa. */
function ClockProgress({ clock }: { clock: PdtpMiperClock }) {
  const left = plainDaysUntil(todayInChile(), clock.dueAt)
  const when = left < 0 ? `vencido hace ${-left} ${-left === 1 ? "día" : "días"}` : left === 0 ? "vence hoy" : `faltan ${left} ${left === 1 ? "día" : "días"}`
  return <p className="mt-1 text-xs text-[var(--color-text-muted)]">Plazo para actualizar el programa: {formatDate(clock.dueAt)} ({when}) · <span className="tabular-nums">{clock.covered} de {clock.required}</span> riesgos Importantes e Intolerables con medida vinculada.</p>
}
