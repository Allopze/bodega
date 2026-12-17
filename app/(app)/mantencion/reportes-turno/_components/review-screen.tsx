"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { cn, formatDate } from "@/lib/utils"
import type { IntakePageReview, IntakePerson } from "@/lib/services/prevention-inspections/paper-intake-types"
import { registerIntakePageAction } from "../actions"
import { QUEUE_PATH, pageTitle } from "../_lib/queue"
import {
  acopladoColumn,
  applyDetailSuggestion,
  applyHeaderSuggestion,
  buildRegisterInput,
  controlMantencionItems,
  defaultClosingResult,
  detailFieldNote,
  entranteChoices,
  fillUnansweredNormal,
  hasControlSuggestion,
  headerFieldNote,
  hintsFor,
  initialFormState,
  markTotals,
  meterWarning,
  operatorReadNote,
  patchMark,
  plannedVehicles,
  salienteChoices,
  stateGroupsFor,
  supervisorChoices,
  validateReview,
  vehicleLabelledType,
  visibleMarkIds,
  type ClosingResult,
  type MarkState,
  type ReviewFormState,
} from "@/lib/services/prevention-inspections/paper-intake-form"
import { DiscardDialog } from "./discard-dialog"
import { PageViewer } from "./page-viewer"
import { StateTable, StateTableActions } from "./state-table"

const CLOSING_OPTIONS: { value: ClosingResult; label: string }[] = [
  { value: "operativo", label: "Equipo operativo" },
  { value: "operativo_con_observaciones", label: "Operativo con observaciones" },
  { value: "fuera_de_servicio", label: "Equipo fuera de servicio" },
]

/** Sugerencias a un toque (operadores y áreas del historial del equipo). */
function SuggestionChips({ values, current, onPick, label }: {
  values: readonly string[]
  current: string
  onPick: (value: string) => void
  label: string
}) {
  const options = values.filter((value) => value !== current).slice(0, 4)
  if (options.length === 0) return null
  return (
    <div role="group" aria-label={label} className="mt-1.5 flex flex-wrap gap-1">
      {options.map((value) => (
        <button
          key={value}
          type="button"
          onClick={() => onPick(value)}
          className="inline-flex h-11 items-center rounded-full border border-[var(--color-border-control)] bg-[var(--color-surface)] px-3 text-xs text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)] sm:h-7"
        >
          {value}
        </button>
      ))}
    </div>
  )
}

/** Personas para el `Combobox`: el nombre y, al lado, el cargo o la faena (distingue a dos con el mismo nombre). */
function personOptions(people: readonly IntakePerson[]) {
  return people.map((person) => ({ value: person.key, label: person.name, hint: person.hint ?? undefined }))
}

/** Sin nadie a quien elegir, la lista no sirve: se dice dónde se registran. */
const NO_PEOPLE_HELP = "No hay trabajadores registrados en tus faenas: hay que registrarlos en Trabajadores para poder elegirlos."

function Chip({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center rounded-[var(--radius-md)] border px-3 py-1 text-left sm:min-h-9",
        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-primary)]",
        active
          ? "border-[var(--color-primary)] bg-[var(--color-primary-tint)] text-[var(--color-primary-ink)]"
          : "border-[var(--color-border-control)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-2)]",
        className,
      )}
    >
      {children}
    </button>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-sm font-semibold text-[var(--color-text)]">{children}</h2>
}

/** Lleva el foco al primer campo con error (cada campo valida con el id `rf-<clave>`). */
function focusField(key: string) {
  const element = document.getElementById(`rf-${key}`)
  if (!element) return
  element.scrollIntoView?.({ block: "center", behavior: "smooth" })
  element.querySelector<HTMLElement>("input,textarea,button")?.focus({ preventScroll: true })
}

const FIELD_ORDER = ["vehicleId", "date", "folio", "turno", "area", "operadorEntrante", "operadorSaliente", "horometroInicio", "horometroTermino", "marks", "firmas"]

/** Cada cuánto se pregunta si terminó la lectura de la letra, y hasta cuándo (una página tarda ~20 s; con cola, más). */
const HEADER_POLL_MS = 5_000
const HEADER_POLL_MAX_MS = 5 * 60_000

/**
 * Mientras la máquina lee la letra (el encabezado o el detalle), refresca la revisión cada pocos
 * segundos. El refresco no desmonta la pantalla: lo tecleado se conserva y lo leído entra por
 * `applyHeaderSuggestion` y `applyDetailSuggestion`. Devuelve `true` cuando deja de esperar (el lector
 * puede estar caído): la pantalla deja de prometer que lo leído llega en segundos.
 */
function useRefreshWhileReading(active: boolean): boolean {
  const router = useRouter()
  const [gaveUp, setGaveUp] = React.useState(false)
  React.useEffect(() => {
    if (!active) return
    const started = Date.now()
    const timer = window.setInterval(() => {
      if (Date.now() - started > HEADER_POLL_MAX_MS) {
        window.clearInterval(timer)
        setGaveUp(true)
        return
      }
      router.refresh()
    }, HEADER_POLL_MS)
    return () => window.clearInterval(timer)
  }, [active, router])
  return active && gaveUp
}

/**
 * Revisión de una página: foto fija a la izquierda, formulario a la derecha (apiladas en móvil).
 * Lo que leyó la máquina llega propuesto; la persona elige equipo y fecha, teclea lo manuscrito,
 * resuelve las filas marcadas «Revisar» y registra. «Registrar y siguiente» llama la acción y salta a la
 * siguiente página pendiente de la faena (o vuelve a la cola).
 */
export function ReviewScreen({ review, reviewDate }: {
  review: IntakePageReview
  /** El día con que el servidor calculó los equipos programados (`?fecha=` o la fecha sugerida de la página). */
  reviewDate: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const { extraction, requirements, vehicles, hints, duplicateOf, page } = review
  const operation = useOperation()
  const [dateLoading, startDateTransition] = React.useTransition()
  const [state, setState] = React.useState<ReviewFormState>(() => initialFormState(review, reviewDate))
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  // Control de mantención parte abierto si el papel trae tinta ahí o si la lectura ya propone algún valor.
  const [controlOpen, setControlOpen] = React.useState(() => (extraction.ink?.controlMantencion ?? false) || hasControlSuggestion(review.detail.suggestion))
  const [discardOpen, setDiscardOpen] = React.useState(false)

  // La letra se lee en segundo plano (el encabezado y, aparte, el detalle: operador, área, control,
  // observaciones): si todavía no termina, se espera y lo leído completa sólo los campos que sigan sin tocar.
  const headerView = review.header.view
  const detailView = review.detail.view
  const reading = headerView === "pending" || detailView === "pending"
  const readFailed = headerView === "failed" || detailView === "failed"
  // Ya leída, falta decidir si se registra sola (segundos): se sigue refrescando hasta saberlo, para no
  // registrar a mano una página que la plataforma está registrando.
  const autoRegister = page.autoRegister
  const autoWaiting = autoRegister.state === "waiting"
  const openedDate = React.useRef(reviewDate)
  const appliedHeader = React.useRef(headerView === "done")
  const appliedDetail = React.useRef(detailView === "done")
  const readSlow = useRefreshWhileReading((reading || autoWaiting) && page.status === "pending")
  React.useEffect(() => {
    if (headerView !== "done" || appliedHeader.current) return
    appliedHeader.current = true
    setState((current) => applyHeaderSuggestion(current, review.header.suggestion, {
      openedDate: openedDate.current,
      vehicleIds: vehicles.map((vehicle) => vehicle.id),
    }))
  }, [headerView, review.header.suggestion, vehicles])
  React.useEffect(() => {
    if (detailView !== "done" || appliedDetail.current) return
    appliedDetail.current = true
    setState((current) => applyDetailSuggestion(current, review.detail.suggestion, extraction, review.people))
    if (hasControlSuggestion(review.detail.suggestion)) setControlOpen(true)
  }, [detailView, review.detail.suggestion, extraction, review.people])

  const sectionVehicleTypes = React.useMemo(() => requirements?.sectionVehicleTypes ?? {}, [requirements])
  const vehicleType = state.vehicleId ? vehicleLabelledType(vehicles, state.vehicleId) : null
  // El acoplado sólo se muestra si el equipo puede llevarlo y el papel lo trae; si no lo trae, se pliega.
  const [acopladoOpen, setAcopladoOpen] = React.useState(false)
  const column = acopladoColumn(vehicleType, sectionVehicleTypes, extraction)
  const groups = React.useMemo(
    () => stateGroupsFor(vehicleType, sectionVehicleTypes, { extraction, acopladoOpen }),
    [vehicleType, sectionVehicleTypes, extraction, acopladoOpen],
  )
  // Sólo se pide revisar el acoplado si el papel trae algo en esa columna (si no, el equipo no lo lleva).
  const acopladoUsed = column === "used"
  const totals = markTotals(state, groups, acopladoUsed)
  const selectedHints = state.vehicleId ? hintsFor(hints, state.vehicleId) : null
  const planned = React.useMemo(() => plannedVehicles(vehicles), [vehicles])
  const vehicleOptions = React.useMemo(
    () => vehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.code, hint: [vehicle.plate, vehicle.type].filter(Boolean).join(" · ") })),
    [vehicles],
  )
  const selectedVehicle = vehicles.find((vehicle) => vehicle.id === state.vehicleId) ?? null
  // Las tres personas se eligen de la lista, cada una en el orden que más le acomoda (lo leído, el historial).
  const entranteOptions = React.useMemo(() => personOptions(entranteChoices(review, state.vehicleId)), [review, state.vehicleId])
  const salienteOptions = React.useMemo(
    () => personOptions(salienteChoices(review, state.vehicleId, state.operadorEntrante)),
    [review, state.vehicleId, state.operadorEntrante],
  )
  const supervisorOptions = React.useMemo(() => personOptions(supervisorChoices(review)), [review])
  const noPeople = review.people.length === 0
  const startWarning = selectedHints ? meterWarning(state.horometroInicio, selectedHints.lastMeter) : null
  const closingResult = state.resultado ?? defaultClosingResult(visibleMarkIds(groups).map((id) => state.marks[id] ?? { result: null }))
  const showClosingFailureNote = totals.falla > 0 && closingResult === "operativo"
  // «Control de mantención»: el papel trae tinta o la lectura propuso valores; y si alguno sigue como llegó, se pide confirmarlo.
  const paperHasControl = (extraction.ink?.controlMantencion ?? false) || hasControlSuggestion(review.detail.suggestion)
  const controlProposed = review.detail.view === "done"
    && Object.entries(review.detail.suggestion.controlMantencion).some(([itemId, value]) => Boolean(value) && state.controlMantencion[itemId] === value)

  function set<K extends keyof ReviewFormState>(key: K, value: ReviewFormState[K]) {
    setState((current) => ({ ...current, [key]: value }))
    if (errors[key]) setErrors((current) => { const next = { ...current }; delete next[key]; return next })
  }

  function setMark(itemId: string, patch: Partial<MarkState>) {
    // Cambiar el resultado deja la fila confirmada: las observaciones ya no la tocan.
    setState((current) => ({ ...current, marks: patchMark(current.marks, itemId, patch) }))
    if (errors.marks) setErrors((current) => { const next = { ...current }; delete next.marks; return next })
  }

  function changeDate(iso: string) {
    set("date", iso)
    // Los equipos con reporte programado dependen del día: se vuelve a leer la revisión con la fecha nueva
    // (el formulario conserva lo tecleado: la pantalla sigue montada).
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && iso !== reviewDate) {
      startDateTransition(() => router.replace(`${pathname}?fecha=${iso}`, { scroll: false }))
    }
  }

  function pickVehicle(vehicleId: string) {
    set("vehicleId", vehicleId)
  }

  function register() {
    if (!requirements) return
    const found = validateReview(state, { requirements, vehicles, groups, acopladoUsed })
    setErrors(found)
    const first = FIELD_ORDER.find((key) => found[key])
    if (first) {
      focusField(first)
      return
    }
    const input = buildRegisterInput(page.id, state, groups)
    operation.run(
      () => registerIntakePageAction(input),
      (result) => {
        const data = result.data as { runCode?: string; nextPendingPageId?: string | null } | undefined
        toast.success(data?.runCode ? `Reporte registrado: ${data.runCode}` : "Reporte registrado")
        router.replace(data?.nextPendingPageId ? `${QUEUE_PATH}/${data.nextPendingPageId}` : QUEUE_PATH)
      },
    )
  }

  const errorFor = (key: string) => errors[key] ?? operation.fieldError(key)
  const readOnly = page.status !== "pending"
  const canRegister = Boolean(requirements) && !readOnly

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <PageViewer imageUrl={review.imageUrl} regions={extraction.regions} alt={`Foto de ${pageTitle(page)}`} />

      <div role="group" aria-label="Datos del reporte" className="min-w-0 space-y-5">
        {readOnly && (
          <Callout
            tone="info"
            title={page.status === "registered"
              ? autoRegister.state === "registered" ? "Esta página se registró sola" : "Esta página ya está registrada"
              : "Esta página fue descartada"}
          >
            {page.status === "registered" && page.run
              ? <>
                {autoRegister.state === "registered" && "La leyó Claude y no traía fallas ni datos dudosos. "}
                Es el reporte {page.run.code}{page.run.subjectLabel ? ` de ${page.run.subjectLabel}` : ""}.{" "}
                <Link className="font-semibold underline" href={`/prevencion/inspecciones/${page.run.id}`}>Abrir la inspección</Link>
              </>
              : page.discardedReason ?? "Sin motivo registrado."}
          </Callout>
        )}
        {!readOnly && autoWaiting && !readSlow && (
          <Callout tone="info" title="Comprobando si se registra sola">
            Si la página no trae fallas ni datos dudosos, se registra sola en unos segundos. Si no, queda aquí para revisarla.
          </Callout>
        )}
        {!readOnly && autoRegister.state === "skipped" && autoRegister.reasons.length > 0 && (
          <Callout tone="info" title="No se registró sola">
            <ul className="list-disc space-y-0.5 pl-4">
              {autoRegister.reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          </Callout>
        )}
        {!requirements && (
          <Callout tone="danger" role="alert" title="No hay una versión aprobada del Reporte de Equipos">
            Sin una versión aprobada no se puede registrar. Pide a Prevención que apruebe la plantilla y vuelve a esta página.
          </Callout>
        )}
        {extraction.warning && <Callout tone="warning">{extraction.warning}</Callout>}
        {!readOnly && reading && readSlow && (
          <Callout tone="info">La lectura de la letra está tardando: completa lo que falte mirando la foto.</Callout>
        )}
        {!readOnly && reading && !readSlow && (
          <Callout tone="info" title="Leyendo la letra del papel">
            Equipo, fecha, turno, horómetros, operador, área, control de mantención y observaciones llegan propuestos en unos segundos. Puedes empezar: lo leído sólo completa lo que sigas sin tocar.
          </Callout>
        )}
        {!readOnly && readFailed && (
          <Callout tone="info">No se pudo leer parte de la letra de esta página: completa lo que falte mirando la foto.</Callout>
        )}
        {duplicateOf && (
          <Callout tone="warning" title="Posible duplicado">
            El N° impreso ya está en otra página registrada{duplicateOf.runCode ? ` (${duplicateOf.runCode})` : ""}.{" "}
            <Link className="font-semibold underline" href={`${QUEUE_PATH}/${duplicateOf.pageId}`}>Verla</Link>
          </Callout>
        )}

        {!readOnly && (
          <>
            {/* Equipo, fecha y N° impreso */}
            <section className="space-y-3" aria-label="Equipo y fecha">
              <SectionTitle>Equipo y fecha</SectionTitle>
              <div id="rf-vehicleId">
                <Field
                  label="Equipo"
                  required
                  error={errorFor("vehicleId")}
                  helper={headerFieldNote("vehicleId", state.vehicleId, review.header) ?? (planned.length > 0 ? "Los equipos con reporte programado ese día van primero." : undefined)}
                >
                  <div className="space-y-2">
                    {planned.length > 0 && (
                      <div role="group" aria-label="Equipos con reporte programado" className="flex flex-wrap gap-1.5">
                        {planned.map((vehicle) => (
                          <Chip key={vehicle.id} active={vehicle.id === state.vehicleId} onClick={() => pickVehicle(vehicle.id)}>
                            <VehicleIdentity code={vehicle.code} plate={vehicle.plate} type={vehicle.type} />
                          </Chip>
                        ))}
                      </div>
                    )}
                    <Combobox
                      aria-label="Buscar equipo de la faena"
                      options={vehicleOptions}
                      value={state.vehicleId}
                      onChange={pickVehicle}
                      placeholder={`Buscar entre los equipos de ${page.worksiteName}…`}
                    />
                  </div>
                </Field>
                {selectedVehicle && (
                  <div className="mt-1.5">
                    <VehicleIdentity code={selectedVehicle.code} plate={selectedVehicle.plate} type={selectedVehicle.type} />
                  </div>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div id="rf-date">
                  <Field
                    label="Fecha del turno"
                    required
                    error={errorFor("date")}
                    helper={dateLoading
                      ? "Buscando los reportes programados de ese día…"
                      : headerFieldNote("date", state.date, review.header) ?? (page.suggestedDate ? `Sugerida: ${formatDate(page.suggestedDate)}` : undefined)}
                  >
                    <DatePicker value={state.date} onChange={changeDate} ariaLabel="Fecha del turno" />
                  </Field>
                </div>
                <div id="rf-folio">
                  <Field label="N° impreso" error={errorFor("folio")} helper={extraction.folio ? "Leído de la foto: confírmalo." : undefined}>
                    <Input value={state.folio} inputMode="numeric" maxLength={20} onChange={(event) => set("folio", event.target.value)} />
                  </Field>
                </div>
              </div>
            </section>

            {/* Turno, área, operadores, horómetros */}
            <section className="space-y-3" aria-label="Turno y operadores">
              <SectionTitle>Turno y operadores</SectionTitle>
              {requirements && requirements.turnoOptions.length > 0 && (
                <div id="rf-turno">
                  <Field label="Turno" error={errorFor("turno")} helper={headerFieldNote("turno", state.turno, review.header)}>
                    <div role="group" aria-label="Turno" className="flex flex-wrap gap-1.5">
                      {requirements.turnoOptions.map((option) => (
                        <Chip key={option.value} active={state.turno === option.value} onClick={() => set("turno", state.turno === option.value ? "" : option.value)}>
                          {option.label}
                        </Chip>
                      ))}
                    </div>
                  </Field>
                </div>
              )}
              <div id="rf-area">
                <Field label="Área de trabajo" error={errorFor("area")} helper={detailFieldNote("area", state.area, review.detail)}>
                  <Input value={state.area} list="rf-areas" maxLength={120} onChange={(event) => set("area", event.target.value)} />
                </Field>
                <SuggestionChips label="Áreas usadas por este equipo" values={selectedHints?.areas ?? []} current={state.area} onPick={(value) => set("area", value)} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div id="rf-operadorEntrante">
                  <Field
                    label="Operador entrante"
                    htmlFor="rf-operadorEntrante-input"
                    required={requirements?.requiredItemIds.includes("operador_entrante")}
                    error={errorFor("operadorEntrante")}
                    helper={noPeople ? NO_PEOPLE_HELP : operatorReadNote(state.operadorEntrante, review) ?? "Primero, lo más parecido a lo escrito en el papel."}
                  >
                    <Combobox
                      id="rf-operadorEntrante-input"
                      options={entranteOptions}
                      value={state.operadorEntrante}
                      onChange={(value) => set("operadorEntrante", value)}
                      placeholder="Busca por nombre o cargo…"
                    />
                  </Field>
                </div>
                <div id="rf-operadorSaliente">
                  <Field
                    label="Operador saliente"
                    htmlFor="rf-operadorSaliente-input"
                    error={errorFor("operadorSaliente")}
                    helper={noPeople ? undefined : "El papel trae sólo su firma: primero, quienes operaron este equipo en sus últimos reportes."}
                  >
                    <Combobox
                      id="rf-operadorSaliente-input"
                      options={salienteOptions}
                      value={state.operadorSaliente}
                      onChange={(value) => set("operadorSaliente", value)}
                      clearLabel="Sin nombre en el papel"
                      placeholder="Busca por nombre o cargo…"
                    />
                  </Field>
                </div>
              </div>
              <datalist id="rf-areas">{(selectedHints?.areas ?? []).map((value) => <option key={value} value={value} />)}</datalist>
              <div className="grid gap-3 sm:grid-cols-2">
                <div id="rf-horometroInicio">
                  <Field label="Horómetro inicio" error={errorFor("horometroInicio")} helper={headerFieldNote("horometroInicio", state.horometroInicio, review.header) ?? "Sin separador de miles."}>
                    <Input value={state.horometroInicio} inputMode="decimal" maxLength={12} onChange={(event) => set("horometroInicio", event.target.value)} />
                  </Field>
                  {selectedHints?.lastMeter && (
                    <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
                      Último conocido: <span className="font-mono tabular-nums">{selectedHints.lastMeter.value}</span> ({formatDate(selectedHints.lastMeter.date)}){" "}
                      {state.horometroInicio.trim() === "" && (
                        <button type="button" className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0" onClick={() => set("horometroInicio", selectedHints.lastMeter?.value ?? "")}>
                          Usar como inicio
                        </button>
                      )}
                    </p>
                  )}
                  {startWarning && (
                    <p role="status" className="mt-1 text-xs font-medium text-[var(--color-warning-ink)]">
                      El inicio es menor que el último conocido ({startWarning.value}, {formatDate(startWarning.date)}). Revisa la foto.
                    </p>
                  )}
                </div>
                <div id="rf-horometroTermino">
                  <Field
                    label="Horómetro término"
                    error={errorFor("horometroTermino")}
                    helper={headerFieldNote("horometroTermino", state.horometroTermino, review.header)
                      ?? (extraction.ink?.horometroTermino === false ? "El papel no trae el término: déjalo en blanco." : undefined)}
                  >
                    <Input value={state.horometroTermino} inputMode="decimal" maxLength={12} onChange={(event) => set("horometroTermino", event.target.value)} />
                  </Field>
                </div>
              </div>
            </section>

            {/* Estado del equipo */}
            <section className="space-y-2" aria-label="Estado del equipo" id="rf-marks">
              <SectionTitle>Estado del equipo</SectionTitle>
              {!vehicleType && (
                <p className="text-xs text-[var(--color-text-subtle)]">
                  {selectedVehicle
                    ? "El equipo no tiene tipo en la flota: se muestran las filas comunes y los bloques exclusivos que el papel trae marcados. Con el tipo cargado en su ficha quedarían sólo las que le corresponden."
                    : "Sin equipo elegido se muestran las filas comunes y los bloques exclusivos que el papel trae marcados; al elegirlo quedan las que le corresponden."}
                </p>
              )}
              <StateTableActions unanswered={totals.unanswered} falla={totals.falla} onFillNormal={() => setState((current) => fillUnansweredNormal(current, groups, acopladoUsed))} />
              {column === "collapsed" && (
                <p className="text-xs text-[var(--color-text-subtle)]">
                  El papel no trae marcas en la columna del acoplado.{" "}
                  <button
                    type="button"
                    aria-expanded={acopladoOpen}
                    onClick={() => setAcopladoOpen((open) => !open)}
                    className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0"
                  >
                    {acopladoOpen ? "Ocultar la columna del acoplado" : "Mostrar la columna del acoplado"}
                  </button>
                </p>
              )}
              {errorFor("marks") && <p role="alert" className="text-xs text-[var(--color-danger)]">{errorFor("marks")}</p>}
              <StateTable groups={groups} state={state} acopladoUsed={acopladoUsed} onMark={setMark} />
            </section>

            {/* Control de mantención: plegado salvo que el papel traiga tinta */}
            <section aria-label="Control de mantención" className="rounded-lg border border-[var(--color-border)]">
              <button
                type="button"
                aria-expanded={controlOpen}
                onClick={() => setControlOpen((open) => !open)}
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm font-semibold sm:min-h-9"
              >
                <span>Control de mantención</span>
                <span className="text-xs font-normal text-[var(--color-text-subtle)]">
                  {paperHasControl ? "El papel trae anotaciones" : "Sin anotaciones en el papel"} · {controlOpen ? "Ocultar" : "Mostrar"}
                </span>
              </button>
              {controlOpen && (
                <div className="grid gap-3 border-t border-[var(--color-border)] p-3 sm:grid-cols-2">
                  {controlProposed && <p className="text-xs text-[var(--color-text-subtle)] sm:col-span-2">Valores leídos del papel: confírmalos con la foto.</p>}
                  {controlMantencionItems().map((item) => (
                    <Field key={item.id} label={item.label.replace(/\.$/, "")}>
                      <Input
                        value={state.controlMantencion[item.id] ?? ""}
                        inputMode={item.numeric ? "decimal" : "text"}
                        maxLength={40}
                        onChange={(event) => setState((current) => ({ ...current, controlMantencion: { ...current.controlMantencion, [item.id]: event.target.value } }))}
                      />
                    </Field>
                  ))}
                </div>
              )}
            </section>

            {/* Observaciones */}
            <section className="space-y-3" aria-label="Observaciones">
              <SectionTitle>Observaciones</SectionTitle>
              <Field label="Observaciones" helper={detailFieldNote("observaciones", state.observaciones, review.detail)}>
                <Textarea value={state.observaciones} rows={3} onChange={(event) => set("observaciones", event.target.value)} />
              </Field>
              {extraction.ink?.observaciones && state.observaciones.trim() === "" && <p className="text-xs font-medium text-[var(--color-warning-ink)]">El papel trae algo escrito en observaciones: pásalo aquí.</p>}
              <Field label="Solucionado durante el turno" helper={detailFieldNote("solucionado", state.solucionado, review.detail)}>
                <Textarea value={state.solucionado} rows={2} onChange={(event) => set("solucionado", event.target.value)} />
              </Field>
              {extraction.ink?.solucionado && state.solucionado.trim() === "" && <p className="text-xs font-medium text-[var(--color-warning-ink)]">El papel trae algo escrito en «solucionado durante el turno»: pásalo aquí.</p>}
            </section>

            {/* Cierre */}
            <section className="space-y-3" aria-label="Cierre del reporte">
              <SectionTitle>Cierre del reporte</SectionTitle>
              <Field label="Resultado">
                <div role="group" aria-label="Resultado del reporte" className="flex flex-wrap gap-1.5">
                  {CLOSING_OPTIONS.map((option) => (
                    <Chip key={option.value} active={closingResult === option.value} onClick={() => set("resultado", option.value)}>
                      {option.label}
                    </Chip>
                  ))}
                </div>
              </Field>
              {showClosingFailureNote && <p role="status" className="text-xs font-medium text-[var(--color-warning-ink)]">Hay filas en falla y el equipo figura operativo. Confírmalo con el papel.</p>}
              <Field label="Restricciones de uso">
                <Input value={state.restrictions} maxLength={500} onChange={(event) => set("restrictions", event.target.value)} />
              </Field>
              <div id="rf-firmas">
                <fieldset>
                  <legend className="mb-1 text-sm font-medium text-[var(--color-text)]">Firmas en el papel</legend>
                  <Checkbox label="El papel trae la firma del operador entrante" checked={state.firmas.entrante} onChange={(event) => set("firmas", { ...state.firmas, entrante: event.target.checked })} />
                  <Checkbox label="El papel trae la firma del operador saliente" checked={state.firmas.saliente} onChange={(event) => set("firmas", { ...state.firmas, saliente: event.target.checked })} />
                  <Checkbox label="El papel trae la firma del supervisor de turno" checked={state.firmas.supervisor} onChange={(event) => set("firmas", { ...state.firmas, supervisor: event.target.checked })} />
                </fieldset>
                {requirements && !requirements.allowMissingSignatures && (
                  <p className={cn("mt-1 text-xs", errorFor("firmas") ? "text-[var(--color-danger)]" : "text-[var(--color-warning-ink)]")} role={errorFor("firmas") ? "alert" : undefined}>
                    {errorFor("firmas") ?? "La versión aprobada exige las tres firmas: si el papel no las trae, no se puede registrar."}
                  </p>
                )}
              </div>
              <Field
                label="Supervisor de turno (opcional)"
                htmlFor="rf-supervisor-input"
                helper={noPeople
                  ? NO_PEOPLE_HELP
                  : "El papel trae sólo su firma: primero, quienes firmaron como supervisor los últimos reportes de la faena. Sin elegir a nadie, se registra «Firma sin nombre en el papel»."}
              >
                <Combobox
                  id="rf-supervisor-input"
                  options={supervisorOptions}
                  value={state.supervisor}
                  onChange={(value) => set("supervisor", value)}
                  clearLabel="Sin nombre en el papel"
                  placeholder="Busca por nombre o cargo…"
                />
              </Field>
            </section>
          </>
        )}

        {/* Pie fijo */}
        <div className="sticky bottom-0 z-10 -mx-1 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-1 py-2">
          {operation.message && <p role="alert" className="mb-2 text-sm text-[var(--color-danger-ink)]">{operation.message}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--color-text-subtle)]">
              {readOnly ? "Sólo lectura" : `${totals.falla} en falla · ${totals.unanswered} sin responder`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={QUEUE_PATH} className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-[var(--color-text-muted)] hover:underline sm:min-h-0">Volver a la cola</Link>
              {!readOnly && <Button type="button" variant="secondary" disabled={operation.pending} onClick={() => setDiscardOpen(true)}>Descartar página</Button>}
              {!readOnly && <Button type="button" variant="primary" loading={operation.pending} disabled={!canRegister} onClick={register}>Registrar y siguiente</Button>}
            </div>
          </div>
        </div>
      </div>

      <DiscardDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        pageId={page.id}
        onDiscarded={(next) => router.replace(next ? `${QUEUE_PATH}/${next}` : QUEUE_PATH)}
      />
    </div>
  )
}
