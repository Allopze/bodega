"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Sliders } from "@phosphor-icons/react"
import { toast } from "@/lib/toast"
import { Tooltip } from "@/components/ui/tooltip"
import { setPdtpActivityOverrideFormAction } from "./actions"
import { MONTH_LABELS } from "@/lib/utils"

type Props = {
  programId: string
  activityId: string
  activityN: number
  activityName: string
  worksiteId: string
  year: number
  defaultMonth: number
  defaultWeek: number
  /** Cantidad override actual (si existe) — para pre-rellenar. */
  currentOverride?: number
  /** Cantidad del plan global del catálogo — referencia para el usuario. */
  globalQuantity?: number
  hoja: string
}

/**
 * Modal para fijar la cantidad planeada por (actividad, faena, mes, semana).
 * Envía un form al action `setPdtpActivityOverrideFormAction`. Si la
 * cantidad es 0 y ya hay un override, se interpreta como "borrar override"
 * y se vuelve a la meta general.
 */
export function PdtpOverrideForm(props: Props) {
  const { programId, activityId, activityN, activityName, worksiteId, year, defaultMonth, defaultWeek, currentOverride, globalQuantity, hoja } = props
  const initial = currentOverride ?? 0
  const [open, setOpen] = React.useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* El disparador va dentro: `Tooltip` no reenvía props ni ref y se tragaba el clic. */}
      <Tooltip side="top" content="Fijar meta por faena">
        <DialogTrigger asChild>
          <Button
            type="button"
            size="icon-mobile"
            variant="ghost"
            aria-label={`Fijar meta por faena de la actividad N°${activityN}`}
          >
            <Sliders size={14} />
          </Button>
        </DialogTrigger>
      </Tooltip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Meta por faena · N°{activityN}</DialogTitle>
          <DialogDescription>
            {activityName}
            {globalQuantity !== undefined && (
              <>
                {" · "}Meta general del programa: <span className="font-mono">{globalQuantity}</span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          action={async (fd) => {
            // Fire-and-forget cerraba el diálogo aunque la llamada fallara a
            // nivel de red: el usuario veía "guardado" y no se guardó nada.
            // Los errores de validación viajan por redirect + overrideError.
            try {
              await setPdtpActivityOverrideFormAction(fd)
              setOpen(false)
            } catch {
              toast.error("No se pudo guardar la meta por faena. Revisa la conexión e inténtalo de nuevo.")
            }
          }}
          className="space-y-3"
        >
          <input type="hidden" name="programId" value={programId} />
          <input type="hidden" name="activityId" value={activityId} />
          <input type="hidden" name="worksiteId" value={worksiteId} />
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="hoja" value={hoja} />
          <input type="hidden" name="faena" value={worksiteId} />

          <div className="grid grid-cols-3 gap-3">
            <Field label="Mes" htmlFor="ovr-month">
              <Select name="month" defaultValue={String(defaultMonth)}>
                <SelectTrigger id="ovr-month" className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTH_LABELS.map((label, index) => (
                    <SelectItem key={label} value={String(index + 1)}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Semana" htmlFor="ovr-week">
              <Select name="week" defaultValue={String(defaultWeek)}>
                <SelectTrigger id="ovr-week" className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4].map((week) => (
                    <SelectItem key={week} value={String(week)}>{week}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Cantidad" htmlFor="ovr-qty">
              <Input
                id="ovr-qty"
                name="plannedQuantity"
                type="number"
                min="0"
                step="0.25"
                defaultValue={initial}
                aria-label="Cantidad"
              />
            </Field>
          </div>
          <p className="text-2xs text-[var(--color-text-subtle)]">
            Con 0 la faena vuelve a la meta general.
          </p>
          <Field label="Motivo de la excepción" htmlFor="ovr-reason">
            <Textarea
              id="ovr-reason"
              name="reason"
              required
              minLength={10}
              maxLength={1000}
              rows={3}
              placeholder="Explica por qué esta faena necesita una meta diferente"
              aria-label="Motivo de la excepción"
              className="min-h-0"
            />
          </Field>
          <DialogFooter>
            {currentOverride !== undefined && currentOverride > 0 && (
              <Button type="submit" size="sm" variant="ghost" name="mode" value="delete">
                Quitar la meta propia
              </Button>
            )}
            <Button type="submit" size="sm" name="mode" value="set">
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
