"use client"

import { useEffect, useState, useTransition, type FormEvent } from "react"
import Link from "next/link"
import { toast } from "@/lib/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { ClearableDatePicker } from "@/components/ui/clearable-date-picker"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, Label } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  INCIDENT_STATUS_LABELS,
  NOTICE_CLOCK_DRIFT_MS,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_CHANNEL_LABELS,
  isNoticeDone,
  isDeclaredPendingNotice,
  noticeTimingLabel,
  notificationLaneLabel,
  notificationStatusLabel,
  type NotificationChannel,
} from "@/lib/prevention/incidents"
import { capaAssigneeLabel, type CapaAssignee } from "@/lib/prevention/capa"
import { Re20DateTime } from "./re20/fields"
import { requestRe20Stage } from "./re20/open-stage"
import { useRe20UnrecordedStages, type Re20UnrecordedStage } from "./re20/unrecorded-stages"
import { Callout } from "@/components/ui/callout"
import type { IncidentStatus, IncidentTransitionIssue } from "@/lib/services/prevention-incidents"
import { cn, formatDateTime } from "@/lib/utils"
import { DIAT_NOBODY_CAN_COMPLETE, DIAT_RESPONSIBLE_CANNOT_OPEN_REASON, INCIDENT_ACTUAL_SEVERITY_HELP, INCIDENT_POTENTIAL_HELP } from "@/lib/prevention/incidents"
import {
  addPreventionIncidentEvidenceAction,
  addPreventionIncidentMandanteLaneAction,
  authorizePreventionIncidentRestartAction,
  classifyIncidentPersonForIndicatorsAction,
  createPreventionIncidentCapaAction,
  recordPreventionIncidentNotificationAction,
  transitionPreventionIncidentAction,
  triagePreventionIncidentAction,
} from "../actions"
import { cardSurface } from "@/components/ui/card"

/**
 * Fecha opcional de un formulario que envía por `name`. El `DatePicker` solo no
 * se puede vaciar una vez elegida la fecha, y aquí vaciar significa algo
 * («Reintegro» vacío = reposo vigente): por eso va con «Quitar fecha».
 */
function OptionalDateField({ id, name, defaultValue, ariaLabel }: { id: string; name: string; defaultValue: string; ariaLabel: string }) {
  const [value, setValue] = useState(defaultValue)
  return (
    <ClearableDatePicker
      id={id}
      name={name}
      value={value}
      onChange={setValue}
      placeholder="Sin fecha"
      ariaLabel={ariaLabel}
      clearAriaLabel={`Quitar fecha de ${ariaLabel.toLowerCase()}`}
    />
  )
}

interface IncidentSnapshot {
  id: string
  status: string
  version: number
  actualSeverity: string
  potentialSeverity: string
  /** Quien reportó contestó «No lo sé» en el potencial: el valor guardado (Baja) no es una evaluación. */
  potentialUnsure?: boolean
  isFatalOrSerious: boolean
  operationsSuspended: boolean
  evacuated: boolean
  immediateMeasures: string | null
  /** Para acotar las horas que se declaran (≥ ocurrencia / conocimiento). Opcionales: la ficha las pasa; un test mínimo puede omitirlas. */
  occurredAt?: string
  knownAt?: string
  suspendedAt?: string | null
  suspendedByName?: string | null
}

interface Lane {
  id: string
  notificationType: string
  deadlineAt: string | null
  status: string
  evidenceReference: string | null
  sentAt: string | null
  escalatedAt: string | null
  restartAuthorizedAt: string | null
  channel?: string | null
  notifiedByName?: string | null
  receivedByName?: string | null
}

interface CapaItem {
  id: string
  code: string
  status: string
}

interface IncidentPersonForIndicators {
  id: string
  displayLabel: string
  absenceAtLeastNormalShift: boolean
  absenceDays: number
  absenceStartDate?: string | null
  returnToWorkDate?: string | null
  chargeDays: number
  administratorQualification: string | null
  indicatorInclusionStatus: string
  version: number
}

/** AR-4: la medida de la investigación que aún no tiene CAPA; `measureId` deja el origen en la CAPA y evita proponerla dos veces. */
interface CapaPrefill { measureId: string; finding: string; actionDescription: string; responsibleUserId: string | null }

/** IR-5: lo que falta para el paso siguiente del caso (a `toStatus`), con la misma regla que valida el servidor. */
interface TransitionView { toStatus: IncidentStatus; issues: IncidentTransitionIssue[] }

interface Props {
  incident: IncidentSnapshot
  notifications: Lane[]
  capa: CapaItem[]
  transition?: TransitionView | null
  capaAssignees?: CapaAssignee[]
  /** Medida de la investigación sin CAPA: precarga el formulario para no volver a escribirla. */
  capaPrefill?: CapaPrefill | null
  people: IncidentPersonForIndicators[]
  responsibles: Array<{ id: string; name: string; email: string; canSensitive?: boolean }>
  permissions: string[]
  defaultTargetDate: string
  /** Hora del servidor al renderizar: base de los «han pasado N min», igual en servidor y cliente. */
  renderedAt?: string
  /** Quién avisó por defecto (la persona que registra) y quién ordenó la suspensión por defecto. */
  currentUserName?: string
}

const NEXT_STATUS: Partial<Record<IncidentStatus, IncidentStatus>> = {
  triage: "immediate_measures",
  under_investigation: "pending_capa",
  pending_capa: "pending_verification",
  pending_verification: "closed",
}

/*
 * Los formularios envían con `onSubmit` y no con `action={fn}`: React reinicia
 * un formulario con `action` al terminar, también cuando el servidor lo rechaza,
 * y se perdía lo tecleado; las `Select` no controladas, además, quedaban
 * mostrando una opción y enviando la del montaje. Tras un guardado exitoso, la
 * clave por versión vuelve a montar el formulario con lo que quedó guardado.
 */
function onSubmitWith(handler: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    handler(new FormData(event.currentTarget))
  }
}


/** Lo que el servicio exige del triage (`triageSchema`), dicho junto al campo y no como un globo del navegador. */
function triageFieldErrors(formData: FormData): { immediateMeasures?: string; reason?: string } {
  const measures = String(formData.get("immediateMeasures") ?? "").trim()
  const reason = String(formData.get("reason") ?? "").trim()
  return {
    ...(measures.length < 3 ? { immediateMeasures: "Describe las medidas inmediatas que se tomaron." } : {}),
    ...(reason.length < 5 ? { reason: "Escribe el fundamento de la clasificación (al menos 5 caracteres)." } : {}),
  }
}

/** Reloj de pantalla: parte de la hora del servidor (sin desajuste de hidratación) y avanza cada minuto. */
function useClock(renderedAt: string | undefined) {
  const [now, setNow] = useState(() => (renderedAt ? Date.parse(renderedAt) : 0))
  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

interface NoticeLaneCardProps {
  lane: Lane
  incidentId: string
  version: number
  knownAt: string | undefined
  nowMs: number
  renderedAt: string | undefined
  currentUserName: string
  pending: boolean
  run: (operation: () => Promise<{ ok: boolean; message?: string }>, onSuccess?: () => void) => void
}

/**
 * Una fila por aviso: el estado a la vista y, si falta, «Registré el aviso» con
 * la hora REAL en que se hizo (INC-04), el medio, quién avisó, quién recibió y el
 * folio. La hora no puede ser futura ni anterior a que se conoció el evento.
 */
function NoticeLaneCard({ lane, incidentId, version, knownAt, nowMs, renderedAt, currentUserName, pending, run }: NoticeLaneCardProps) {
  // Aviso declarado al reportar: se precarga la hora y el medio que dijo la persona;
  // falta lo que lo vuelve evidencia (quién lo recibió y el folio).
  const declared = isDeclaredPendingNotice(lane)
  const [sentAt, setSentAt] = useState<string | null>(() => (declared ? lane.sentAt : null) ?? renderedAt ?? null)
  const [channel, setChannel] = useState<NotificationChannel>(() => (declared && lane.channel ? lane.channel as NotificationChannel : "telefono"))
  const [notifiedBy, setNotifiedBy] = useState(currentUserName)
  const [receivedBy, setReceivedBy] = useState("")
  const [reference, setReference] = useState("")
  const done = isNoticeDone(lane)
  const timing = knownAt ? noticeTimingLabel(lane, knownAt, nowMs) : null
  const maxIso = new Date(nowMs + NOTICE_CLOCK_DRIFT_MS).toISOString()
  let timeError: string | undefined
  if (sentAt) {
    if (knownAt && Date.parse(sentAt) < Date.parse(knownAt)) timeError = "No puede ser anterior a la hora en que se conoció el evento."
    else if (nowMs > 0 && Date.parse(sentAt) > Date.parse(maxIso)) timeError = "No puede ser una hora futura."
  }
  const valid = sentAt !== null && !timeError && reference.trim().length >= 3
  const isMandante = lane.notificationType === "mandante"
  const idBase = `notice-${lane.id}`

  return (
    <form
      className="space-y-3 rounded-lg border border-[var(--color-border)] p-3"
      onSubmit={onSubmitWith(() => {
        if (!valid || sentAt === null) return
        run(() => recordPreventionIncidentNotificationAction({
          incidentId,
          expectedVersion: version,
          notificationType: lane.notificationType,
          sentAt,
          channel,
          notifiedByName: notifiedBy.trim() || null,
          receivedByName: receivedBy.trim() || null,
          evidenceReference: reference.trim(),
        }))
      })}
    >
      <div className="flex justify-between gap-2">
        <strong>{notificationLaneLabel(lane.notificationType)}</strong>
        <span className={lane.status === "overdue" ? "font-medium text-[var(--color-danger-ink)]" : "text-[var(--color-text-subtle)]"}>{notificationStatusLabel(lane.status)}</span>
      </div>
      {timing && <p className={cn("text-xs", timing.tone === "late" ? "font-medium text-[var(--color-danger-ink)]" : "text-[var(--color-text-subtle)]")}>{timing.text}</p>}
      {declared && <p className="text-xs text-[var(--color-warning-ink)]">Declarado al reportar el evento, sin respaldo todavía. Completa quién lo recibió y el folio para que cuente como aviso hecho.</p>}
      {isMandante && !done && <p className="text-xs text-[var(--color-text-subtle)]">Opcional. No tiene plazo legal: sirve si el contrato con la empresa mandante exige avisar.</p>}
      {!done && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Re20DateTime
            id={`${idBase}-sentAt`}
            label="Fecha y hora en que se avisó"
            required
            value={sentAt}
            onChange={setSentAt}
            min={knownAt}
            max={maxIso}
            error={timeError}
            helper="Si ya avisaste hace un rato, pon la hora real: no la de ahora."
            className="sm:col-span-2"
          />
          <Field label="Medio" htmlFor={`${idBase}-channel`}>
            <Select value={channel} onValueChange={(value) => setChannel(value as NotificationChannel)}>
              <SelectTrigger id={`${idBase}-channel`}><SelectValue /></SelectTrigger>
              <SelectContent>{NOTIFICATION_CHANNELS.map((value) => <SelectItem key={value} value={value}>{NOTIFICATION_CHANNEL_LABELS[value]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Quién avisó" htmlFor={`${idBase}-by`}><Input id={`${idBase}-by`} value={notifiedBy} onChange={(event) => setNotifiedBy(event.target.value)} maxLength={300} /></Field>
          <Field label="Quién lo recibió" htmlFor={`${idBase}-to`} helper="Nombre o cargo de quien atendió el aviso."><Input id={`${idBase}-to`} value={receivedBy} onChange={(event) => setReceivedBy(event.target.value)} maxLength={300} /></Field>
          <Field label="Folio o referencia" htmlFor={`${idBase}-ref`} required helper="Si no te dieron folio, escribe «Sin folio» y la hora."><Input id={`${idBase}-ref`} value={reference} onChange={(event) => setReference(event.target.value)} maxLength={4000} /></Field>
          <div className="sm:col-span-2"><Button type="submit" size="sm" className="min-h-11 sm:min-h-0" disabled={pending || !valid}>Registré el aviso</Button></div>
        </div>
      )}
      {done && lane.sentAt && (
        <p className="text-xs">
          Hora del aviso: {formatDateTime(lane.sentAt)}
          {lane.channel ? ` · ${NOTIFICATION_CHANNEL_LABELS[lane.channel as NotificationChannel] ?? lane.channel}` : ""}
          {lane.notifiedByName ? ` · avisó ${lane.notifiedByName}` : ""}
          {lane.receivedByName ? ` · recibió ${lane.receivedByName}` : ""}
        </p>
      )}
      {done && lane.evidenceReference && <p className="break-all text-xs">Folio o referencia: {lane.evidenceReference}</p>}
    </form>
  )
}

/**
 * AR-4: la CAPA del incidente nace con responsable, y solo se ofrece a quien puede cumplirla (`capa:complete`):
 * sin responsable, o con uno que no la abre, nadie la mueve. La medida de la investigación sin CAPA la precarga.
 * La clave por versión (en el llamador) lo vuelve a montar tras guardar, con la siguiente medida pendiente.
 */
function IncidentCapaForm({ incident, assignees, prefill, defaultTargetDate, pending, run }: {
  incident: IncidentSnapshot
  assignees: CapaAssignee[]
  prefill: CapaPrefill | null
  defaultTargetDate: string
  pending: boolean
  run: (operation: () => Promise<{ ok: boolean; message?: string }>, onSuccess?: () => void) => void
}) {
  const [responsibleId, setResponsibleId] = useState(() => assignees.find((user) => user.id === prefill?.responsibleUserId && user.canAct !== false)?.id ?? "")
  const [targetDate, setTargetDate] = useState(defaultTargetDate)
  return (
    <form className="space-y-3" onSubmit={onSubmitWith((formData) => run(() => createPreventionIncidentCapaAction({
      incidentId: incident.id,
      expectedVersion: incident.version,
      finding: formData.get("finding"),
      actionDescription: formData.get("actionDescription"),
      responsibleUserId: responsibleId || null,
      priority: formData.get("priority"),
      targetDate,
      evidenceRequired: true,
      ...(prefill ? { sourceItemId: `re20-measure:${prefill.measureId}` } : {}),
    })))}>
      <p className="font-medium">Acción correctiva y preventiva (CAPA)</p>
      <Input name="finding" required minLength={3} defaultValue={prefill?.finding ?? ""} placeholder="Hallazgo / causa a controlar" />
      <Textarea name="actionDescription" required minLength={3} rows={2} defaultValue={prefill?.actionDescription ?? ""} placeholder="Acción correctiva o preventiva" />
      <Field label="Responsable" htmlFor="capa-responsible" required helper="Quien la cumple: solo puede elegirse a quien puede completar acciones CAPA en esta faena.">
        <Select value={responsibleId} onValueChange={setResponsibleId}>
          <SelectTrigger id="capa-responsible"><SelectValue placeholder="Elige quién la cumple" /></SelectTrigger>
          <SelectContent>{assignees.map((user) => <SelectItem key={user.id} value={user.id} disabled={user.canAct === false}>{capaAssigneeLabel(user)}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Select name="priority" defaultValue="high"><SelectTrigger aria-label="Prioridad de la acción CAPA"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="low">Baja</SelectItem><SelectItem value="medium">Media</SelectItem><SelectItem value="high">Alta</SelectItem><SelectItem value="critical">Crítica</SelectItem></SelectContent></Select>
      <DatePicker value={targetDate} onChange={setTargetDate} min={defaultTargetDate} />
      <Button type="submit" variant="secondary" disabled={pending || !responsibleId}>Crear CAPA</Button>
    </form>
  )
}

const STAGE_TITLES: Record<string, string> = {
  preliminar: "Aviso y preliminar",
  declaraciones: "Declaraciones",
  diat: "DIAT",
  investigacion: "Investigación",
  calidad: "Revisión de calidad",
  difusion: "Difusión",
  seguimiento: "Seguimiento y eficacia",
}

/** Abre la sección plegable (la de la CAPA) y la lleva a la vista. */
function openSection(id: string) {
  const section = document.getElementById(id)
  if (section instanceof HTMLDetailsElement) section.open = true
  section?.scrollIntoView({ block: "start", behavior: "smooth" })
}

/**
 * IR-5: un solo panel de «qué falta» para avanzar y para cerrar. Lo que lista es lo que el servidor va a rechazar
 * (`incidentTransitionIssues`), y cada faltante lleva a donde se resuelve: la etapa del expediente (`?etapa=`),
 * la CAPA, los avisos o las personas. Si falta la CAPA se lista aunque quien mira no pueda crearla.
 */
function TransitionIssues({ incidentId, issues, capa, canManageCapa, heading }: {
  incidentId: string
  issues: IncidentTransitionIssue[]
  capa: CapaItem[]
  canManageCapa: boolean
  heading: string
}) {
  if (issues.length === 0) return null
  return (
    <section aria-label={heading} className="mt-2 space-y-1 text-sm">
      <p className="font-medium text-[var(--color-warning-ink)]">{heading}</p>
      <ul className="list-inside list-disc space-y-1 text-[var(--color-text)]">
        {issues.map((issue) => {
          const pendingCapa = capa.find((action) => issue.code === "capa_open" ? action.status !== "closed" : !["verified", "closed"].includes(action.status))
          return (
            <li key={issue.code}>
              {issue.label}
              {issue.target && issue.target in STAGE_TITLES && (
                <Link
                  href={`/prevencion/incidentes/${incidentId}?etapa=${issue.target}`}
                  className="ml-2 text-[var(--color-primary-ink)] hover:underline"
                  onClick={(event) => { if (requestRe20Stage(issue.target as string)) event.preventDefault() }}
                >
                  Abrir «{STAGE_TITLES[issue.target]}»
                </Link>
              )}
              {issue.target === "capa" && issue.code === "capa_missing" && canManageCapa && (
                <button type="button" className="ml-2 text-[var(--color-primary-ink)] hover:underline" onClick={() => openSection("incident-capa")}>Crear la CAPA</button>
              )}
              {issue.target === "capa" && issue.code !== "capa_missing" && pendingCapa && (
                <Link href={`/prevencion/capa/${pendingCapa.id}`} className="ml-2 text-[var(--color-primary-ink)] hover:underline">Abrir {pendingCapa.code}</Link>
              )}
              {issue.target === "notices" && <a href="#incident-notices" className="ml-2 text-[var(--color-primary-ink)] hover:underline">Ir a los avisos</a>}
              {issue.target === "people" && <a href="#incident-people" className="ml-2 text-[var(--color-primary-ink)] hover:underline">Ir a las personas</a>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * M15: el estado del caso y las siete etapas avanzan por separado, y el cierre no exige las etapas 1 a 5 del RE-20 (solo
 * lo que lista `TransitionIssues`). Antes de cerrar se dice cuáles quedarán sin registrar, porque después el expediente es
 * de solo lectura y ya no se completan. Es una advertencia, no un bloqueo: las reglas de cierre son las del servidor.
 */
function UnrecordedStagesNotice({ incidentId, stages }: { incidentId: string; stages: readonly Re20UnrecordedStage[] }) {
  if (stages.length === 0) return null
  return (
    <Callout tone="warning" title="Si cierras ahora, quedarán sin registrar:" className="mt-3">
      <ul className="list-inside list-disc space-y-1">
        {stages.map((stage) => (
          <li key={stage.id}>
            {stage.number}. {stage.title}
            <Link
              href={`/prevencion/incidentes/${incidentId}?etapa=${stage.id}`}
              className="ml-2 text-[var(--color-primary-ink)] hover:underline"
              onClick={(event) => { if (requestRe20Stage(stage.id)) event.preventDefault() }}
            >
              Abrir «{stage.title}»
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-2">El cierre no las exige, pero una vez cerrado el caso esas etapas ya no se completan en el expediente.</p>
    </Callout>
  )
}

export function IncidentWorkflowPanel({ incident, notifications, capa, transition = null, capaAssignees = [], capaPrefill = null, people, responsibles, permissions, defaultTargetDate, renderedAt, currentUserName = "" }: Props) {
  const [pending, startTransition] = useTransition()
  const [actualSeverity, setActualSeverity] = useState(incident.actualSeverity)
  const [potentialSeverity, setPotentialSeverity] = useState(incident.potentialSeverity)
  const [fatalOrSerious, setFatalOrSerious] = useState(incident.isFatalOrSerious)
  const [operationsSuspended, setOperationsSuspended] = useState(incident.operationsSuspended)
  const [evacuated, setEvacuated] = useState(incident.evacuated)
  const [responsibleId, setResponsibleId] = useState(responsibles.find((user) => user.canSensitive !== false)?.id ?? "unassigned")
  const [restartDate, setRestartDate] = useState("")
  // IR-14 (F77): sin «Medidas inmediatas» o sin «Fundamento» el guardado del triage no hacía nada visible; ahora lo dice junto al campo.
  const [triageErrors, setTriageErrors] = useState<{ immediateMeasures?: string; reason?: string }>({})
  const nowMs = useClock(renderedAt)
  const unrecordedStages = useRe20UnrecordedStages()
  // INC-23: desde cuándo está suspendida la operación y quién lo ordenó.
  const [suspendedAt, setSuspendedAt] = useState<string | null>(() => incident.suspendedAt ?? renderedAt ?? null)
  const [suspendedBy, setSuspendedBy] = useState(incident.suspendedByName ?? currentUserName)

  const can = (permission: string) => permissions.includes(permission)
  function run(operation: () => Promise<{ ok: boolean; message?: string }>, onSuccess?: () => void) {
    startTransition(async () => {
      const result = await operation()
      if (result.ok) {
        toast.success(result.message)
        onSuccess?.()
      } else toast.error(result.message)
    })
  }

  const next = NEXT_STATUS[incident.status as IncidentStatus]
  // Los faltantes solo valen para el paso al que apuntan: si la ficha quedó desfasada del estado, no se muestran.
  const nextIssues = next && transition?.toStatus === next ? transition.issues : []
  const closeIssues = transition?.toStatus === "closed" ? transition.issues : []
  return (
    <div className="space-y-4">
      {incident.status === "reported" && can("prevention:incidents:triage") && (
        <details open className={cn(cardSurface(), "p-4")}>
          <summary className="cursor-pointer font-semibold">Realizar triage (clasificación inicial)</summary>
          <form noValidate className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={onSubmitWith((formData) => {
            const errors = triageFieldErrors(formData)
            setTriageErrors(errors)
            if (Object.keys(errors).length > 0) return
            run(() => triagePreventionIncidentAction({
              incidentId: incident.id,
              expectedVersion: incident.version,
              actualSeverity,
              potentialSeverity,
              isFatalOrSerious: fatalOrSerious || ["serious", "fatal"].includes(actualSeverity),
              operationsSuspended,
              suspendedAt: operationsSuspended ? suspendedAt : null,
              suspendedByName: operationsSuspended ? suspendedBy.trim() || null : null,
              evacuated,
              immediateMeasures: String(formData.get("immediateMeasures") ?? ""),
              notificationResponsibleUserId: responsibleId === "unassigned" ? null : responsibleId,
              administratorName: String(formData.get("administratorName") ?? "") || null,
              reason: String(formData.get("reason") ?? ""),
            }))
          })}>
            <div className="space-y-2"><Label htmlFor="triage-actual-severity">Gravedad real</Label><Select value={actualSeverity} onValueChange={setActualSeverity}><SelectTrigger id="triage-actual-severity"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sin lesión</SelectItem><SelectItem value="minor">Menor</SelectItem><SelectItem value="medical_treatment">Tratamiento médico</SelectItem><SelectItem value="lost_time">Tiempo perdido</SelectItem><SelectItem value="serious">Grave</SelectItem><SelectItem value="fatal">Fatal</SelectItem></SelectContent></Select><p className="text-xs text-[var(--color-text-subtle)]">{INCIDENT_ACTUAL_SEVERITY_HELP[actualSeverity]}</p></div>
            <div className="space-y-2"><Label htmlFor="triage-potential-severity">Gravedad potencial{incident.potentialUnsure && <Badge variant="warning" size="sm" className="ml-2">Potencial sin evaluar</Badge>}</Label><Select value={potentialSeverity} onValueChange={setPotentialSeverity}><SelectTrigger id="triage-potential-severity"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="low">Baja</SelectItem><SelectItem value="medium">Media</SelectItem><SelectItem value="high">Alta</SelectItem><SelectItem value="critical">Crítica</SelectItem><SelectItem value="fatal">Fatal</SelectItem></SelectContent></Select><p className="text-xs text-[var(--color-text-subtle)]">{incident.potentialUnsure ? "Quien reportó no supo clasificarlo; quedó en Baja. Evalúalo tú." : INCIDENT_POTENTIAL_HELP[potentialSeverity]}</p></div>
            <Field label="Responsable DIAT/DIEP" htmlFor="triage-diat-responsible" helper={responsibles.some((user) => user.canSensitive !== false) ? "Quien la completa debe poder abrir datos reservados: a las demás personas no se las puede elegir." : DIAT_NOBODY_CAN_COMPLETE}>
              <Select value={responsibleId} onValueChange={setResponsibleId}>
                <SelectTrigger id="triage-diat-responsible"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="unassigned">Sin asignar (requiere regularización)</SelectItem>
                  {responsibles.map((user) => <SelectItem key={user.id} value={user.id} disabled={user.canSensitive === false}>{user.canSensitive === false ? `${user.name} · ${DIAT_RESPONSIBLE_CANNOT_OPEN_REASON}` : user.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <div className="space-y-2"><Label htmlFor="administrator">Organismo administrador</Label><Input id="administrator" name="administratorName" placeholder="Mutualidad / ISL" /></div>
            <Field label="Medidas inmediatas" htmlFor="triage-measures" required error={triageErrors.immediateMeasures} className="md:col-span-2">
              <Textarea id="triage-measures" name="immediateMeasures" required defaultValue={incident.immediateMeasures ?? ""} rows={3} />
            </Field>
            <Checkbox label="Clasificación fatal/grave" checked={fatalOrSerious} onChange={(event) => setFatalOrSerious(event.target.checked)} />
            <Checkbox label="Operación suspendida" checked={operationsSuspended} onChange={(event) => setOperationsSuspended(event.target.checked)} />
            <Checkbox label="Evacuación" checked={evacuated} onChange={(event) => setEvacuated(event.target.checked)} />
            {operationsSuspended && (
              <div className="grid gap-4 md:col-span-2 md:grid-cols-2">
                <Re20DateTime
                  id="triage-suspended-at"
                  label="Suspendida desde"
                  required
                  value={suspendedAt}
                  onChange={setSuspendedAt}
                  min={incident.occurredAt}
                  max={nowMs > 0 ? new Date(nowMs + NOTICE_CLOCK_DRIFT_MS).toISOString() : undefined}
                  helper="La hora real en que se detuvo el trabajo."
                />
                <Field label="Quién ordenó la suspensión" htmlFor="triage-suspended-by"><Input id="triage-suspended-by" value={suspendedBy} onChange={(event) => setSuspendedBy(event.target.value)} maxLength={300} /></Field>
              </div>
            )}
            <Field label="Fundamento de clasificación" htmlFor="triage-reason" required error={triageErrors.reason} className="md:col-span-2">
              <Input id="triage-reason" name="reason" required />
            </Field>
            <div className="md:col-span-2"><Button type="submit" disabled={pending}>Guardar triage</Button></div>
          </form>
        </details>
      )}

      {next && incident.status !== "pending_verification" && can(next === "immediate_measures" ? "prevention:incidents:triage" : "prevention:incidents:investigate") && (
        <div className={cn(cardSurface(), "p-4")}>
          <div className="flex items-center justify-between gap-4">
            <div><p className="font-medium">Siguiente etapa: {INCIDENT_STATUS_LABELS[next]}</p>{nextIssues.length === 0 && <p className="text-sm text-[var(--color-text-subtle)]">El servidor volverá a validar investigación, CAPA y evidencia.</p>}</div>
            <Button type="button" variant="secondary" disabled={pending || nextIssues.length > 0} onClick={() => run(() => transitionPreventionIncidentAction({ incidentId: incident.id, expectedVersion: incident.version, toStatus: next, reason: `Avance controlado a ${INCIDENT_STATUS_LABELS[next]}` }))}>Avanzar</Button>
          </div>
          <TransitionIssues incidentId={incident.id} issues={nextIssues} capa={capa} canManageCapa={can("prevention:capa:manage")} heading={`Antes de avanzar a «${INCIDENT_STATUS_LABELS[next]}» falta:`} />
        </div>
      )}

      {incident.status === "immediate_measures" && can("prevention:incidents:investigate") && (
        <div className={cn(cardSurface(), "p-4")}>
          <p className="font-medium">Siguiente etapa: {INCIDENT_STATUS_LABELS.under_investigation}</p>
          <p className="text-sm text-[var(--color-text-subtle)]">La investigación empieza al guardar el expediente RE-20 de este caso, o al avanzar aquí si ya lo trabajaste.</p>
          <Button type="button" variant="secondary" className="mt-3" disabled={pending} onClick={() => run(() => transitionPreventionIncidentAction({ incidentId: incident.id, expectedVersion: incident.version, toStatus: "under_investigation", reason: "Avance a investigación" }))}>Avanzar a investigación</Button>
        </div>
      )}

      {can("prevention:incidents:investigate") && (
        <details id="incident-capa" className={cn(cardSurface(), "p-4")}>
          <summary className="cursor-pointer font-semibold">Agregar evidencia o acción correctiva (CAPA)</summary>
          {/* La clave por versión vuelve a montar cada formulario después de
              un guardado exitoso, con sus valores por defecto (ver
              `onSubmitWith`). */}
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <form key={`evidence-${incident.version}`} className="space-y-3" onSubmit={onSubmitWith((formData) => run(() => addPreventionIncidentEvidenceAction({ incidentId: incident.id, expectedVersion: incident.version, kind: formData.get("kind"), reference: formData.get("reference"), description: formData.get("description") || null, isSensitive: formData.get("isSensitive") === "on" })))}>
              <p className="font-medium" id="evidence-kind-label">Evidencia</p><Select name="kind" defaultValue="document"><SelectTrigger aria-labelledby="evidence-kind-label"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="document">Documento</SelectItem><SelectItem value="photo">Fotografía</SelectItem><SelectItem value="video">Video</SelectItem><SelectItem value="diagram">Diagrama</SelectItem><SelectItem value="external_reference">Referencia externa</SelectItem><SelectItem value="note">Nota</SelectItem></SelectContent></Select><Input name="reference" required placeholder="ID documental, URL o referencia controlada" /><Input name="description" placeholder="Descripción" /><Checkbox name="isSensitive" label="Evidencia sensible" /><Button type="submit" variant="secondary" disabled={pending}>Agregar evidencia</Button>
            </form>
            {can("prevention:capa:manage") && <IncidentCapaForm key={`capa-${incident.version}`} incident={incident} assignees={capaAssignees} prefill={capaPrefill} defaultTargetDate={defaultTargetDate} pending={pending} run={run} />}
          </div>
          {capa.length > 0 && <div className="mt-4 text-sm">{capa.map((action) => <Link key={action.id} href={`/prevencion/capa/${action.id}`} className="mr-3 text-[var(--color-primary-ink)] hover:underline">{action.code} · {action.status}</Link>)}</div>}
        </details>
      )}

      {people.length > 0 && can("prevention:incidents:investigate") && (
        <details className={cn(cardSurface(), "p-4")}>
          <summary className="cursor-pointer font-semibold">Clasificación para indicadores DS 44</summary>
          <p className="mt-2 text-xs text-[var(--color-text-subtle)]">La inclusión es una decisión explícita y trazable. Se incluye por ausencia con tiempo perdido o por días de cargo (una fatalidad tiene 6.000 días de cargo y cero de ausencia). Registrar las fechas de reposo permite atribuir los días al período en que realmente hubo incapacidad, que es lo que exige el DS 44 para la gravedad semestral. Un período cerrado exige permiso de Jefatura y se reabre con historial.</p>
          {/* Misma clave por versión que evidencia y CAPA: tras guardar, la
              fila vuelve a montar con la decisión que quedó guardada. */}
          <div className="mt-4 space-y-4">{people.map((person) => (
            <form key={`${person.id}:${person.version}`} className="grid gap-3 rounded-lg border border-[var(--color-border)] p-3 md:grid-cols-2 lg:grid-cols-4" onSubmit={onSubmitWith((formData) => run(() => classifyIncidentPersonForIndicatorsAction({
              incidentId: incident.id,
              personId: person.id,
              expectedIncidentVersion: incident.version,
              expectedPersonVersion: person.version,
              absenceAtLeastNormalShift: formData.get("absenceAtLeastNormalShift") === "on",
              absenceDays: Number(formData.get("absenceDays") ?? 0),
              chargeDays: Number(formData.get("chargeDays") ?? 0),
              administratorQualification: formData.get("administratorQualification") || null,
              inclusionStatus: formData.get("inclusionStatus"),
              reason: formData.get("reason"),
              // NORM-07: con fechas reales los días se reparten por el mes en
              // que hubo reposo (la gravedad es semestral). Sin ellas, el
              // registro conserva la imputación al mes del accidente.
              absencePeriods: formData.get("absenceStartDate")
                ? [{
                    startDate: formData.get("absenceStartDate"),
                    endDate: formData.get("returnToWorkDate") || null,
                  }]
                : undefined,
            })))}>
              <div className="md:col-span-2 lg:col-span-4"><p className="font-medium">{person.displayLabel}</p><p className="text-xs text-[var(--color-text-subtle)]">Estado actual: {person.indicatorInclusionStatus === "included" ? "Incluida" : person.indicatorInclusionStatus === "excluded" ? "Excluida" : "Pendiente"}</p></div>
              <div className="space-y-2"><Label htmlFor={`inclusion-${person.id}`}>Decisión</Label><Select name="inclusionStatus" defaultValue={person.indicatorInclusionStatus}><SelectTrigger id={`inclusion-${person.id}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">Pendiente / provisional</SelectItem><SelectItem value="included">Incluida</SelectItem><SelectItem value="excluded">Excluida</SelectItem></SelectContent></Select></div>
              <div className="space-y-2"><Label>Calificación administrador</Label><Input name="administratorQualification" defaultValue={person.administratorQualification ?? ""} placeholder="Resolución o calificación" /></div>
              <div className="space-y-2"><Label htmlFor={`absence-start-${person.id}`}>Inicio del reposo</Label><OptionalDateField id={`absence-start-${person.id}`} name="absenceStartDate" defaultValue={person.absenceStartDate ?? ""} ariaLabel="Inicio del reposo" /></div>
              <div className="space-y-2"><Label htmlFor={`return-to-work-${person.id}`}>Reintegro (vacío = reposo vigente)</Label><OptionalDateField id={`return-to-work-${person.id}`} name="returnToWorkDate" defaultValue={person.returnToWorkDate ?? ""} ariaLabel="Reintegro" /></div>
              <div className="space-y-2"><Label>Días de ausencia</Label><Input name="absenceDays" type="number" min={0} defaultValue={person.absenceDays} disabled={Boolean(person.absenceStartDate)} /><p className="text-xs text-[var(--color-text-subtle)]">{person.absenceStartDate ? "Se calcula desde las fechas de reposo." : "Sin fechas de reposo: se imputa al mes del accidente."}</p></div>
              <div className="space-y-2"><Label>Días de cargo</Label><Input name="chargeDays" type="number" min={0} defaultValue={person.chargeDays} /></div>
              <div className="md:col-span-2"><Checkbox name="absenceAtLeastNormalShift" defaultChecked={person.absenceAtLeastNormalShift} label="Ausencia igual o superior a una jornada normal" /></div>
              <div className="space-y-2 md:col-span-2"><Label>Fundamento de inclusión/exclusión</Label><Input name="reason" required minLength={10} placeholder="Resolución revisada y criterio aplicado" /></div>
              <div className="lg:col-span-4"><Button type="submit" variant="secondary" disabled={pending}>Guardar clasificación</Button></div>
            </form>
          ))}</div>
        </details>
      )}

      {can("prevention:incidents:notify") && (notifications.length > 0 || incident.isFatalOrSerious) && (
        <section id="incident-notices" className={cn(cardSurface(), "p-4")}>
          <h2 className="font-semibold">Avisos y denuncias</h2>
          <p className="mt-1 text-xs text-[var(--color-text-subtle)]">La plataforma no avisa a la autoridad por ti: avisa y deja aquí la hora real, el medio y el folio.</p>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">{notifications.filter((lane) => lane.notificationType !== "restart_authorization").map((lane) => (
            <NoticeLaneCard key={`${lane.id}:${incident.version}`} lane={lane} incidentId={incident.id} version={incident.version} knownAt={incident.knownAt} nowMs={nowMs} renderedAt={renderedAt} currentUserName={currentUserName} pending={pending} run={run} />
          ))}</div>
          {incident.status !== "closed" && !notifications.some((lane) => lane.notificationType === "mandante") && (
            <div className="mt-3">
              <Button type="button" variant="secondary" size="sm" className="min-h-11 sm:min-h-0" disabled={pending} onClick={() => run(() => addPreventionIncidentMandanteLaneAction({ incidentId: incident.id, expectedVersion: incident.version }))}>Agregar aviso al mandante</Button>
              <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Opcional: sin plazo legal, para dejar registrado el aviso a la empresa mandante.</p>
            </div>
          )}
        </section>
      )}

      {incident.isFatalOrSerious && incident.operationsSuspended && can("prevention:incidents:authorize_restart") && (
        <form
          className="space-y-3 rounded-xl border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-4"
          onSubmit={onSubmitWith((formData) => run(() => authorizePreventionIncidentRestartAction({
            incidentId: incident.id,
            expectedVersion: incident.version,
            reason: formData.get("reason"),
            authorityName: formData.get("authorityName"),
            authorizationReference: formData.get("authorizationReference"),
            authorizationDate: formData.get("authorizationDate"),
            evidenceReference: formData.get("evidenceReference"),
            segregationExceptionReason: formData.get("segregationExceptionReason") || undefined,
          })))}
        >
          <div>
            <p className="text-sm font-medium">Levantamiento de la suspensión</p>
            {/* Ley 16.744 art. 76: la faena reanuda cuando lo autoriza el
                organismo fiscalizador. La autorización interna no lo reemplaza,
                por eso estos datos son obligatorios para reanudar. */}
            <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
              La faena sólo puede reanudar operaciones con la autorización del organismo fiscalizador.
              Registra la resolución que levanta la suspensión.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-2"><Label htmlFor="restart-authority">Organismo que autoriza</Label><Input id="restart-authority" name="authorityName" required minLength={3} placeholder="DT, SEREMI de Salud, SERNAGEOMIN…" /></div>
            <div className="space-y-2"><Label htmlFor="restart-reference">Folio o resolución</Label><Input id="restart-reference" name="authorizationReference" required minLength={3} /></div>
            <div className="space-y-2"><Label htmlFor="restart-date">Fecha de la autorización</Label><DatePicker id="restart-date" name="authorizationDate" value={restartDate} onChange={setRestartDate} ariaLabel="Fecha de la autorización" /></div>
          </div>
          {/* Sin "Checksum SHA-256 (opcional)": le pedía a quien registra la
              resolución del fiscalizador que corriera `sha256sum` sobre un PDF
              que la plataforma no almacena y transcribiera 64 caracteres. La
              huella la calcula el sistema sobre un archivo propio —como en TAE
              e inspecciones—, no la tipea una persona. */}
          <div className="space-y-2"><Label htmlFor="restart-evidence">Documento de respaldo</Label><Input id="restart-evidence" name="evidenceReference" required minLength={3} placeholder="Referencia verificable del documento" /></div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="restart-reason">Fundamento de autorización de reinicio</Label><Input id="restart-reason" name="reason" required minLength={10} /></div>
            <div className="space-y-2"><Label htmlFor="restart-segregation-reason">Excepción de segregación (si participaste en la investigación o las medidas)</Label><Input id="restart-segregation-reason" name="segregationExceptionReason" minLength={10} placeholder="Sólo si tienes autorización de excepción" /></div>
          </div>
          {/* El campo de fecha ya no es un `<input required>` nativo: sin fecha no se envía. */}
          <Button type="submit" variant="destructive" disabled={pending || !restartDate}>Autorizar reinicio</Button>
        </form>
      )}

      {incident.status === "pending_verification" && can("prevention:incidents:close") && (
        <div className={cn(cardSurface(), "p-4")}>
          <TransitionIssues incidentId={incident.id} issues={closeIssues} capa={capa} canManageCapa={can("prevention:capa:manage")} heading="Antes de cerrar el incidente falta:" />
          {unrecordedStages && <UnrecordedStagesNotice incidentId={incident.id} stages={unrecordedStages} />}
          <form className={cn("flex flex-col gap-3 md:flex-row md:items-end", (closeIssues.length > 0 || (unrecordedStages?.length ?? 0) > 0) && "mt-3")} onSubmit={onSubmitWith((formData) => run(() => transitionPreventionIncidentAction({ incidentId: incident.id, expectedVersion: incident.version, toStatus: "closed", reason: String(formData.get("reason") ?? "") })))}>
            <div className="flex-1 space-y-2"><Label htmlFor="closure-reason">Conclusión de cierre</Label><Input id="closure-reason" name="reason" required minLength={5} /></div><Button type="submit" disabled={pending || closeIssues.length > 0}>Cerrar incidente</Button>
          </form>
        </div>
      )}
    </div>
  )
}
