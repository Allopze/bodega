"use client"

/** Registro de una ausencia a nombre de alguien: queda aprobada. Antes de guardar se ven días, saldo y avisos. */
import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Plus } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { OptionSelect } from "@/components/ui/option-select"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { ABSENCE_TYPE_LABELS, ABSENCE_UNIT_LABELS, isHealthAbsence, isStatutoryKind, LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import { legalKindEndsOn } from "@/lib/hr/days"
import { registerAbsenceSchema, type RegisterAbsenceInput } from "@/lib/hr/schemas"
import { LEGAL_KINDS, type AbsenceType, type AbsenceUnit, type HalfDayPart, type LegalKind, type VacationBucket } from "@/lib/hr/types"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import type { AbsenceWorkerOption } from "@/lib/services/hr/absences"
import { toast } from "@/lib/toast"
import { AbsencePreviewSummary, Conflicts, useAbsencePreview } from "./absence-preview"
import { previewRegisteredAbsenceAction, registerAbsenceAction, searchAbsenceWorkersAction, type VacationConflict } from "./actions"

const IN_TALANA = "Sus ausencias todavía se registran en Talana."

function WorkerPicker({ value, onChange }: { value: AbsenceWorkerOption | null; onChange: (worker: AbsenceWorkerOption | null) => void }) {
  const [query, setQuery] = React.useState("")
  const [found, setFound] = React.useState<{ q: string; workers: AbsenceWorkerOption[]; message?: string } | null>(null)
  const q = query.trim()

  React.useEffect(() => {
    if (q.length < 2) return
    let stale = false
    const timer = setTimeout(async () => {
      const result = await searchAbsenceWorkersAction(q).catch(() => ({ ok: false as const, message: "No se pudo buscar. Revisa la señal." }))
      if (!stale) setFound(result.ok ? { q, workers: result.workers } : { q, workers: [], message: result.message })
    }, 300)
    return () => { stale = true; clearTimeout(timer) }
  }, [q])

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3">
        <p className="text-sm">
          <span className="font-semibold">{value.name}</span>
          <span className="block text-xs text-[var(--color-text-subtle)]">{value.hint}</span>
        </p>
        <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={() => onChange(null)}>Cambiar persona</Button>
      </div>
    )
  }

  const current = q.length >= 2 && found?.q === q ? found : null
  return (
    <div className="space-y-2">
      <Field label="Persona" htmlFor="register-worker" required helper="Busca por nombre o RUT.">
        <Input id="register-worker" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
      </Field>
      {current && (current.workers.length === 0 ? (
        <p role="status" className="text-sm text-[var(--color-text-subtle)]">{current.message ?? "No encontramos a nadie con ese nombre o RUT."}</p>
      ) : (
        <ul className="max-h-60 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border)]">
          {current.workers.map((worker) => (
            <li key={worker.workerId} className="border-b border-[var(--color-border)] last:border-b-0">
              <button
                type="button"
                disabled={worker.source === "talana"}
                onClick={() => onChange(worker)}
                className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-left text-sm enabled:hover:bg-[var(--color-surface-2)] disabled:text-[var(--color-text-subtle)]"
              >
                <span className="font-medium">{worker.name}</span>
                <span className="text-xs text-[var(--color-text-subtle)]">{worker.hint}</span>
                {worker.source === "talana" && <span className="text-xs text-[var(--color-warning-ink)]">{IN_TALANA}</span>}
              </button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}

function Choice<T extends string>({ id, label, value, options, onChange, error, helper }: {
  id: string
  label: string
  value: T | ""
  options: Array<[T, string]>
  onChange: (value: T) => void
  error?: string
  helper?: string
}) {
  return (
    <Field label={label} htmlFor={id} required error={error} helper={helper}>
      <OptionSelect
        id={id}
        value={value}
        onValueChange={(next) => onChange(next as T)}
        placeholder="Elige una opción"
        options={options.map(([option, text]) => ({ value: option, label: text }))}
      />
    </Field>
  )
}

function RegisterForm({ initialWorker, types, canSeeHealth, onDone }: {
  initialWorker: AbsenceWorkerOption | null
  types: AbsenceType[]
  canSeeHealth: boolean
  onDone: () => void
}) {
  const [state, action, pending, fieldError] = useFormAction(registerAbsenceAction)
  const [worker, setWorker] = React.useState(initialWorker?.source === "talana" ? null : initialWorker)
  const [chosenType, setType] = React.useState<AbsenceType>("vacaciones")
  const [legalKind, setLegalKind] = React.useState<LegalKind | "">("")
  const [bucket, setBucket] = React.useState<VacationBucket>("normal")
  const [chosenUnit, setUnit] = React.useState<AbsenceUnit>("dias")
  const [startsOn, setStartsOn] = React.useState("")
  const [chosenEndsOn, setEndsOn] = React.useState("")
  const [halfDayPart, setHalfDayPart] = React.useState<HalfDayPart | "">("")
  const [startTime, setStartTime] = React.useState("")
  const [endTime, setEndTime] = React.useState("")
  const [comment, setComment] = React.useState("")

  const isPermit = chosenType === "permiso_con_goce" || chosenType === "permiso_sin_goce"
  const statutory = isPermit && isStatutoryKind(legalKind || null)
  // Lo que da la ley siempre es con goce.
  const type = statutory ? "permiso_con_goce" : chosenType
  const isLicense = type === "licencia_medica" || type === "licencia_maternal"
  const units: AbsenceUnit[] = isLicense ? ["dias"] : isPermit ? ["dias", "medio_dia", "horas"] : ["dias", "medio_dia"]
  const unit = units.includes(chosenUnit) ? chosenUnit : "dias"
  const endsOn = unit === "dias" ? chosenEndsOn : startsOn
  // De lo que es de salud se guardan sólo el tipo y las fechas.
  const noComment = isHealthAbsence({ type, legalKind: isPermit && legalKind ? legalKind : null })
  const kinds = LEGAL_KINDS.filter((kind) => kind !== "muerte_familiar" && (canSeeHealth || !isHealthAbsence({ type: "permiso_con_goce", legalKind: kind })))

  const input: RegisterAbsenceInput = {
    workerId: worker?.workerId ?? "",
    type,
    startsOn,
    endsOn,
    unit,
    ...(isPermit && legalKind ? { legalKind } : {}),
    ...(type === "vacaciones" ? { bucket } : {}),
    ...(unit === "medio_dia" && halfDayPart ? { halfDayPart } : {}),
    ...(unit === "horas" ? { startTime: startTime || undefined, endTime: endTime || undefined } : {}),
    ...(!noComment && comment.trim() ? { comment: comment.trim() } : {}),
  }
  const preview = useAbsencePreview(registerAbsenceSchema.safeParse(input).success ? input : null, previewRegisteredAbsenceAction)

  function chooseType(next: AbsenceType) {
    setType(next)
    // Lo que da la ley sólo es con goce, y fuera de los permisos no hay motivo.
    if (next !== "permiso_con_goce" && (statutory || next !== "permiso_sin_goce")) chooseKind("")
  }

  /** Lo que da la ley trae su duración y su último día. Al pasar a otro motivo no quedan puestos los del anterior. */
  function chooseKind(kind: LegalKind | "") {
    const length = kind ? LEGAL_KIND_RULES[kind].length : null
    const hadLength = !!legalKind && LEGAL_KIND_RULES[legalKind].length !== null
    setLegalKind(kind)
    if (!length && !hadLength) return
    setUnit(length?.counting === "medio_dia" ? "medio_dia" : "dias")
    setEndsOn((kind && startsOn && legalKindEndsOn(kind, startsOn)) || "")
  }

  function pickStart(day: string) {
    setStartsOn(day)
    const fixed = isPermit && legalKind ? legalKindEndsOn(legalKind, day) : null
    setEndsOn(fixed ?? (chosenEndsOn >= day ? chosenEndsOn : ""))
  }

  // Una vez por guardado: cerrar cambia la URL y `onDone` con ella, con el formulario todavía montado.
  const announced = React.useRef<typeof state | null>(null)
  React.useEffect(() => {
    if (!state.ok || announced.current === state) return
    announced.current = state
    toast.success(state.message ?? "Ausencia registrada.")
    onDone()
  }, [state, onDone])

  const conflicts = (state.data?.conflicts ?? []) as VacationConflict[]

  return (
    <form onSubmit={submitWithoutReset(action)} className="contents">
      <SheetBody className="py-4">
        {Object.entries(input).map(([name, value]) => <input key={name} type="hidden" name={name} value={String(value ?? "")} />)}
        <FieldGroup>
          {initialWorker?.source === "talana" && !worker && <Callout tone="warning">{initialWorker.name}: {IN_TALANA.toLowerCase()}</Callout>}
          <WorkerPicker value={worker} onChange={setWorker} />
          <Choice id="register-type" label="Tipo" value={type} options={types.map((option) => [option, ABSENCE_TYPE_LABELS[option]])} onChange={chooseType} />
          {isPermit && (
            <Choice
              id="register-kind"
              label="Motivo"
              value={legalKind}
              options={kinds.map((kind) => [kind, LEGAL_KIND_RULES[kind].label])}
              onChange={chooseKind}
              error={fieldError("legalKind")}
              helper={statutory ? "Lo da la ley: es con goce de sueldo." : undefined}
            />
          )}
          {type === "vacaciones" && (
            <Choice id="register-bucket" label="De qué saldo" value={bucket} options={[["normal", "Días normales"], ["progresivo", "Días progresivos"]]} onChange={setBucket} />
          )}
          {units.length > 1 && (
            <Choice id="register-unit" label="Duración" value={unit} options={units.map((option) => [option, ABSENCE_UNIT_LABELS[option]])} onChange={setUnit} />
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={unit === "dias" ? "Primer día" : "Día"} htmlFor="register-starts" required error={fieldError("startsOn")}>
              <DatePicker id="register-starts" ariaLabel={unit === "dias" ? "Primer día" : "Día"} value={startsOn} onChange={pickStart} />
            </Field>
            {unit === "dias" && (
              <Field label="Último día" htmlFor="register-ends" required error={fieldError("endsOn")}>
                <DatePicker id="register-ends" ariaLabel="Último día" value={chosenEndsOn} min={startsOn || undefined} onChange={setEndsOn} />
              </Field>
            )}
          </div>
          {unit === "medio_dia" && (
            <Choice id="register-half" label="Mañana o tarde" value={halfDayPart} options={[["manana", "Mañana"], ["tarde", "Tarde"]]} onChange={setHalfDayPart} error={fieldError("halfDayPart")} />
          )}
          {unit === "horas" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Desde las" htmlFor="register-from-time" required error={fieldError("startTime")}>
                <Input id="register-from-time" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
              </Field>
              <Field label="Hasta las" htmlFor="register-to-time" required error={fieldError("endTime")}>
                <Input id="register-to-time" type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} />
              </Field>
            </div>
          )}
          {noComment ? (
            <Callout tone="info">De una {isLicense ? "licencia" : "ausencia de salud"} se guardan sólo el tipo y las fechas, nunca el motivo ni el diagnóstico.</Callout>
          ) : (
            <Field label="Comentario" htmlFor="register-comment" error={fieldError("comment")}>
              <Textarea id="register-comment" value={comment} maxLength={500} onChange={(event) => setComment(event.target.value)} />
            </Field>
          )}
          {worker && <AbsencePreviewSummary {...preview} unit={unit} type={type} legalKind={isPermit && legalKind ? legalKind : null} />}
          {!state.ok && state.message && (
            <Callout tone="danger" role="alert">
              <p>{state.message}</p>
              <Conflicts conflicts={conflicts} />
            </Callout>
          )}
        </FieldGroup>
      </SheetBody>
      <SheetFooter>
        <SubmitButton label="Registrar ausencia" pending={pending} disabled={!worker || preview.blocked} className="min-h-11 sm:min-h-0" />
      </SheetFooter>
    </form>
  )
}

const BREADCRUMB = <Breadcrumbs items={[{ label: "Recursos Humanos" }, { label: "Ausencias" }]} />

/**
 * Encabezado de la pantalla con el registro. La hoja va fuera de `actions`: el encabezado pinta las acciones dos veces
 * (barra superior y teléfono) y con la hoja adentro se abrirían dos.
 */
export function AbsencesHeader({ canManage, initialWorker, types, canSeeHealth }: {
  canManage: boolean
  /** Viene de `?registrar=<ficha>`: se abre con esa persona elegida. */
  initialWorker: AbsenceWorkerOption | null
  types: AbsenceType[]
  canSeeHealth: boolean
}) {
  const [open, setOpen] = React.useState(initialWorker !== null)
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const change = React.useCallback((next: boolean) => {
    setOpen(next)
    if (next || !searchParams.has("registrar")) return
    // Sin esto, recargar o volver atrás reabre el registro.
    const params = new URLSearchParams(searchParams.toString())
    params.delete("registrar")
    const query = params.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }, [router, pathname, searchParams])
  const close = React.useCallback(() => change(false), [change])
  const actions = React.useMemo(() => canManage ? (
    <Button type="button" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setOpen(true)}>
      <Plus aria-hidden />
      Registrar ausencia
    </Button>
  ) : undefined, [canManage])

  return (
    <>
      <PageHeader title="Ausencias" description="Vacaciones, permisos y licencias." breadcrumb={BREADCRUMB} actions={actions} />
      <Sheet open={canManage && open} onOpenChange={change}>
        <SheetContent>
          <SheetHeader>
            <div>
              <SheetTitle>Registrar ausencia</SheetTitle>
              <SheetDescription>Queda aprobada a nombre de la persona.</SheetDescription>
            </div>
            <SheetCloseButton />
          </SheetHeader>
          <RegisterForm initialWorker={initialWorker} types={types} canSeeHealth={canSeeHealth} onDone={close} />
        </SheetContent>
      </Sheet>
    </>
  )
}
