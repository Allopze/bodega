"use client"

import * as React from "react"
import { markWorkOrderItemsAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { OT_ITEM_KIND_LABELS, OT_ITEM_MAX_PER_KIND, type OtItemKind } from "@/lib/mantencion/work-order-states"
import type { WorkOrderItemDetail } from "@/lib/services/mantencion/work-orders/types"
import { type DialogProps, useFrozenBase, useOtAction } from "./use-ot-action"
import { ErrorLine, Footer } from "./parts"

// ── Ítems SÍ / NO ────────────────────────────────────────────────────────────

interface Mark { done: "si" | "no" | null; note: string }

/** Un ítem agregado en el taller, todavía sin guardar. `id` estable: la lista no reutiliza la fila de otro (UI-OT-23). */
interface AddedItem { id: number; kind: OtItemKind; description: string }

export function ItemsDialog({ open, onOpenChange, base, folio, items }: DialogProps & { items: WorkOrderItemDetail[] }) {
  const frozen = useFrozenBase(base)
  const [marks, setMarks] = React.useState<Record<string, Mark>>(() =>
    Object.fromEntries(items.map((item) => [item.id, { done: item.done, note: item.note ?? "" }])))
  const [added, setAdded] = React.useState<AddedItem[]>([])
  const addedSeq = React.useRef(0)
  const addItemButton = React.useRef<HTMLButtonElement>(null)
  const descriptionInputs = React.useRef(new Map<number, HTMLInputElement>())
  // Al quitar una línea, el foco va a la vecina (UI-OT-23): se marca aquí y se aplica después de pintar.
  const [focusId, setFocusId] = React.useState<number | null>(null)
  const op = useOtAction(() => onOpenChange(false))

  React.useEffect(() => {
    if (focusId === null) return
    descriptionInputs.current.get(focusId)?.focus()
    setFocusId(null)
  }, [focusId])

  const countOf = (kind: OtItemKind) => items.filter((item) => item.kind === kind).length + added.filter((item) => item.kind === kind).length

  const changed = items.filter((item) => {
    const mark = marks[item.id]
    return mark?.done != null && (mark.done !== item.done || mark.note.trim() !== (item.note ?? ""))
  })
  const validAdded = added.filter((item) => item.description.trim().length >= 3)
  const nothingToSend = changed.length === 0 && validAdded.length === 0

  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(() => markWorkOrderItemsAction({
      ...frozen,
      marks: changed.map((item) => ({ itemId: item.id, done: marks[item.id]!.done as "si" | "no", note: marks[item.id]!.note.trim() || null })),
      added: validAdded.map((item) => ({ kind: item.kind, description: item.description.trim() })),
    }), "Ítems actualizados")
  }

  function removeAdded(index: number) {
    const isLast = index === added.length - 1
    setAdded((current) => current.filter((_, i) => i !== index))
    // Al quitar la última línea agregada, el foco va a «Agregar ítem de taller»; si no, a la vecina de abajo.
    if (isLast) addItemButton.current?.focus()
    else setFocusId(added[index + 1]?.id ?? null)
  }

  const setMark = (id: string, patch: Partial<Mark>) => setMarks((current) => ({ ...current, [id]: { ...(current[id] ?? { done: null, note: "" }), ...patch } }))

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Marcar los ítems de {folio}</DialogTitle>
            <DialogDescription>Para terminar la orden, todos deben quedar marcados.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {items.length === 0 && <p className="text-sm text-[var(--color-text-muted)]">La orden no trae ítems pedidos. Puedes agregar los que se hacen en el taller.</p>}
            {items.map((item) => {
              const mark = marks[item.id] ?? { done: null, note: "" }
              return (
                <fieldset key={item.id} className="rounded-lg border border-[var(--color-border)] p-3">
                  <legend className="px-1 text-xs text-[var(--color-text-muted)]">{OT_ITEM_KIND_LABELS[item.kind]}</legend>
                  <p className="text-sm font-medium text-[var(--color-text)]">{item.description}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <div role="group" aria-label={`¿Realizado? ${item.description}`} className="flex gap-2">
                      {(["si", "no"] as const).map((value) => (
                        <Button
                          key={value}
                          type="button"
                          size="sm"
                          aria-pressed={mark.done === value}
                          variant={mark.done === value ? "primary" : "secondary"}
                          onClick={() => setMark(item.id, { done: value })}
                        >
                          {value === "si" ? "Sí" : "No"}
                        </Button>
                      ))}
                    </div>
                    <Input
                      aria-label={`Nota de ${item.description}`}
                      className="min-w-48 flex-1"
                      value={mark.note}
                      maxLength={300}
                      placeholder="Nota (opcional)"
                      onChange={(event) => setMark(item.id, { note: event.target.value })}
                    />
                  </div>
                </fieldset>
              )
            })}

            {added.map((item, index) => (
              <div key={item.id} className="grid gap-2 rounded-lg border border-dashed border-[var(--color-border)] p-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto]">
                <OptionSelect
                  aria-label={`Lista del ítem agregado ${index + 1}`}
                  options={(["mantencion", "anexo"] as const).map((kind) => ({ value: kind, label: OT_ITEM_KIND_LABELS[kind], disabled: countOf(kind) >= OT_ITEM_MAX_PER_KIND && item.kind !== kind }))}
                  value={item.kind}
                  onValueChange={(value) => setAdded((current) => current.map((entry, i) => (i === index ? { ...entry, kind: value === "anexo" ? "anexo" : "mantencion" } : entry)))}
                />
                <Input
                  ref={(element) => {
                    if (element) descriptionInputs.current.set(item.id, element)
                    else descriptionInputs.current.delete(item.id)
                  }}
                  aria-label={`Descripción del ítem agregado ${index + 1}`}
                  value={item.description}
                  maxLength={300}
                  placeholder="Trabajo agregado en el taller"
                  onChange={(event) => setAdded((current) => current.map((entry, i) => (i === index ? { ...entry, description: event.target.value } : entry)))}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => removeAdded(index)}>Quitar</Button>
              </div>
            ))}

            <div>
              <Button
                ref={addItemButton}
                type="button"
                variant="secondary"
                size="sm"
                disabled={countOf("mantencion") >= OT_ITEM_MAX_PER_KIND && countOf("anexo") >= OT_ITEM_MAX_PER_KIND}
                onClick={() => {
                  addedSeq.current += 1
                  const id = addedSeq.current
                  setAdded((current) => [...current, { id, kind: countOf("mantencion") < OT_ITEM_MAX_PER_KIND ? "mantencion" : "anexo", description: "" }])
                }}
              >
                Agregar ítem de taller
              </Button>
            </div>
          </div>
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel="Guardar marcas" disabled={nothingToSend} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
