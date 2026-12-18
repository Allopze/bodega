"use client"

import { useState } from "react"
import { workOrderEntrySchema } from "@/lib/mantencion/contracts"
import { formatReading, meterName, parseReadingInput, readingFromTyping } from "@/lib/mantencion/format"
import { checkEntryReading } from "@/lib/mantencion/readings"
import { meterLabel } from "@/lib/mantencion/format"
import type { OtView } from "@/lib/mantencion/client/ot-model"
import { DEFAULT_ESTIMATE_DAYS, ESTIMATE_SHORTCUT_DAYS, estimateDay, isFuture, nowLocalMax, nowLocalValue } from "@/lib/mantencion/client/ot-time"
import type { OtWorkshopKind } from "@/lib/mantencion/work-order-states"
import { NO_OWN_WORKSHOP_LABEL, WORKSHOP_KIND_LABELS, defaultOwnWorkshopId, ownWorkshopNotice, type OwnWorkshopOption } from "@/lib/mantencion/workshops"
import { todayInChile } from "@/lib/utils"
import { useAppData } from "./app-context"
import { useSheetDirty, useSheetGuard } from "./dialog"
import { Fold } from "./ot-lists"
import type { OtOpBody } from "./use-ot-op"
import { FieldError, Label } from "./ui"

const OTHER = "__otro__"
/** Valor de la opción «Sin taller (en la faena)» del select de talleres propios: no es un id (`""` es «sin elegir»). */
const NO_OWN_WORKSHOP = "__sin_taller__"

type Errors = Partial<Record<"kind" | "workshop" | "ownWorkshop" | "entryAt" | "reading" | "estimate", string>>

/**
 * Lo que el select de talleres propios deja elegido al tocar «Propio»: el único taller propio de la faena donde se ejecuta la OT;
 * si esa faena no tiene ninguno (o el catálogo es anterior a los talleres propios), «Sin taller (en la faena)»; si tiene varios,
 * nada (`""`): no se adivina.
 */
function ownWorkshopPreselection(options: readonly OwnWorkshopOption[], worksiteId: string): string {
  const only = defaultOwnWorkshopId(options, worksiteId)
  if (only) return only
  return options.some((option) => option.worksiteId === worksiteId) ? "" : NO_OWN_WORKSHOP
}

/**
 * «Ingreso a taller», como en el talonario: taller (propio o externo), fecha y hora de ingreso, lectura del equipo y
 * entrega estimada; el encargado y el operador, que son opcionales, van plegados en «Más datos». Con la lectura en la
 * unidad del equipo (odómetro o horómetro).
 *
 * Propio: se elige el taller propio del catálogo (`ownWorkshops`) o «Sin taller (en la faena)». Al tocar «Propio» queda elegido
 * el de la faena donde se ejecuta la OT si es el único; elegir uno de otra faena sólo avisa (el ingreso no cambia la faena de
 * ejecución: eso es de la jefatura, con motivo). La preselección nace de tocar «Propio», que ya cuenta como cambio de la hoja:
 * no suma un cambio propio.
 *
 * La entrega estimada llega con +3 días elegidos y los atajos «Hoy», «+3» y «+7» (D24): no hay que adivinarla ni abrir el
 * selector de fecha para lo habitual. Precargada no cuenta como cambio sin guardar.
 */
export function OtEntryForm({ view, saving, error, onSubmit, onBack }: {
  view: OtView
  saving: boolean
  error: string | null
  onSubmit: (body: OtOpBody) => void
  onBack: () => void
}) {
  const { stored, rows } = useAppData()
  const catalog = stored?.catalog
  const { ot } = view
  const row = rows.find((entry) => entry.eq.id === ot.vehicleId) ?? null
  const [kind, setKind] = useState<OtWorkshopKind | null>(null)
  const [workshopId, setWorkshopId] = useState("")
  // Taller propio: `""` = sin elegir (bloquea el envío), `NO_OWN_WORKSHOP` = «Sin taller (en la faena)», si no, el id del taller.
  const [ownWorkshopId, setOwnWorkshopId] = useState("")
  const [manager, setManager] = useState("")
  const [operator, setOperator] = useState("")
  const [operatorName, setOperatorName] = useState("")
  const [initialEntryAt] = useState(nowLocalValue)
  const [entryAt, setEntryAt] = useState(initialEntryAt)
  const [readingText, setReadingText] = useState("")
  // El día de hoy se fija al abrir el formulario: los atajos y la fecha precargada no se mueven si pasa la medianoche.
  const [today] = useState(() => todayInChile())
  const [initialEstimate] = useState(() => estimateDay(DEFAULT_ESTIMATE_DAYS, today))
  const [estimate, setEstimate] = useState(initialEstimate)
  const [errors, setErrors] = useState<Errors>({})

  const { confirmThen } = useSheetGuard()
  useSheetDirty(kind !== null || workshopId !== "" || manager.trim() !== "" || operator !== "" || operatorName.trim() !== "" || entryAt !== initialEntryAt || readingText.trim() !== "" || estimate !== initialEstimate)

  const last = row?.status.currentReading ?? null
  const entryDay = entryAt ? todayInChile(new Date(entryAt)) : null

  // Faena donde se ejecuta la OT: la de ejecución si la tiene, si no la de imputación. Con ella se preselecciona y se avisa.
  const ownOptions = catalog?.ownWorkshops ?? []
  const executionSite = ot.executionWorksiteId
    ? { id: ot.executionWorksiteId, name: ot.executionWorksiteName ?? "la faena de ejecución" }
    : { id: ot.worksiteId, name: ot.worksiteName }
  // Si el catálogo se renovó con la hoja abierta y el taller elegido ya no está, vuelve a «sin elegir».
  const ownValue = ownWorkshopId === NO_OWN_WORKSHOP || ownOptions.some((option) => option.id === ownWorkshopId) ? ownWorkshopId : ""
  const ownNotice = ownWorkshopNotice(ownOptions.find((option) => option.id === ownValue), executionSite)

  const chooseKind = (next: OtWorkshopKind) => {
    setKind(next)
    // Sólo de partida: si ya había elegido un taller propio, volver a «Propio» lo respeta.
    if (next === "interno" && ownValue === "") setOwnWorkshopId(ownWorkshopPreselection(ownOptions, executionSite.id))
    setErrors({})
  }

  const submit = () => {
    const next: Errors = {}
    if (!kind) next.kind = "Elige si es taller propio o externo."
    if (kind === "interno" && !ownValue) next.ownWorkshop = `Elige el taller propio o «${NO_OWN_WORKSHOP_LABEL}».`
    if (kind === "externo" && !workshopId) next.workshop = "Elige el taller externo."
    const when = entryAt ? new Date(entryAt) : null
    if (!when || Number.isNaN(when.getTime())) next.entryAt = "Indica la fecha y la hora de ingreso."
    else if (isFuture(when)) next.entryAt = "El ingreso no puede ser en el futuro."
    const reading = parseReadingInput(readingText).value
    // Las mismas reglas que el PC (`checkEntryReading`): lo mal escrito, el tope, la lectura vigente y su fecha.
    const validWhen = when && !Number.isNaN(when.getTime()) ? when : null
    const check = checkEntryReading({
      text: readingText,
      unit: ot.unit,
      workDate: validWhen ? todayInChile(validWhen) : todayInChile(),
      known: row ? { readings: row.readings, initial: row.initial } : null,
    })
    if (!check.ok) next.reading = check.message
    if (!estimate) next.estimate = "Indica la entrega estimada."
    else if (entryDay && estimate < entryDay) next.estimate = "La entrega no puede ser antes del ingreso."
    setErrors(next)
    if (Object.keys(next).length > 0 || !kind || !when || reading === null) return

    const candidate = {
      workshopKind: kind,
      // «Sin taller (en la faena)» va como `null`: es una elección válida, el servidor no adivina el taller.
      workshopId: kind === "externo" ? workshopId : ownValue === NO_OWN_WORKSHOP ? null : ownValue,
      workshopManagerName: manager.trim() || null,
      operatorDriverId: operator && operator !== OTHER ? operator : null,
      operatorName: operator === OTHER ? operatorName.trim() || null : null,
      entryAt: when.toISOString(),
      odometer: ot.unit === "km" ? reading : null,
      hourmeter: ot.unit === "km" ? null : reading,
      estimatedDeliveryDate: estimate,
    }
    const parsed = workOrderEntrySchema.safeParse(candidate)
    if (!parsed.success) { setErrors({ reading: parsed.error.issues[0]?.message ?? "Revisa los datos." }); return }
    onSubmit({ action: "start", entry: parsed.data })
  }

  const meter = meterName(ot.unit)
  return (
    <>
      <div>
        <div className="lbl" id="ot-kind">Taller</div>
        <div className="seg" role="group" aria-labelledby="ot-kind" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <button type="button" aria-pressed={kind === "interno"} onClick={() => chooseKind("interno")}>{WORKSHOP_KIND_LABELS.interno}</button>
          <button type="button" aria-pressed={kind === "externo"} onClick={() => chooseKind("externo")}>{WORKSHOP_KIND_LABELS.externo}</button>
        </div>
        <FieldError message={errors.kind} />
      </div>
      {kind === "interno" ? (
        <div>
          <Label htmlFor="ot-taller-propio">Taller propio</Label>
          <select id="ot-taller-propio" className={errors.ownWorkshop ? "inp bad" : "inp"} value={ownValue} aria-invalid={Boolean(errors.ownWorkshop)} aria-describedby={ownNotice ? "ot-taller-propio-aviso" : undefined}
            onChange={(event) => { setOwnWorkshopId(event.target.value); setErrors({}) }}>
            <option value="">Elige…</option>
            {ownOptions.map((workshop) => <option key={workshop.id} value={workshop.id}>{workshop.name}</option>)}
            <option value={NO_OWN_WORKSHOP}>{NO_OWN_WORKSHOP_LABEL}</option>
          </select>
          <FieldError message={errors.ownWorkshop} />
          {ownNotice ? <p className="hint" id="ot-taller-propio-aviso">{ownNotice}</p> : null}
        </div>
      ) : null}
      {kind === "externo" ? (
        <div>
          <Label htmlFor="ot-taller">Taller externo</Label>
          <select id="ot-taller" className={errors.workshop ? "inp bad" : "inp"} value={workshopId} aria-invalid={Boolean(errors.workshop)} onChange={(event) => { setWorkshopId(event.target.value); setErrors({}) }}>
            <option value="">Elige…</option>
            {(catalog?.workshops ?? []).map((workshop) => <option key={workshop.id} value={workshop.id}>{workshop.name}</option>)}
          </select>
          <FieldError message={errors.workshop} />
        </div>
      ) : null}
      <div>
        <Label htmlFor="ot-ingreso">Fecha y hora de ingreso</Label>
        <input id="ot-ingreso" type="datetime-local" className={errors.entryAt ? "inp bad" : "inp"} value={entryAt} max={nowLocalMax()} aria-invalid={Boolean(errors.entryAt)} onChange={(event) => { setEntryAt(event.target.value); setErrors({}) }} />
        <FieldError message={errors.entryAt} />
      </div>
      <div>
        <Label htmlFor="ot-lectura">{meterLabel(ot.unit)} al ingresar</Label>
        <input id="ot-lectura" className={errors.reading ? "inp bad" : "inp"} inputMode="decimal" autoComplete="off" value={parseReadingInput(readingText).text} aria-invalid={Boolean(errors.reading)}
          onChange={(event) => { setReadingText(readingFromTyping(readingText, event.target.value)); setErrors({}) }} />
        {last ? <p className="hint">Última lectura del {meter}: <span className="mono">{formatReading(last.value, ot.unit)}</span></p> : null}
        <FieldError message={errors.reading} />
      </div>
      <div>
        <Label htmlFor="ot-entrega">Entrega estimada</Label>
        {/* El nombre del grupo no repite «entrega estimada»: el campo de fecha es el único con esa etiqueta. */}
        <div className="seg" role="group" aria-label="Atajos de plazo" style={{ gridTemplateColumns: `repeat(${ESTIMATE_SHORTCUT_DAYS.length}, 1fr)`, marginBottom: 8 }}>
          {ESTIMATE_SHORTCUT_DAYS.map((days) => {
            const day = estimateDay(days, today)
            return <button key={days} type="button" aria-pressed={estimate === day} onClick={() => { setEstimate(day); setErrors({}) }}>{days === 0 ? "Hoy" : `+${days} días`}</button>
          })}
        </div>
        <input id="ot-entrega" type="date" className={errors.estimate ? "inp bad" : "inp"} value={estimate} min={entryDay ?? undefined} aria-invalid={Boolean(errors.estimate)} onChange={(event) => { setEstimate(event.target.value); setErrors({}) }} />
        <FieldError message={errors.estimate} />
      </div>
      <Fold id={`ot-mas-datos-${ot.id}`} label="Más datos (encargado y operador)">
        <div>
          <Label htmlFor="ot-encargado" hint="si lo sabes">Encargado del taller</Label>
          <input id="ot-encargado" className="inp" value={manager} maxLength={120} autoComplete="off" onChange={(event) => setManager(event.target.value)} />
        </div>
        <div>
          <Label htmlFor="ot-operador" hint="quien trae el equipo">Operador</Label>
          <select id="ot-operador" className="inp" value={operator} onChange={(event) => setOperator(event.target.value)}>
            <option value="">Sin indicar</option>
            {(catalog?.drivers ?? []).map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
            <option value={OTHER}>Otro (escribir el nombre)</option>
          </select>
          {operator === OTHER ? (
            <input className="inp" style={{ marginTop: 8 }} aria-label="Nombre del operador" value={operatorName} maxLength={120} autoComplete="off" onChange={(event) => setOperatorName(event.target.value)} />
          ) : null}
        </div>
      </Fold>
      <FieldError message={error ?? undefined} />
      <button type="button" className="btnp" onClick={submit} disabled={saving}>Registrar ingreso</button>
      <button type="button" className="btns wide" onClick={() => confirmThen(onBack)} disabled={saving}>Volver</button>
    </>
  )
}
