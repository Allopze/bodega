"use client"

/** Registro de una ausencia a nombre de alguien: queda aprobada. Antes de guardar se ven días, saldo y avisos. */
import * as React from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Plus } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { ABSENCE_TYPE_LABELS, ABSENCE_UNIT_LABELS, isHealthAbsence, isStatutoryKind, LEGAL_KIND_RULES } from "@/lib/hr/catalog"
import { legalKindEndsOn } from "@/lib/hr/days"
import { absenceLength, daysText } from "@/lib/hr/format"
import { registerAbsenceSchema, type RegisterAbsenceInput } from "@/lib/hr/schemas"
import { LEGAL_KINDS, type AbsenceType, type AbsenceUnit, type HalfDayPart, type LegalKind, type VacationBucket } from "@/lib/hr/types"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import type { AbsenceWorkerOption } from "@/lib/services/hr/absences"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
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
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger id={id} className="h-11 sm:h-9"><SelectValue placeholder="Elige una opción" /></SelectTrigger>
        <SelectContent>
          {options.map(([option, text]) => <SelectItem key={option} value={option}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  )
}

function Conflicts({ conflicts }: { conflicts: VacationConflict[] }) {
  return conflicts.map((conflict) => (
    <Link key={conflict.id} href={`/rrhh/ausencias/${conflict.id}`} className="flex min-h-11 items-center font-medium underline underline-offset-2 sm:min-h-0">
      Ver las vacaciones del {conflict.period}
    </Link>
  ))
}

type PreviewResult = Awaited<ReturnType<typeof previewRegisteredAbsenceAction>>

/** Días, saldo, quién queda y avisos de lo que se va a guardar. Se pide de nuevo cuando cambia algo. */
function usePreview(input: RegisterAbsenceInput) {
  const valid = registerAbsenceSchema.safeParse(input).success
  const key = valid ? JSON.stringify(input) : ""
  const [loaded, setLoaded] = React.useState<{ key: string; result: PreviewResult } | null>(null)

  React.useEffect(() => {
    if (!key) return
    let stale = false
    const timer = setTimeout(async () => {
      const result = await previewRegisteredAbsenceAction(JSON.parse(key) as RegisterAbsenceInput)
        .catch(() => ({ ok: false as const, message: "No pudimos calcular los días. Revisa la señal." }))
      if (!stale) setLoaded({ key, result })
    }, 350)
    return () => { stale = true; clearTimeout(timer) }
  }, [key])

  return { loading: !!key && loaded?.key !== key, result: key && loaded?.key === key ? loaded.result : null }
}

function Preview({ result, loading, type, unit }: { result: PreviewResult | null; loading: boolean; type: AbsenceType; unit: AbsenceUnit }) {
  if (loading) return <p role="status" className="text-sm text-[var(--color-text-subtle)]">Calculando los días…</p>
  if (!result) return null
  if (!result.ok) return <Callout tone="danger" role="alert">{result.message}</Callout>
  const { preview, conflicts } = result
  return (
    <div className="space-y-2" aria-live="polite">
      <div className="rounded-[var(--radius-md)] bg-[var(--color-surface-2)] p-3 text-sm">
        <p className="font-semibold">{absenceLength({ ...preview, unit, type })}</p>
        {unit === "dias" && <p>Vuelve el {formatDate(preview.returnsOn)}.</p>}
        {preview.balanceBefore !== null && preview.balanceAfter !== null && (
          <p>Saldo: tiene {daysText(preview.balanceBefore)} y le quedan {daysText(preview.balanceAfter)}.</p>
        )}
      </div>
      {preview.errors.length > 0 && (
        <Callout tone="danger" role="alert">
          {preview.errors.map((error) => <p key={error}>{error}</p>)}
          <Conflicts conflicts={conflicts} />
        </Callout>
      )}
      {preview.notices.length > 0 && <Callout tone="warning">{preview.notices.map((notice) => <p key={notice}>{notice}</p>)}</Callout>}
    </div>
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
  // En una licencia se guardan sólo el tipo y las fechas; en un permiso de salud tampoco va el motivo.
  const noComment = isLicense || (isPermit && legalKind === "salud")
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
  const preview = usePreview(input)
  const blocked = !worker || (preview.result?.ok === true && preview.result.preview.errors.length > 0)

  function applyRule(kind: LegalKind, from: string) {
    if (LEGAL_KIND_RULES[kind].length?.counting === "medio_dia") setUnit("medio_dia")
    else if (from) setEndsOn(legalKindEndsOn(kind, from) ?? "")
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
          <Choice id="register-type" label="Tipo" value={type} options={types.map((option) => [option, ABSENCE_TYPE_LABELS[option]])} onChange={setType} />
          {isPermit && (
            <Choice
              id="register-kind"
              label="Motivo"
              value={legalKind}
              options={kinds.map((kind) => [kind, LEGAL_KIND_RULES[kind].label])}
              onChange={(kind) => {
                setLegalKind(kind)
                applyRule(kind, startsOn)
              }}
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
              <DatePicker
                id="register-starts"
                value={startsOn}
                onChange={(day) => {
                  setStartsOn(day)
                  if (isPermit && legalKind) applyRule(legalKind, day)
                }}
              />
            </Field>
            {unit === "dias" && (
              <Field label="Último día" htmlFor="register-ends" required error={fieldError("endsOn")}>
                <DatePicker id="register-ends" value={chosenEndsOn} min={startsOn || undefined} onChange={setEndsOn} />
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
          {worker && <Preview result={preview.result} loading={preview.loading} type={type} unit={unit} />}
          {!state.ok && state.message && (
            <Callout tone="danger" role="alert">
              <p>{state.message}</p>
              <Conflicts conflicts={conflicts} />
            </Callout>
          )}
        </FieldGroup>
      </SheetBody>
      <SheetFooter>
        <SubmitButton label="Registrar ausencia" pending={pending} disabled={blocked} className="min-h-11 sm:min-h-0" />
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
