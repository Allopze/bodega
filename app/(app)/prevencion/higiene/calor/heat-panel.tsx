"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { PreventionTerm } from "@/components/prevention/prevention-term"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  HEAT_ALERT_LEVELS_BY_SOURCE,
  HEAT_ALERT_LEVEL_LABELS,
  HEAT_ALERT_SOURCE_LABELS,
  HEAT_LEGAL_BASIS,
  HEAT_OBLIGATION_KEYS,
  HEAT_OBLIGATION_LABELS,
  HEAT_PLAN_STATUS_LABELS,
  HEAT_SEASON_NOTE,
  heatMeasuresRequired,
  heatObligationsDoneCount,
  heatSeasonLabel,
  isHeatSeasonDate,
} from "@/lib/prevention/heat"
import { formatDate } from "@/lib/utils"
import type { HeatObligation, HeatObligationKey } from "@/db/schema"
import { recordHeatAlertAction, saveHeatPlanAction } from "./actions"

interface PlanInfo {
  status: string
  measures: string | null
  approvedAt: string | null
  obligations: Record<HeatObligationKey, HeatObligation>
}

interface WorksiteRow {
  worksiteId: string
  worksiteName: string
  lastAlertDate: string | null
  alertRecordedToday: boolean
  alertMissingToday: boolean
  plan: PlanInfo | null
}

interface AlertRow {
  id: string
  worksiteName: string
  alertDate: string
  source: string
  level: string
  maxTemperatureC: number | null
  measures: string | null
}

function levelVariant(level: string): "success" | "warning" | "danger" | "outline" {
  if (level === "sin_alerta") return "success"
  if (level === "alarma" || level === "roja") return "danger"
  return "warning"
}

export function HeatPanel({ season, today, canManage, rows, alerts }: {
  season: number
  today: string
  canManage: boolean
  rows: WorksiteRow[]
  alerts: AlertRow[]
}) {
  const [planFor, setPlanFor] = React.useState<WorksiteRow | null>(null)
  const [alertFor, setAlertFor] = React.useState<WorksiteRow | null>(null)
  const inSeason = isHeatSeasonDate(today)
  const missing = rows.filter((row) => row.alertMissingToday)

  return (
    <div className="space-y-6">
      <Callout tone="info" title={`Temporada ${heatSeasonLabel(season)}`}>
        <p>
          El art. 98 bis del DS 594 (vigente desde el 16-01-2026) exige a la empresa cuatro cosas: informarse a diario de las alertas de la
          Dirección Meteorológica y de SENAPRED, evaluar la exposición por puesto, tener un plan de gestión, reducción y respuesta frente a
          altas temperaturas, y cumplir la norma técnica del MINSAL. La evaluación por <PreventionTerm term="TGBH" /> se rige por los arts. 96 a 98.
        </p>
        <p className="mt-1 text-xs">{HEAT_SEASON_NOTE}</p>
        <p className="mt-2">
          Para el escenario de calor extremo, revisa el{" "}
          <Link href="/prevencion/emergencias" className="underline">plan de emergencia</Link>.
        </p>
      </Callout>

      {missing.length > 0 && (
        <Callout tone="warning" role="alert" title="Hoy no se registró la alerta">
          <p>Falta el registro de hoy en {missing.map((row) => row.worksiteName).join(", ")}.</p>
        </Callout>
      )}
      {!inSeason && <p className="text-xs text-[var(--color-text-subtle)]">Fuera de temporada no se exige el registro diario, pero puedes anotar una alerta cuando la consultes.</p>}

      <section className="space-y-3" aria-labelledby="heat-plans-heading">
        <h2 id="heat-plans-heading" className="text-sm font-semibold">Plan de calor por faena</h2>
        {rows.length === 0 ? (
          <EmptyState title="Sin faenas visibles" description="No hay faenas en tu alcance para armar el plan de calor." />
        ) : (
          <div className="space-y-3 md:hidden">
            {rows.map((row) => (
              <ResponsiveDataListCard
                key={row.worksiteId}
                title={row.worksiteName}
                status={row.plan ? <MetaBadge meta={{ label: HEAT_PLAN_STATUS_LABELS[row.plan.status] ?? row.plan.status, variant: row.plan.status === "vigente" ? "success" : "outline" }} /> : <MetaBadge meta={{ label: "Sin plan", variant: "warning" }} />}
                actions={canManage ? (
                  <>
                    <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={() => setAlertFor(row)}>Registrar alerta</Button>
                    <Button type="button" size="sm" className="min-h-11" onClick={() => setPlanFor(row)}>{row.plan ? "Editar plan" : "Armar plan"}</Button>
                  </>
                ) : undefined}
              >
                <ResponsiveDataListField label="Obligaciones cumplidas">{row.plan ? `${heatObligationsDoneCount(row.plan.obligations)} de 4` : "—"}</ResponsiveDataListField>
                <ResponsiveDataListField label="Alerta de hoy">{row.alertRecordedToday ? "Registrada" : row.alertMissingToday ? "Falta" : "—"}</ResponsiveDataListField>
              </ResponsiveDataListCard>
            ))}
          </div>
        )}
        {rows.length > 0 && (
          <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Faena</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="text-right">Obligaciones cumplidas</TableHead>
                  <TableHead>Alerta de hoy</TableHead>
                  <TableHead>Última alerta registrada</TableHead>
                  {canManage && <TableHead>Acciones</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.worksiteId}>
                    <TableCell className="text-sm font-medium">{row.worksiteName}</TableCell>
                    <TableCell>
                      {row.plan
                        ? <MetaBadge meta={{ label: HEAT_PLAN_STATUS_LABELS[row.plan.status] ?? row.plan.status, variant: row.plan.status === "vigente" ? "success" : "outline" }} />
                        : <MetaBadge meta={{ label: "Sin plan", variant: "warning" }} />}
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm tabular-nums">{row.plan ? `${heatObligationsDoneCount(row.plan.obligations)} de 4` : "—"}</TableCell>
                    <TableCell className="text-sm">
                      {row.alertRecordedToday
                        ? <MetaBadge meta={{ label: "Registrada", variant: "success" }} />
                        : row.alertMissingToday ? <MetaBadge meta={{ label: "Falta", variant: "danger" }} /> : <span className="text-[var(--color-text-subtle)]">—</span>}
                    </TableCell>
                    <TableCell className="text-sm tabular-nums">{row.lastAlertDate ? formatDate(row.lastAlertDate) : "—"}</TableCell>
                    {canManage && (
                      <TableCell>
                        <div className="flex gap-2">
                          <Button type="button" size="sm" variant="secondary" onClick={() => setAlertFor(row)}>Registrar alerta</Button>
                          <Button type="button" size="sm" onClick={() => setPlanFor(row)}>{row.plan ? "Editar plan" : "Armar plan"}</Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="heat-alerts-heading">
        <h2 id="heat-alerts-heading" className="text-sm font-semibold">Registro diario de alertas</h2>
        {alerts.length === 0 ? (
          <EmptyState title="Sin alertas registradas" description="Cada día de temporada se anota qué informó la Dirección Meteorológica o SENAPRED y qué medidas se tomaron." />
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {alerts.map((item) => (
                <ResponsiveDataListCard
                  key={item.id}
                  title={`${item.worksiteName} · ${formatDate(item.alertDate)}`}
                  status={<MetaBadge meta={{ label: HEAT_ALERT_LEVEL_LABELS[item.level] ?? item.level, variant: levelVariant(item.level) }} />}
                >
                  <ResponsiveDataListField label="Fuente">{HEAT_ALERT_SOURCE_LABELS[item.source] ?? item.source}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Máxima prevista">{item.maxTemperatureC === null ? "—" : `${item.maxTemperatureC} °C`}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Medidas" className="col-span-2">{item.measures ?? "—"}</ResponsiveDataListField>
                </ResponsiveDataListCard>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Faena</TableHead>
                    <TableHead>Fuente</TableHead>
                    <TableHead>Nivel</TableHead>
                    <TableHead className="text-right">Máxima prevista</TableHead>
                    <TableHead>Medidas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {alerts.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-sm tabular-nums">{formatDate(item.alertDate)}</TableCell>
                      <TableCell className="text-sm">{item.worksiteName}</TableCell>
                      <TableCell className="text-sm">{HEAT_ALERT_SOURCE_LABELS[item.source] ?? item.source}</TableCell>
                      <TableCell><MetaBadge meta={{ label: HEAT_ALERT_LEVEL_LABELS[item.level] ?? item.level, variant: levelVariant(item.level) }} /></TableCell>
                      <TableCell className="text-right font-mono text-sm tabular-nums">{item.maxTemperatureC === null ? "—" : `${item.maxTemperatureC} °C`}</TableCell>
                      <TableCell className="max-w-sm text-sm">{item.measures ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </section>

      <PlanDialog target={planFor} season={season} onClose={() => setPlanFor(null)} />
      <AlertDialog target={alertFor} today={today} onClose={() => setAlertFor(null)} />
    </div>
  )
}

/* ── Plan ─────────────────────────────────────────────────────────────────── */

function PlanDialog({ target, season, onClose }: { target: WorksiteRow | null; season: number; onClose: () => void }) {
  const router = useRouter()
  const operation = useOperation()
  const [obligations, setObligations] = React.useState<Record<HeatObligationKey, HeatObligation> | null>(null)
  const [status, setStatus] = React.useState("borrador")
  React.useEffect(() => {
    if (!target) return
    setObligations(target.plan?.obligations ?? {
      a: { done: false, evidencePath: null, note: null },
      b: { done: false, evidencePath: null, note: null },
      c: { done: false, evidencePath: null, note: null },
      d: { done: false, evidencePath: null, note: null },
    })
    setStatus(target.plan?.status ?? "borrador")
  }, [target])

  function patch(key: HeatObligationKey, change: Partial<HeatObligation>) {
    setObligations((current) => current ? { ...current, [key]: { ...current[key], ...change } } : current)
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!target || !obligations) return
    const measures = String(new FormData(event.currentTarget).get("measures") ?? "").trim()
    operation.run(() => saveHeatPlanAction({
      worksiteId: target.worksiteId,
      season,
      obligations,
      measures: measures || null,
      status,
    }), () => { onClose(); router.refresh() })
  }

  return (
    <Dialog open={target !== null} onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Plan de calor · {target?.worksiteName}</DialogTitle>
            <DialogDescription>Temporada {heatSeasonLabel(season)}. {HEAT_LEGAL_BASIS}.</DialogDescription>
          </DialogHeader>
          {obligations && HEAT_OBLIGATION_KEYS.map((key) => (
            <fieldset key={key} className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
              <legend className="px-1 text-sm font-medium">{key}) {HEAT_OBLIGATION_LABELS[key].title}</legend>
              <p className="text-xs text-[var(--color-text-subtle)]">{HEAT_OBLIGATION_LABELS[key].detail}</p>
              <Checkbox
                id={`heat-done-${key}`}
                label="Cumplida"
                checked={obligations[key].done}
                onChange={(event) => patch(key, { done: event.target.checked })}
              />
              <EvidenceField
                label="Evidencia"
                helper="PDF o imagen."
                uploadUrl="/api/prevencion/higiene/calor/evidence"
                value={obligations[key].evidencePath ?? ""}
                onChange={(path) => patch(key, { evidencePath: path })}
              />
              <Field label="Nota">
                <Textarea
                  rows={2}
                  maxLength={2000}
                  value={obligations[key].note ?? ""}
                  onChange={(event) => patch(key, { note: event.target.value || null })}
                />
              </Field>
            </fieldset>
          ))}
          <Field label="Medidas del plan" hint="Hidratación, pausas, sombra, ajuste de horarios y cómo se responde a una alerta.">
            <Textarea name="measures" rows={4} maxLength={4000} defaultValue={target?.plan?.measures ?? ""} />
          </Field>
          <Field label="Estado" hint="«Vigente» deja a quien guarda como aprobador, con la fecha de hoy, y pide respaldo en cada letra cumplida.">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(HEAT_PLAN_STATUS_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending}>Guardar plan</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Registro diario ──────────────────────────────────────────────────────── */

function AlertDialog({ target, today, onClose }: { target: WorksiteRow | null; today: string; onClose: () => void }) {
  const router = useRouter()
  const operation = useOperation()
  const [source, setSource] = React.useState("dmc")
  const [level, setLevel] = React.useState("sin_alerta")
  React.useEffect(() => {
    if (target) { setSource("dmc"); setLevel("sin_alerta") }
  }, [target])
  const levels = HEAT_ALERT_LEVELS_BY_SOURCE[source] ?? []
  const measuresRequired = heatMeasuresRequired(level)

  function changeSource(value: string) {
    setSource(value)
    if (!(HEAT_ALERT_LEVELS_BY_SOURCE[value] ?? []).includes(level)) setLevel("sin_alerta")
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!target) return
    const form = new FormData(event.currentTarget)
    const temperature = String(form.get("maxTemperatureC") ?? "").trim()
    const measures = String(form.get("measures") ?? "").trim()
    operation.run(() => recordHeatAlertAction({
      worksiteId: target.worksiteId,
      alertDate: form.get("alertDate"),
      source,
      level,
      maxTemperatureC: temperature ? Number(temperature) : null,
      measures: measures || null,
    }), () => { onClose(); router.refresh() })
  }

  return (
    <Dialog open={target !== null} onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Alerta de calor · {target?.worksiteName}</DialogTitle>
            <DialogDescription>Un registro por faena y día: lo que informó la fuente que consultaste y qué medidas se tomaron.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Fecha" required error={operation.fieldError("alertDate")}><DatePicker name="alertDate" defaultValue={today} max={today} /></Field>
            <Field label="Fuente">
              <Select value={source} onValueChange={changeSource}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(HEAT_ALERT_SOURCE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Nivel">
              <Select value={level} onValueChange={setLevel}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{levels.map((value) => <SelectItem key={value} value={value}>{HEAT_ALERT_LEVEL_LABELS[value] ?? value}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Temperatura máxima prevista (°C)" hint="Opcional." error={operation.fieldError("maxTemperatureC")}>
              <Input name="maxTemperatureC" type="number" step={1} min={-20} max={60} />
            </Field>
          </div>
          <Field label="Medidas tomadas" hint={measuresRequired ? "Obligatorias cuando hay alerta." : "Opcional si no hubo alerta."} error={operation.fieldError("measures")}>
            <Textarea name="measures" rows={3} maxLength={2000} required={measuresRequired} minLength={measuresRequired ? 5 : undefined} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending}>Registrar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
