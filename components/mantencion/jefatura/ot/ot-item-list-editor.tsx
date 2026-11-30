"use client"

import * as React from "react"
import { Plus, X } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { OT_ITEM_MAX_PER_KIND } from "@/lib/mantencion/work-order-states"

/** Claves de las líneas en estado: `next` es el próximo número libre, para que una clave no se reutilice. */
interface LineKeys { keys: number[]; next: number }

/** Ajusta las claves a `count` líneas, sin mutar: quita las que sobran y agrega las que faltan con números nuevos. */
function fitLineKeys(state: LineKeys, count: number): LineKeys {
  if (state.keys.length === count) return state
  const keys = state.keys.slice(0, count)
  let next = state.next
  while (keys.length < count) {
    keys.push(next)
    next += 1
  }
  return { keys, next }
}

/**
 * Una clave por línea, estable mientras la línea exista: al quitar una del medio, React no reutiliza el campo de la
 * línea vecina (UI-OT-23). Las claves viven en estado; el render sólo lee una versión ajustada al número de líneas
 * (función pura), y las acciones guardan esa versión ajustada antes de agregar o quitar. Sin refs durante el render.
 */
function useLineKeys(count: number) {
  const [state, setState] = React.useState<LineKeys>({ keys: [], next: 1 })
  return {
    keys: fitLineKeys(state, count).keys,
    add: () => setState((current) => {
      const fitted = fitLineKeys(current, count)
      return { keys: [...fitted.keys, fitted.next], next: fitted.next + 1 }
    }),
    forget: (index: number) => setState((current) => {
      const fitted = fitLineKeys(current, count)
      return { keys: fitted.keys.filter((_, i) => i !== index), next: fitted.next }
    }),
  }
}

/**
 * Lista numerada de hasta 12 líneas, como las del talonario («TRABAJOS ANEXOS» y
 * «REGISTRO DE MANTENCIONES SOLICITADAS»). Controlada: quien la usa guarda el
 * arreglo y descarta las líneas vacías al enviar.
 *
 * Enter en una línea agrega otra y lleva el foco a ella, en vez de enviar la orden sin terminar (UI-OT-5). Al quitar
 * una línea, el foco va a la vecina (UI-OT-23).
 */
export function OtItemListEditor({
  idPrefix,
  legend,
  helper,
  placeholder,
  items,
  onChange,
  error,
  disabled,
}: {
  idPrefix: string
  legend: string
  helper?: string
  placeholder: string
  items: string[]
  onChange: (next: string[]) => void
  error?: string
  disabled?: boolean
}) {
  const atMax = items.length >= OT_ITEM_MAX_PER_KIND
  const lines = useLineKeys(items.length)
  // El foco de una línea nueva o de la vecina se aplica después de pintar, cuando el campo ya existe.
  const [focusIndex, setFocusIndex] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (focusIndex === null) return
    document.getElementById(`${idPrefix}-${focusIndex}`)?.focus()
    setFocusIndex(null)
  }, [focusIndex, idPrefix])

  function addLine() {
    lines.add()
    onChange([...items, ""])
    setFocusIndex(items.length)
  }

  function removeLine(index: number) {
    lines.forget(index)
    onChange(items.filter((_, i) => i !== index))
    // Al quitar una línea del medio, el foco pasa a la que ocupa su lugar; al quitar la última, al botón «Agregar línea».
    if (index < items.length - 1) setFocusIndex(index)
    else document.getElementById(`${idPrefix}-add`)?.focus()
  }

  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">{legend}</legend>
      {helper && <p className="-mt-1 text-xs text-[var(--color-text-subtle)]">{helper}</p>}
      {items.length > 0 && (
        <ol className="flex flex-col gap-2">
          {items.map((item, index) => (
            <li key={lines.keys[index]} className="flex items-center gap-2">
              <span aria-hidden className="w-5 shrink-0 text-right font-mono text-xs tabular-nums text-[var(--color-text-muted)]">{index + 1}</span>
              <Input
                id={`${idPrefix}-${index}`}
                aria-label={`${legend}, línea ${index + 1}`}
                value={item}
                maxLength={300}
                placeholder={placeholder}
                onChange={(event) => onChange(items.map((current, i) => (i === index ? event.target.value : current)))}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
                  // Enter agrega la línea siguiente: no envía el formulario con la orden a medias (UI-OT-5).
                  event.preventDefault()
                  if (!atMax) addLine()
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Quitar la línea ${index + 1} de ${legend}`}
                onClick={() => removeLine(index)}
              >
                <X size={14} aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex items-center justify-between gap-3">
        <Button id={`${idPrefix}-add`} type="button" variant="secondary" size="sm" disabled={atMax} onClick={addLine}>
          <Plus size={14} className="mr-1.5" aria-hidden />
          Agregar línea
        </Button>
        <span className="font-mono text-xs tabular-nums text-[var(--color-text-muted)]" aria-live="polite">
          {items.length}/{OT_ITEM_MAX_PER_KIND}
        </span>
      </div>
      {error && <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
    </fieldset>
  )
}
