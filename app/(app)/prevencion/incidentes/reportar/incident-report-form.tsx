"use client"

import { useCallback, useEffect, useState, useSyncExternalStore, useTransition, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { CloudArrowUp, CloudSlash, Siren } from "@phosphor-icons/react"
import { toast } from "@/lib/toast"
import { cn, formatDateTime, todayInChile } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { reportPreventionIncidentAction } from "../actions"
import {
  createIncidentSubmissionId,
  flushIncidentReportQueue,
  listQueuedIncidentReports,
  queueIncidentReport,
  migrateLegacyIncidentReportQueue,
  discardQueuedIncidentReport,
  type QueueEntry,
  type OfflineIncidentReport,
} from "./offline-incident-queue"
import { putRe20OfflineDraft } from "@/lib/prevention/re20-offline-drafts"
import { cardSurface } from "@/components/ui/card"
import { EmergencyCallCard } from "@/components/prevention/emergency-call-card"
import { INCIDENT_ACTUAL_SEVERITY_HELP, INCIDENT_POTENTIAL_HELP, SERIOUS_CRITERIA, meetsSeriousCriteria, type SeriousCriteria } from "@/lib/prevention/incidents"
import { IMMEDIATE_MEASURE_OPTIONS, isImmediateMeasureChecked, toggleImmediateMeasure } from "./immediate-measures"
import { IncidentPeopleFields, newPersonDraft, personDraftsToPayload, validatePersonDrafts, type PersonDraft, type RosterWorker } from "./incident-people-fields"

interface WorksiteOption {
  id: string
  name: string
  code: string
}

const EVENT_TYPES = [
  ["dangerous_incident", "Incidente o suceso peligroso"],
  ["work_accident", "Accidente del trabajo"],
  ["commute_accident", "Accidente de trayecto"],
  ["suspected_occupational_disease", "Presunta enfermedad profesional"],
  ["material_damage", "Daño material"],
  ["environmental_spill", "Daño ambiental o derrame"],
  ["vehicle_event", "Evento vehicular"],
  ["contractor_or_third_party", "Contratista o tercero"],
] as const

const EMPTY_ROSTER: RosterWorker[] = []

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback)
  window.addEventListener("offline", callback)
  return () => {
    window.removeEventListener("online", callback)
    window.removeEventListener("offline", callback)
  }
}

function getOnlineSnapshot() {
  return navigator.onLine
}

function getServerOnlineSnapshot() {
  return true
}

function localDateTimeToIso(date: string, time: string) {
  const value = new Date(`${date}T${time || "00:00"}:00`)
  if (Number.isNaN(value.getTime())) throw new Error("Fecha u hora inválida.")
  return value.toISOString()
}

/**
 * Hora de hoy (HH:MM) al guardar; si queda en el futuro, es de ayer: «llamé a las
 * 23:50» dicho a las 00:10. El día sale de ahora, no de cuando se cargó la página.
 */
function phoneNoticeIso(time: string) {
  const value = new Date(localDateTimeToIso(todayInChile(), time))
  if (value.getTime() > Date.now()) value.setDate(value.getDate() - 1)
  return value.toISOString()
}

export function IncidentReportForm({ worksites, defaultDate, defaultTime, userId, offlineOnly = false, defaultCompanyName = "", roster = EMPTY_ROSTER, preventionPhone = null }: { worksites: WorksiteOption[]; defaultDate: string; defaultTime: string; userId: string; offlineOnly?: boolean; defaultCompanyName?: string; roster?: RosterWorker[]; preventionPhone?: string | null }) {
  const router = useRouter()
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, getServerOnlineSnapshot)
  const [pending, startTransition] = useTransition()
  const [worksiteId, setWorksiteId] = useState(worksites[0]?.id ?? "")
  const [eventType, setEventType] = useState<(typeof EVENT_TYPES)[number][0]>("dangerous_incident")
  const [occurredDate, setOccurredDate] = useState(defaultDate)
  const [occurredTime, setOccurredTime] = useState(defaultTime)
  const [knownDate, setKnownDate] = useState(defaultDate)
  const [knownTime, setKnownTime] = useState(defaultTime)
  const [actualSeverity, setActualSeverity] = useState<OfflineIncidentReport["actualSeverity"]>("none")
  // Sin valor por defecto: un «Baja» ya elegido pasaba por contestado y subestimaba el evento.
  // «unsure» = «No lo sé»: se guarda Baja con la marca `potentialUnsure` para que Prevención lo clasifique.
  const [potentialSeverity, setPotentialSeverity] = useState<string>("")
  const [potentialError, setPotentialError] = useState<string | null>(null)
  const [operationsSuspended, setOperationsSuspended] = useState(false)
  const [immediateMeasures, setImmediateMeasures] = useState("")
  const [evacuated, setEvacuated] = useState(false)
  const [hasPerson, setHasPerson] = useState(false)
  const [people, setPeople] = useState<PersonDraft[]>([])
  const [peopleError, setPeopleError] = useState<string | null>(null)
  const [criteria, setCriteria] = useState<SeriousCriteria>({})
  // Aviso por teléfono que la persona declara antes de guardar sin conexión (INC-03).
  const [phoneCalled, setPhoneCalled] = useState(false)
  const [phoneTime, setPhoneTime] = useState(defaultTime)
  const [queued, setQueued] = useState(0)
  const [rejected, setRejected] = useState(0)
  const [queuedEntries, setQueuedEntries] = useState<QueueEntry[]>([])
  // Descartar borra el único ejemplar del reporte (el servidor nunca lo vio):
  // un toque junto a la lista no basta, tiene que decirse antes qué se pierde.
  const [entryToDiscard, setEntryToDiscard] = useState<QueueEntry | null>(null)
  const [discarding, setDiscarding] = useState(false)
  // Por defecto la empresa conoce el evento en el momento en que ocurre: el
  // formulario pedía la misma fecha y hora dos veces para una captura rápida.
  const [knownLater, setKnownLater] = useState(false)

  /** Lo guardado en este equipo: `queued` son los que esperan señal; los rechazados por el servidor se cuentan aparte. */
  const refreshLocalQueue = useCallback(async () => {
    const entries = await listQueuedIncidentReports(userId)
    setQueuedEntries(entries)
    setQueued(entries.filter((entry) => !entry.rejected).length)
    setRejected(entries.filter((entry) => entry.rejected).length)
  }, [userId])

  const synchronize = useCallback(async () => {
    if (!navigator.onLine || offlineOnly) return
    const result = await flushIncidentReportQueue(userId, async (payload) => {
      // `ok: false` del servidor es un rechazo permanente (validación, alcance,
      // clave ya usada): la cola no debe gastar reintentos ni dejarlo como
      // pendiente eterno. `retriable: false` lo marca para que se muestre.
      const res = await reportPreventionIncidentAction(payload)
      return res.ok ? res : { ...res, retriable: false }
    })
    await refreshLocalQueue()
    if (result.synchronized > 0) toast.success(`${result.synchronized} ${result.synchronized === 1 ? "reporte guardado sin conexión se envió" : "reportes guardados sin conexión se enviaron"}`)
    if (result.rejected > 0) {
      toast.error(`${result.rejected} ${result.rejected === 1 ? "reporte guardado no se pudo enviar y quedó rechazado" : "reportes guardados no se pudieron enviar y quedaron rechazados"}. Revísalos y vuelve a registrarlos.`)
    }
  }, [userId, offlineOnly, refreshLocalQueue])

  // Cuando vuelve la señal, lo guardado en este equipo se envía solo.
  useEffect(() => {
    const onOnline = () => { void synchronize().catch(() => {}) }
    window.addEventListener("online", onOnline)
    return () => window.removeEventListener("online", onOnline)
  }, [synchronize])

  // Mientras el bloque «Lo supiste después» está cerrado, el conocimiento es la
  // ocurrencia: se pide una sola vez y queda coherente con lo que se envía.
  useEffect(() => {
    if (knownLater) return
    setKnownDate(occurredDate)
    setKnownTime(occurredTime)
  }, [knownLater, occurredDate, occurredTime])

  // Las faenas quedan guardadas para poder reportar desde la pantalla sin conexión.
  useEffect(() => {
    if (offlineOnly) return
    void putRe20OfflineDraft(userId, {
      id: "incident-report-config",
      kind: "incident_report_config",
      payload: { worksites, defaultDate, defaultTime, defaultCompanyName, roster },
      attempts: 0,
    }).catch(() => {})
  }, [userId, offlineOnly, worksites, defaultDate, defaultTime, defaultCompanyName, roster])

  // Si la página se abre ya con conexión, el evento "online" nunca dispara: un
  // reporte guardado en una sesión anterior quedaba en IndexedDB sin enviar y
  // sin siquiera mostrarse. Al cargar se pasa la cola antigua al almacén de
  // esta persona, se muestra lo pendiente y, con conexión, se envía.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (!offlineOnly) await migrateLegacyIncidentReportQueue(userId).catch(() => 0)
      if (cancelled) return
      await refreshLocalQueue()
      if (!cancelled && !offlineOnly && navigator.onLine) await synchronize()
    })().catch(() => {})
    return () => { cancelled = true }
  }, [userId, offlineOnly, refreshLocalQueue, synchronize])

  // Trayecto: los criterios de grave no aplican y la tarjeta de emergencia no se muestra.
  const askCriteria = eventType !== "commute_accident"
  const criteriaMet = askCriteria && meetsSeriousCriteria(criteria)
  const gravesOSerio = ["serious", "fatal"].includes(actualSeverity) || criteriaMet
  const showEmergencyCard = askCriteria && (gravesOSerio || criteria.unsure === true)

  // Cada faena tiene su dotación: las personas elegidas del padrón de otra faena se sueltan.
  function changeWorksite(next: string) {
    setWorksiteId(next)
    setPeople((current) => current.map((person) => (
      person.mode === "worker" && person.workerId ? { ...person, workerId: "", name: "", sex: "" } : person
    )))
  }

  const worksiteRoster = roster.filter((worker) => worker.worksiteId === worksiteId)

  function toggleCriterion(key: keyof SeriousCriteria, checked: boolean) {
    setCriteria((current) => ({ ...current, [key]: checked }))
    // Un criterio es un grave: la operación se detiene, igual que al elegir «Grave».
    if (checked && key !== "unsure") setOperationsSuspended(true)
  }

  // `onSubmit` y no `action=`: React 19 pide el reset del formulario ANTES de
  // correr la acción, así que con `action={handleSubmit}` un rechazo del
  // servidor ({ ok: false }: hora de conocimiento anterior a la ocurrencia,
  // grave/fatal sin operación suspendida…) borraba el relato ya escrito. Acá el
  // reset se repone a mano sólo cuando el reporte fue aceptado o encolado.
  // Sin JS este formulario no puede funcionar de todos modos: faena, tipo,
  // fechas, gravedades y los checkboxes son estado de React y nunca entran al
  // FormData.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // `event.currentTarget` se anula al terminar el evento; la referencia local no.
    const form = event.currentTarget
    const formData = new FormData(form)
    startTransition(async () => {
      try {
        const fatalOrSerious = ["serious", "fatal"].includes(actualSeverity) || criteriaMet
        const sendCriteria = askCriteria && (criteriaMet || criteria.unsure === true)
        const declaredPhoneNotice = (offlineOnly || !navigator.onLine) && showEmergencyCard && phoneCalled && phoneTime
        const activePeople = hasPerson ? people : []
        const peopleIssue = validatePersonDrafts(activePeople)
        setPeopleError(peopleIssue)
        if (peopleIssue) {
          toast.error(peopleIssue)
          return
        }
        if (!potentialSeverity) {
          setPotentialError("Elige la gravedad potencial, o «No lo sé».")
          toast.error("Elige la gravedad potencial, o «No lo sé».")
          return
        }
        const potentialUnsure = potentialSeverity === "unsure"
        const payload: OfflineIncidentReport = {
          clientSubmissionId: createIncidentSubmissionId(),
          worksiteId,
          companyName: String(formData.get("companyName") ?? ""),
          eventType,
          occurredAt: localDateTimeToIso(occurredDate, occurredTime),
          knownAt: localDateTimeToIso(knownDate, knownTime),
          location: String(formData.get("location") ?? ""),
          initialNarrative: String(formData.get("initialNarrative") ?? ""),
          actualSeverity,
          potentialSeverity: potentialUnsure ? "low" : potentialSeverity,
          ...(potentialUnsure ? { potentialUnsure: true } : {}),
          immediateMeasures: String(formData.get("immediateMeasures") ?? "").trim() || null,
          operationsSuspended,
          evacuated,
          isFatalOrSerious: fatalOrSerious,
          seriousCriteria: sendCriteria ? criteria : null,
          suspendedAt: operationsSuspended ? new Date().toISOString() : null,
          phoneNoticeAt: declaredPhoneNotice ? phoneNoticeIso(phoneTime) : null,
          phoneNoticeChannel: declaredPhoneNotice ? "telefono" : null,
          offlineSync: offlineOnly || !navigator.onLine,
          people: personDraftsToPayload(activePeople, { lostTime: actualSeverity === "lost_time" }),
        }

        if (offlineOnly || !navigator.onLine) {
          await queueIncidentReport(userId, payload)
          await refreshLocalQueue().catch(() => {})
          // Sin limpiar, el formulario lleno invita a reenviar y el
          // `clientSubmissionId` se regenera en cada envío: entraría duplicado.
          form.reset()
          setImmediateMeasures("")
          setPotentialSeverity("")
          setPeople([])
          setHasPerson(false)
          toast.success(offlineOnly
            ? "Reporte guardado en este equipo; se enviará cuando abras la aplicación con conexión."
            : "Reporte guardado en este equipo; se enviará solo al volver la conexión.")
          return
        }
        try {
          const result = await reportPreventionIncidentAction(payload)
          if (!result.ok) {
            toast.error(result.message)
            return
          }
          form.reset()
          setImmediateMeasures("")
          setPeople([])
          setHasPerson(false)
          toast.success(result.message)
          if (result.incidentId) router.push(`/prevencion/incidentes/${result.incidentId}`)
        } catch (error) {
          // Sólo se encola ante un fallo de RED. El `catch` era ciego, así que
          // una excepción del servidor dejaba encolado un reporte que iba a ser
          // rechazado en cada reintento. Mismo predicado que el camino PPA.
          const message = error instanceof Error ? error.message : typeof error === "string" ? error : ""
          const isNetworkError = !navigator.onLine
            || /failed to fetch|networkerror|network request failed|load failed/i.test(message)
          if (!isNetworkError) {
            toast.error(message || "No se pudo enviar el reporte")
            return
          }
          await queueIncidentReport(userId, { ...payload, offlineSync: true })
          await refreshLocalQueue().catch(() => {})
          form.reset()
          setImmediateMeasures("")
          setPeople([])
          setHasPerson(false)
          toast.warning("La red falló: el reporte quedó guardado en este equipo y se enviará solo al volver la conexión.")
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "No se pudo preparar el reporte")
      }
    })
  }

  const offlineMode = offlineOnly || !isOnline
  const pendingLabel = `${queued} ${queued === 1 ? "reporte guardado" : "reportes guardados"} en este equipo`
  const gravesSinSuspender = gravesOSerio && !operationsSuspended

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Avisos sólo cuando corresponden: sin conexión o con reportes guardados esperando. */}
      {(offlineMode || queued > 0) && (
        <Callout tone="info" role="status" icon={offlineMode ? <CloudSlash className="size-5" /> : <CloudArrowUp className="size-5" />}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              {offlineMode && (
                <p>
                  {offlineOnly
                    ? "Lo que escribas se guarda en este equipo y se envía cuando abras la aplicación con conexión."
                    : "Sin conexión: lo que escribas se guarda en este equipo y se envía al volver la señal. No cierres sesión hasta entonces."}
                </p>
              )}
              {queued > 0 && <p>{offlineMode ? `${pendingLabel}, se enviarán al volver la conexión.` : `${pendingLabel}, sin enviar.`}</p>}
            </div>
            {queued > 0 && !offlineMode && (
              <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => void synchronize().catch(() => {})}>
                Enviar ahora
              </Button>
            )}
          </div>
        </Callout>
      )}
      {rejected > 0 && (
        <Callout tone="danger" role="alert">
          {rejected} {rejected === 1 ? "reporte fue rechazado" : "reportes fueron rechazados"} por el servidor. Siguen guardados en este equipo hasta que los descartes expresamente.
        </Callout>
      )}
      {queuedEntries.length > 0 && (
        <ul className="space-y-2">
          {queuedEntries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--color-surface-2)] p-3 text-sm">
              <div>
                <p className="font-medium">Reporte en {entry.payload.location || "lugar sin indicar"}</p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Guardado {formatDateTime(entry.createdAt)}{entry.rejected ? " · rechazado por el servidor" : entry.attempts > 0 ? ` · ${entry.attempts} ${entry.attempts === 1 ? "intento" : "intentos"}` : ""}{entry.lastError ? ` · ${entry.lastError}` : ""}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost-danger"
                size="sm"
                disabled={pending}
                onClick={() => setEntryToDiscard(entry)}
              >
                Descartar
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={entryToDiscard !== null}
        onOpenChange={(next) => { if (!next) setEntryToDiscard(null) }}
        title="Descartar el reporte guardado"
        description="Se perderá el reporte guardado en este teléfono. No se puede deshacer."
        confirmLabel="Descartar el reporte"
        variant="destructive"
        loading={discarding}
        onConfirm={() => {
          const entry = entryToDiscard
          if (!entry) return
          setDiscarding(true)
          void (async () => {
            try {
              await discardQueuedIncidentReport(userId, entry.id)
              await refreshLocalQueue()
              toast.success("Reporte guardado descartado")
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "No se pudo descartar el reporte guardado")
            } finally {
              setDiscarding(false)
              setEntryToDiscard(null)
            }
          })()
        }}
      />

      {/* Lo urgente va arriba (INC-15): faena, tipo, gravedad, medidas y suspensión antes de los campos descriptivos largos. */}
      <section className={cn(cardSurface(), "grid gap-4 p-4 md:grid-cols-2")}>
        <Field label="Faena" htmlFor="incident-worksite" required className="md:col-span-2">
          <Select value={worksiteId} onValueChange={changeWorksite} required>
            <SelectTrigger id="incident-worksite" aria-label="Faena"><SelectValue placeholder="Seleccionar faena" /></SelectTrigger>
            <SelectContent>{worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name} · {worksite.code}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field label="Tipo de evento" htmlFor="incident-type" required className="md:col-span-2">
          <Select value={eventType} onValueChange={(value) => setEventType(value as typeof eventType)} required>
            <SelectTrigger id="incident-type" aria-label="Tipo de evento"><SelectValue /></SelectTrigger>
            <SelectContent>{EVENT_TYPES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        {askCriteria && (
          <fieldset className="space-y-2 md:col-span-2">
            <legend className="text-sm font-medium text-[var(--color-text)]">¿Ocurrió alguna de estas situaciones?</legend>
            <p className="text-xs text-[var(--color-text-subtle)]">Marca las que apliquen, aunque nadie parezca lesionado: el evento se trata como grave.</p>
            {SERIOUS_CRITERIA.map((criterion) => (
              <Checkbox
                key={criterion.key}
                label={criterion.label}
                checked={criteria[criterion.key] === true}
                onChange={(event) => toggleCriterion(criterion.key, event.target.checked)}
              />
            ))}
            <Checkbox
              label="No lo sé: avisar a Prevención ahora"
              checked={criteria.unsure === true}
              onChange={(event) => toggleCriterion("unsure", event.target.checked)}
            />
          </fieldset>
        )}
        {showEmergencyCard ? (
          <div className="space-y-3 md:col-span-2">
            <EmergencyCallCard variant={offlineMode ? "offline" : "report"} preventionPhone={preventionPhone} />
            {offlineMode && (
              <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
                <Checkbox label="Ya llamé por teléfono" checked={phoneCalled} onChange={(event) => setPhoneCalled(event.target.checked)} />
                {phoneCalled && (
                  <Field label="Hora de la llamada" helper="Se guarda con el reporte para que Prevención registre el aviso.">
                    <Input aria-label="Hora de la llamada" type="time" value={phoneTime} onChange={(event) => setPhoneTime(event.target.value)} required className="w-32" />
                  </Field>
                )}
              </div>
            )}
          </div>
        ) : gravesOSerio ? (
          <Callout tone="warning" role="alert" className="md:col-span-2">
            {askCriteria
              ? <>Gravedad grave o fatal: suspende la operación y documenta las medidas inmediatas.{!gravesSinSuspender && " Dejamos marcada «Operación suspendida»."}</>
              : "Gravedad grave o fatal en un accidente de trayecto: documenta las medidas inmediatas. El accidente de trayecto no suspende la faena."}
          </Callout>
        ) : null}
        <Field label="Gravedad real conocida" helper={INCIDENT_ACTUAL_SEVERITY_HELP[actualSeverity]}>
          <Select value={actualSeverity} onValueChange={(value) => { setActualSeverity(value as OfflineIncidentReport["actualSeverity"]); if (["serious", "fatal"].includes(value) && askCriteria) setOperationsSuspended(true) }}>
            <SelectTrigger aria-label="Gravedad real conocida"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sin lesión conocida</SelectItem>
              <SelectItem value="minor">Menor</SelectItem>
              <SelectItem value="medical_treatment">Tratamiento médico</SelectItem>
              <SelectItem value="lost_time">Con tiempo perdido</SelectItem>
              <SelectItem value="serious">Grave</SelectItem>
              <SelectItem value="fatal">Fatal</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field
          label="Gravedad potencial"
          required
          error={potentialError ?? undefined}
          helper={potentialSeverity === "unsure" ? "Quedará como Baja y Prevención la clasifica." : INCIDENT_POTENTIAL_HELP[potentialSeverity] ?? "Lo peor que podía haber pasado, aunque no haya ocurrido."}
        >
          <Select value={potentialSeverity} onValueChange={(value) => { setPotentialSeverity(value); setPotentialError(null) }}>
            <SelectTrigger aria-label="Gravedad potencial"><SelectValue placeholder="Elige una opción" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="low">Baja</SelectItem>
              <SelectItem value="medium">Media</SelectItem>
              <SelectItem value="high">Alta</SelectItem>
              <SelectItem value="critical">Crítica</SelectItem>
              <SelectItem value="fatal">Fatal</SelectItem>
              <SelectItem value="unsure">No lo sé: que lo clasifique Prevención</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field
          label="Medidas inmediatas"
          htmlFor="incident-measures"
          required={gravesOSerio}
          helper={gravesOSerio ? "Obligatorio para grave o fatal." : undefined}
          className="md:col-span-2"
        >
          <Textarea id="incident-measures" name="immediateMeasures" rows={3} required={gravesOSerio} value={immediateMeasures} onChange={(event) => setImmediateMeasures(event.target.value)} placeholder="Primeros auxilios, aislamiento, contención, detención u otras medidas" />
        </Field>
        <div role="group" aria-label="Atajos de medidas tomadas" className="flex flex-wrap gap-x-4 gap-y-1 md:col-span-2">
          {IMMEDIATE_MEASURE_OPTIONS.map((option) => (
            <Checkbox
              key={option.key}
              label={option.label}
              checked={isImmediateMeasureChecked(immediateMeasures, option.key)}
              onChange={(event) => {
                setImmediateMeasures((current) => toggleImmediateMeasure(current, option.key, event.target.checked))
                if (option.key === "worksite_suspended" && event.target.checked) setOperationsSuspended(true)
              }}
            />
          ))}
        </div>
        <Checkbox label="Operación suspendida" checked={operationsSuspended} onChange={(event) => setOperationsSuspended(event.target.checked)} />
        <Checkbox label="Hubo evacuación" checked={evacuated} onChange={(event) => setEvacuated(event.target.checked)} />
      </section>

      <section className={cn(cardSurface(), "grid gap-4 p-4 md:grid-cols-2")}>
        <Field label="Ocurrencia" required className="md:col-span-2">
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <DatePicker ariaLabel="Fecha de ocurrencia" value={occurredDate} onChange={setOccurredDate} max={defaultDate} />
            <Input aria-label="Hora de ocurrencia" type="time" value={occurredTime} onChange={(event) => setOccurredTime(event.target.value)} required />
          </div>
        </Field>
        <details
          className="space-y-2 rounded-lg border border-[var(--color-border)] px-3 py-2 md:col-span-2"
          onToggle={(event) => setKnownLater(event.currentTarget.open)}
        >
          <summary className="min-h-11 cursor-pointer text-sm font-medium text-[var(--color-text)] sm:min-h-0">
            Lo supiste después
            <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-subtle)]">
              Por defecto, la empresa lo conoce en el momento de la ocurrencia. Ábrelo sólo si se enteró más tarde.
            </span>
          </summary>
          <Field label="Conocimiento" required>
            <div className="grid grid-cols-[1fr_7rem] gap-2">
              <DatePicker ariaLabel="Fecha de conocimiento" value={knownDate} onChange={setKnownDate} max={defaultDate} />
              <Input aria-label="Hora de conocimiento" type="time" value={knownTime} onChange={(event) => setKnownTime(event.target.value)} required />
            </div>
          </Field>
        </details>
        <Field label="Empresa o empleador" htmlFor="incident-company" required className="md:col-span-2">
          <Input id="incident-company" name="companyName" required minLength={2} placeholder="Razón social" defaultValue={defaultCompanyName} />
        </Field>
        <Field label="Lugar exacto" htmlFor="incident-location" required className="md:col-span-2">
          <Input id="incident-location" name="location" required minLength={2} placeholder="Área, frente o referencia operacional" />
        </Field>
        <Field label="¿Qué ocurrió?" htmlFor="incident-narrative" required className="md:col-span-2">
          <Textarea id="incident-narrative" name="initialNarrative" required minLength={10} rows={5} placeholder="Relato factual inicial, sin conclusiones ni diagnósticos" />
        </Field>
      </section>

      <section className={cn(cardSurface(), "p-4")}>
        <Checkbox
          label={<span className="font-medium">Hay personas involucradas</span>}
          checked={hasPerson}
          onChange={(event) => {
            setHasPerson(event.target.checked)
            if (event.target.checked && people.length === 0) setPeople([newPersonDraft(defaultCompanyName, worksiteRoster.length > 0 ? "worker" : "third")])
          }}
        />
        {hasPerson && (
          <div className="mt-4 space-y-3">
            <IncidentPeopleFields drafts={people} onChange={setPeople} roster={worksiteRoster} defaultEmployer={defaultCompanyName} idPrefix="incident-person" error={peopleError} />
            <p className="text-xs text-[var(--color-text-subtle)]">El sexo se registra para las estadísticas de accidentes (arts. 73 y 74 del DS 44). La identificación, la lesión y los antecedentes de salud se completan sólo en la vista reservada, con propósito y permiso nominativo.</p>
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !worksiteId}>
          <Siren className="size-4" /> {pending ? "Guardando…" : offlineOnly ? "Guardar en este equipo" : isOnline ? "Reportar incidente" : "Guardar para enviar después"}
        </Button>
      </div>
    </form>
  )
}
