"use client"

import * as React from "react"

// ─── Search contexts ────────────────────────────────────────────────
// SelectSearchableContext: shared between Trigger and Content when a
// <Select searchable> is used.  The Trigger renders the search input;
// the Content reads the query to filter items.
export const SelectSearchableContext = React.createContext<{
  query:   string
  setQuery: React.Dispatch<React.SetStateAction<string>>
  open:    boolean
} | null>(null)

// SelectA11yContext: `Field` clona su hijo único con aria-labelledby,
// aria-describedby y aria-invalid, pero el hijo es la raíz de Radix, que no
// renderiza DOM: esos props se perdían y el error del campo nunca llegaba al
// trigger (TIUX-25). La raíz los toma y los entrega aquí a `SelectTrigger`.
export interface SelectA11y {
  "aria-labelledby"?: string
  "aria-describedby"?: string
  "aria-invalid"?: React.AriaAttributes["aria-invalid"]
}
export const SelectA11yContext = React.createContext<SelectA11y | null>(null)

// SelectFilterContext: always provided by SelectContent so that
// SelectItem can filter itself.  When searchable, the value comes from
// the Trigger's input; otherwise from the Content's own search bar.
export const SelectFilterContext = React.createContext("")

// SelectInitialLabelContext: el texto de la opción elegida mientras React no toma la página. Radix lo copia desde la opción ya
// montada, así que en el HTML del servidor el trigger venía vacío: medía 52 px y, al completarse, empujaba lo que tenía al lado
// (2026-12-28: 175 selectores en 85 pantallas; en Equipos de Mantención «Más filtros» se corría 619 px).
export const SelectInitialLabelContext = React.createContext<React.ReactNode>(undefined)

/** El contenido de la opción con ese valor. Las opciones envueltas en un componente propio (`<Opciones />`) no se ven desde aquí. */
export function findOptionContent(node: React.ReactNode, value: string): React.ReactNode {
  let found: React.ReactNode
  React.Children.forEach(node, (child) => {
    if (found !== undefined || !React.isValidElement(child)) return
    const props = child.props as { value?: unknown; children?: React.ReactNode }
    found = props.value === value ? props.children : findOptionContent(props.children, value)
  })
  return found
}

export function getNodeText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(getNodeText).join("")
  if (React.isValidElement(node)) {
    return getNodeText((node.props as { children?: React.ReactNode }).children)
  }
  return ""
}
