"use client"

import { useState } from "react"
import { NotePencil } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { ChoiceChips } from "@/components/ui/choice-chips"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { DatePicker } from "@/components/ui/date-picker"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import type { ChecklistItem, FieldKind, StatusValue } from "@/lib/sst/types"
import { requiresObservation } from "@/lib/sst/compliance"
import { BRM_KINDS, statusOptionsForKind } from "@/lib/sst/status-options"
import { cn } from "@/lib/utils"
import type { ItemResponse } from "./checklist-section"

/** El tono de la opción elegida es el mismo que ya declara la escala en `lib/sst/status-options.ts`. */
const STATUS_TONE = { positive: "positive", negative: "negative", neutral: "neutral" } as const

export function ItemField({
  item,
  resp,
  readOnly,
  onChange,
}: {
  item: ChecklistItem
  resp: ItemResponse
  readOnly: boolean
  onChange: (patch: Partial<ItemResponse>) => void
}) {
  const kind: FieldKind = item.kind
  const [notesOpen, setNotesOpen] = useState(false)
  const [noteDraft, setNoteDraft] = useState(resp.observacion)
  const hasObservation = Boolean(resp.observacion.trim())
  // Regular / Malo / No cumple exigen justificarse por escrito. El submit lo
  // rechaza igual (assertNonConformingItemsHaveObservation); esto lo avisa antes.
  const observacionPendiente = requiresObservation(resp.estado) && !hasObservation
  // "Malo" de la escala B/R/M se persiste como no_cumple, así que también pide
  // acción correctiva.
  const needsCorrectiveAction = [
    "cumple_nocumple_obs", "cumple_nocumple_na_obs", "bueno_malo_obs",
    "si_no_na_obs", "cumple_parcial_nocumple_na_obs", ...BRM_KINDS,
  ].includes(item.kind) && resp.estado === "no_cumple"

  function setEstado(estado: StatusValue) {
    onChange({ estado: resp.estado === estado ? null : estado })
  }

  function handleNoteOpenChange(open: boolean) {
    setNotesOpen(open)
    if (open) setNoteDraft(resp.observacion)
  }

  function saveNote() {
    onChange({ observacion: noteDraft.trim() })
    setNotesOpen(false)
  }

  function removeNote() {
    setNoteDraft("")
    onChange({ observacion: "" })
    setNotesOpen(false)
  }

  const renderStatusButtons = () => {
    // El mapa vive en `lib/sst/status-options.ts`: el motor de Inspecciones
    // necesita las mismas opciones y las reimplementaba incompleto.
    const pairs = statusOptionsForKind(kind)

    return (
      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <ChoiceCardGroup<Exclude<StatusValue, null>>
            variant="compact"
            label={item.label}
            options={pairs.flatMap((p) => p.value === null ? [] : [{ value: p.value, title: p.label, tone: STATUS_TONE[p.variant] }])}
            value={resp.estado}
            onChange={(next) => setEstado(next)}
            disabled={readOnly}
            aria-describedby={observacionPendiente ? `${item.id}-obs-required` : undefined}
          />
          {!readOnly && resp.estado !== null && (
            <Button type="button" size="sm" variant="ghost" className="w-fit" onClick={() => setEstado(resp.estado!)}>Quitar respuesta</Button>
          )}
          {!readOnly && (
            <Dialog open={notesOpen} onOpenChange={handleNoteOpenChange}>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant={hasObservation ? "secondary" : "ghost"}
                  className={cn(
                    "w-fit",
                    hasObservation && "border-(--color-primary-line) bg-(--color-primary-tint) text-(--color-primary-ink)",
                    !hasObservation && observacionPendiente && "text-(--color-danger-ink)",
                  )}
                  aria-describedby={observacionPendiente ? `${item.id}-obs-required` : undefined}
                >
                  <NotePencil size={14} weight="bold" aria-hidden="true" />
                  {hasObservation ? "Editar nota" : observacionPendiente ? "Nota requerida" : "Agregar nota"}
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                  <DialogTitle>{hasObservation ? "Editar nota" : "Agregar nota"}</DialogTitle>
                  <DialogDescription>
                    Registra una observación breve para este punto de la evaluación.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="rounded-(--radius-lg) border border-(--color-border) bg-(--color-surface-2) px-3 py-2">
                    <p className="text-eyebrow">Ítem</p>
                    <p className="mt-1 text-sm font-medium leading-5 text-(--color-text)">{item.label}</p>
                  </div>
                  <div className="grid gap-1.5">
                    <label htmlFor={`${item.id}-observacion`} className="text-eyebrow">
                      Observación
                    </label>
                    <Textarea
                      id={`${item.id}-observacion`}
                      autoFocus
                      placeholder="Agrega una nota breve..."
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      rows={5}
                      className="min-h-32 text-sm"
                      maxLength={500}
                    />
                    <p className="text-right text-2xs text-text-subtle">{noteDraft.length}/500</p>
                  </div>
                </div>
                <DialogFooter className="flex-col-reverse sm:flex-row sm:items-center sm:justify-between">
                  {hasObservation ? (
                    <Button type="button" variant="ghost" onClick={removeNote} className="sm:mr-auto">
                      Quitar nota
                    </Button>
                  ) : (
                    <span />
                  )}
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <Button type="button" variant="secondary" onClick={() => setNotesOpen(false)}>
                      Cancelar
                    </Button>
                    <Button type="button" onClick={saveNote}>
                      Guardar nota
                    </Button>
                  </div>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>
        {hasObservation && (
          <p className="rounded-(--radius) border border-(--color-border) bg-(--color-surface-2) px-2.5 py-1.5 text-left text-xs leading-5 text-(--color-text-muted)">
            {resp.observacion}
          </p>
        )}
        {observacionPendiente && (
          <p id={`${item.id}-obs-required`} className="text-right text-xs leading-5 text-(--color-danger)">
            Deja una observación: este ítem no quedó conforme.
          </p>
        )}
        {needsCorrectiveAction && (
          <div className="grid gap-1.5 rounded-(--radius-lg) border border-(--color-danger-line) bg-(--color-danger-tint) p-3">
            <label htmlFor={`${item.id}-accion-correctiva`} className="text-eyebrow text-(--color-danger-ink)">
              Acción correctiva requerida
            </label>
            <Textarea
              id={`${item.id}-accion-correctiva`}
              placeholder="Define responsable, acción y plazo..."
              value={resp.accionCorrectiva}
              onChange={(e) => onChange({ accionCorrectiva: e.target.value })}
              disabled={readOnly}
              rows={2}
              className="min-h-16 bg-(--color-surface) text-xs"
              maxLength={500}
            />
          </div>
        )}
      </div>
    )
  }

  if ([
    "cumple_nocumple_obs", "cumple_nocumple_na_obs", "entregado_obs", "apto_obs", "si_no_obs",
    "bueno_malo_obs", "si_no_na_obs", "cumple_parcial_nocumple_na_obs", ...BRM_KINDS,
  ].includes(kind)) {
    return renderStatusButtons()
  }

  if (kind === "text") {
    return (
      <Input
        placeholder={item.placeholder ?? "Ingresa texto…"}
        value={resp.observacion}
        onChange={(e) => onChange({ observacion: e.target.value })}
        disabled={readOnly}
        maxLength={500}
      />
    )
  }

  // Relato largo (p. ej. la descripción de la Observación Planeada, Anexo 7).
  // maxLength 2000: mismo tope que el resto de las observaciones del dominio.
  if (kind === "textarea") {
    return (
      <Textarea
        rows={6}
        placeholder={item.placeholder ?? "Ingresa texto…"}
        value={resp.observacion}
        onChange={(e) => onChange({ observacion: e.target.value })}
        disabled={readOnly}
        maxLength={2000}
      />
    )
  }

  if (kind === "date") {
    return (
      <DatePicker
        value={resp.observacion}
        onChange={(iso) => onChange({ observacion: iso })}
        disabled={readOnly}
      />
    )
  }

  if (kind === "select" && item.options) {
    return (
      <Select
        value={resp.observacion}
        onValueChange={(val) => onChange({ observacion: val })}
        disabled={readOnly}
      >
        <SelectTrigger>
          <SelectValue placeholder="Selecciona…" />
        </SelectTrigger>
        <SelectContent>
          {item.options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  if (kind === "multiselect" && item.options) {
    const selected = resp.observacion ? resp.observacion.split(",") : []
    return (
      <ChoiceChips
        aria-label={item.label}
        options={item.options.map((opt) => ({ value: opt.value, label: opt.label }))}
        value={selected}
        onChange={(next) => onChange({ observacion: next.join(",") })}
        disabled={readOnly}
      />
    )
  }

  if (kind === "readonly") {
    return (
      <p className="text-sm text-[var(--color-text-subtle)]">{item.label}</p>
    )
  }

  if (kind === "signature") {
    return (
      <div className="h-16 rounded-(--radius) border-2 border-dashed border-(--color-border) flex items-center justify-center">
        <span className="text-xs text-text-subtle">Firma manual en acta impresa</span>
      </div>
    )
  }

  return null
}
