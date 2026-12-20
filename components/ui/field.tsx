import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { cn } from "@/lib/utils"

/* ── Label ───────────────────────────────────────────────────────────────── */
const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> & { required?: boolean }
>(({ className, required, children, ...props }, ref) => (
  <LabelPrimitive.Root
    ref={ref}
    className={cn(
      "block text-sm font-medium text-[var(--color-text)]",
      "leading-tight mb-1.5",
      className,
    )}
    {...props}
  >
    {children}
    {required && (
      <span className="ml-0.5 text-[var(--color-danger)]" aria-hidden>*</span>
    )}
  </LabelPrimitive.Root>
))
Label.displayName = "Label"

/* ── Field ───────────────────────────────────────────────────────────────── */
// Composes Label (always above) + helper text + error message per the design laws.
interface FieldProps {
  label:       string
  htmlFor?:    string
  required?:   boolean
  helper?:     string
  hint?:       string
  error?:      string
  className?:  string
  children:    React.ReactNode
}

function Field({ label, htmlFor, required, helper, hint, error, className, children }: FieldProps) {
  const helperText = helper || hint
  // Sin `htmlFor`, un Field con ayuda o error caía al layout con <div> y el
  // label no se asociaba a nada: el control quedaba sin nombre accesible, y un
  // error por campo se lo quitaba a un control que antes lo tenía. Si el hijo es
  // un control único, se le enlazan label y descripción con ids propios. Si el
  // control ya declara su nombre (`aria-label`/`aria-labelledby`) se respeta y
  // sólo se le suma la descripción: pisarlo cambiaba el nombre con que se lo
  // localiza (el acta de cierre de inspecciones).
  const generatedId = React.useId()
  const linkSingleControl = !htmlFor && Boolean(error || helperText) && isSingleControl(children)
  const idBase = htmlFor ?? (linkSingleControl ? generatedId : undefined)
  // Ayuda y error se ven a la vez (la ayuda no se esconde cuando hay error: la
  // persona la necesita justo para corregirlo), así que el control los
  // describe a los dos: primero la ayuda y luego el error, como se leen.
  const helperId = idBase && helperText ? `${idBase}-helper` : undefined
  const errorId = idBase && error ? `${idBase}-error` : undefined
  const descriptionIds = [helperId, errorId].filter(Boolean).join(" ") || undefined
  const labelId = htmlFor
    ? `${htmlFor}-label`
    : linkSingleControl && !controlHasOwnName(children) ? `${generatedId}-label` : undefined
  const content = labelId || descriptionIds
    ? addLabelAndDescriptionToSingleControl(children, labelId, descriptionIds, !!error)
    : children

  // Sin `htmlFor` ni mensajes de error/ayuda, y con UN solo control, el label
  // envuelve al control: asociación implícita como `<label>` nativo. Antes los
  // workbenches reimplementaban este patrón a mano (Field local); centralizarlo
  // devuelve el nombre accesible a ~400 usos de Field sin ids explícitos.
  if (!htmlFor && !(error || helperText)) {
    const childArray = React.Children.toArray(children)
    if (childArray.length === 1 && wrapsASingleControl(childArray[0])) {
      return (
        <label className={cn("flex flex-col gap-0", className)}>
          <Label required={required}>{label}</Label>
          {children}
        </label>
      )
    }
  }

  return (
    <div className={cn("flex flex-col gap-0", className)}>
      <Label htmlFor={htmlFor} required={required} id={labelId}>
        {label}
      </Label>
      {content}
      {helperText && (
        <p id={helperId} className="mt-1.5 text-xs text-[var(--color-text-subtle)] leading-tight">
          {helperText}
        </p>
      )}
      {error && (
        // `data-field-error`: aparece con un fundido (`@starting-style` en `globals.css`, DESIGN.md § Motion).
        <p id={errorId} data-field-error="" className={cn("text-xs text-[var(--color-danger)] leading-tight", helperText ? "mt-1" : "mt-1.5")} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** Intrínsecos que un `<label>` puede rotular por envolverlos. */
const LABELABLE_TAGS = new Set(["input", "select", "textarea", "button", "meter", "output", "progress"])

/**
 * Un `<label>` que envuelve contenido rotula al **primer** control labelable que
 * encuentre, y su nombre pasa a ser todo el texto del label. Cuando el hijo
 * único es un contenedor con varios controles eso produce un nombre falso: en
 * `/recepcion/nueva` la tarjeta "Recepción en oficina" se llamaba "Tipo de
 * recepción Recepción en faena Pendiente Disponible una vez registrada la
 * llegada a oficina" —la etiqueta del grupo más el texto de la OTRA tarjeta—,
 * y ningún locator por rol podía alcanzarla.
 *
 * Un componente (Input, Select, Textarea…) sí rinde un control único y se
 * envuelve como antes. Un intrínseco que no es labelable —`div`, `span`,
 * `fieldset`…— es un contenedor: se cae al layout con `<div>`, donde el label
 * no se asocia a nada y cada control conserva su propio nombre.
 */
function controlHasOwnName(children: React.ReactNode): boolean {
  const [child] = React.Children.toArray(children)
  if (!React.isValidElement<Record<string, unknown>>(child)) return false
  return typeof child.props["aria-label"] === "string" || typeof child.props["aria-labelledby"] === "string"
}

function isSingleControl(children: React.ReactNode): boolean {
  const childArray = React.Children.toArray(children)
  return childArray.length === 1 && wrapsASingleControl(childArray[0])
}

function wrapsASingleControl(child: React.ReactNode): boolean {
  if (!React.isValidElement(child)) return false
  return typeof child.type === "string" ? LABELABLE_TAGS.has(child.type) : true
}

function addLabelAndDescriptionToSingleControl(
  children: React.ReactNode,
  labelId: string | undefined,
  descriptionIds: string | undefined,
  hasError: boolean,
) {
  if (!labelId && !descriptionIds) return children

  const childArray = React.Children.toArray(children)
  if (childArray.length !== 1 || !React.isValidElement<Record<string, unknown>>(childArray[0])) {
    return children
  }

  const child = childArray[0]
  const patch: Record<string, unknown> = {}

  if (labelId) {
    const existing = typeof child.props["aria-labelledby"] === "string" ? child.props["aria-labelledby"] : ""
    patch["aria-labelledby"] = cn(existing, labelId)
  }

  if (descriptionIds) {
    const existing = typeof child.props["aria-describedby"] === "string" ? child.props["aria-describedby"] : ""
    patch["aria-describedby"] = [existing, descriptionIds].filter(Boolean).join(" ")
    patch["aria-invalid"] = hasError || child.props["aria-invalid"]
  }

  return React.cloneElement(child, patch)
}

/* ── FieldGroup ───────────────────────────────────────────────────────────── */
// Wraps multiple fields with consistent gap-4 vertical rhythm.
function FieldGroup({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {children}
    </div>
  )
}

export { Label, Field, FieldGroup }
