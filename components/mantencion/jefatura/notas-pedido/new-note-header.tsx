"use client"

import * as React from "react"
import Link from "next/link"
import { SectionCard } from "@/components/mantencion/jefatura/shared/section-card"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceCardGroup, type ChoiceCardOption } from "@/components/ui/choice-card-group"
import { Combobox } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import type { PartsNoteDestination } from "@/lib/mantencion/contracts"
import { formatReading } from "@/lib/mantencion/format"
import type { NewNoteOptions } from "@/lib/services/mantencion/parts-notes/new-note-options"
import { formatDate } from "@/lib/utils"
import { changeWorkOrder, changeWorksite, destinationOf, NEW_NOTE_NOTES_MAX, type NoteDraft } from "./new-note-draft"

const DESTINATIONS: ReadonlyArray<ChoiceCardOption<PartsNoteDestination>> = [
  { value: "faena", title: "Faena", description: "Para un equipo o una reparación: va con su orden de trabajo." },
  { value: "taller", title: "Taller", description: "Insumos o stock del taller (soldadura, discos, herramientas). La OT es opcional." },
]

/**
 * «Datos de la nota» del formulario web: destino, faena, OT (obligatoria sólo con destino faena), la última lectura del equipo
 * de la OT, «detenido» (con OT) o «urgente» (sin OT) y la observación. Las reglas las repite el servidor (`destinationIssue`).
 */
export function NewNoteHeader({ draft, options, setDraft, error }: {
  draft: NoteDraft
  options: NewNoteOptions
  setDraft: React.Dispatch<React.SetStateAction<NoteDraft>>
  error: (field: string) => string | undefined
}) {
  const destination = destinationOf(draft)
  const taller = destination === "taller"
  const set = (patch: Partial<NoteDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const worksiteOptions = React.useMemo(() => options.worksites.map((item) => ({ value: item.id, label: item.name })), [options.worksites])
  const orderOptions = React.useMemo(
    () => options.workOrders.filter((item) => item.worksiteId === draft.worksiteId).map((item) => ({ value: item.id, label: item.folio, hint: item.equipment })),
    [options.workOrders, draft.worksiteId],
  )
  const order = draft.workOrderId ? options.workOrders.find((item) => item.id === draft.workOrderId) : undefined
  const reading = order?.lastReading ?? null
  const singleWorksite = options.worksites.length === 1
  const noOrders = !!draft.worksiteId && orderOptions.length === 0

  return (
    <SectionCard title="Datos de la nota">
      <div className="flex flex-col gap-4">
        <ChoiceCardGroup<PartsNoteDestination>
          label="Destino del pedido"
          variant="compact"
          options={DESTINATIONS}
          value={destination}
          onChange={(next) => set({ destination: next })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={taller ? "Faena del taller" : "Faena"} required htmlFor="np-faena" error={error("worksiteId")} helper={singleWorksite ? "Es la única faena de tu alcance." : undefined}>
            {singleWorksite ? (
              <Input id="np-faena" value={options.worksites[0]!.name} readOnly />
            ) : (
              <OptionSelect
                id="np-faena"
                options={worksiteOptions}
                value={draft.worksiteId}
                placeholder="Elige la faena"
                onValueChange={(worksiteId) => setDraft((current) => changeWorksite(current, worksiteId, options))}
              />
            )}
          </Field>
          <Field
            label={taller ? "Orden de trabajo (opcional)" : "Orden de trabajo"}
            required={!taller}
            htmlFor="np-orden"
            error={error("workOrderId")}
            helper={taller
              ? "Sólo si los insumos son para una OT abierta."
              : noOrders ? "No hay órdenes abiertas en esta faena: abre una OT para pedir repuestos." : "Una nota para un equipo nace de su OT."}
          >
            <Combobox
              id="np-orden"
              options={orderOptions}
              value={draft.workOrderId}
              onChange={(workOrderId) => setDraft((current) => changeWorkOrder(current, workOrderId, options))}
              placeholder="Busca por folio o equipo"
              disabled={!draft.worksiteId}
            />
            {/* Sin OT abiertas el formulario de faena no puede avanzar: el aviso lleva a crear la orden que falta (UIUX-226). */}
            {noOrders && !taller && (
              <Link href="/mantencion/ot" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-primary-ink)] underline underline-offset-2 sm:min-h-0">
                Abrir una orden de trabajo
              </Link>
            )}
            {/* La última lectura del equipo, como en el ingreso a taller. Sin OT (taller) no hay equipo ni lectura. */}
            {order && (
              <p className="mt-1 text-xs text-(--color-text-subtle)">
                {order.entryReading && <>Lectura al ingresar a taller: <span className="tabular-nums">{formatReading(order.entryReading.value, order.entryReading.unit)}</span>. </>}
                {reading
                  ? <>Última lectura registrada: <span className="tabular-nums">{formatReading(reading.value, reading.unit)}</span> · {formatDate(reading.date)}</>
                  : !order.entryReading && "El equipo todavía no tiene lecturas registradas."}
              </p>
            )}
          </Field>
        </div>
        {draft.workOrderId ? (
          /* Con OT se pregunta si el equipo está detenido (lo mismo que en la app, UI-NP-25). */
          <div>
            <Checkbox
              id="np-detenido"
              label="El equipo está detenido esperando esto"
              aria-describedby="np-detenido-ayuda"
              checked={draft.equipmentStopped === true}
              onChange={(event) => set({ equipmentStopped: event.target.checked })}
            />
            <p id="np-detenido-ayuda" className="ml-6 text-xs text-(--color-text-subtle)">Márcala si el equipo no puede seguir trabajando sin estos repuestos.</p>
          </div>
        ) : (
          <Checkbox id="np-urgente" label="Es urgente" checked={draft.urgent} onChange={(event) => set({ urgent: event.target.checked })} />
        )}
        <Field label="Observación (opcional)" htmlFor="np-observacion" error={error("notes")}>
          <Textarea id="np-observacion" rows={3} maxLength={NEW_NOTE_NOTES_MAX} value={draft.notes} onChange={(event) => set({ notes: event.target.value })} />
        </Field>
      </div>
    </SectionCard>
  )
}
