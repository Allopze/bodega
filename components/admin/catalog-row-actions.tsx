"use client"

import * as React from "react"
import { PencilSimple, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { RowActions, type RowAction } from "@/components/ui/row-actions"

interface CatalogRowActionsProps {
  id: string
  isActive: boolean
  /** Entity description used in aria-labels, e.g. "faena Norte" or "trabajador Juan Pérez". */
  label: string
  onEdit: () => void
  toggleAction: (formData: FormData) => void
  editDisabled?: boolean
  editPending?: boolean
  onDeactivateRequest?: () => void
  /**
   * Cuando se provee, el toggle en AMBAS direcciones abre confirmación en vez
   * de reactivar con un solo clic — para catálogos donde incluso reactivar
   * exige un paso explícito (ej. flota: exige motivo de vuelta a `fuel_vehicle`).
   * Reemplaza tanto `onDeactivateRequest` como el envío directo del form.
   */
  onToggleRequest?: (id: string, activate: boolean) => void
  togglePending?: boolean
}

/**
 * Las acciones de una fila de catálogo: un solo «⋯» con «Editar» y «Activar» o
 * «Desactivar», en texto (TB4, `RowActions`). Antes eran un lápiz y un
 * interruptor sin rótulo, que además dejaban la celda con dos objetivos de
 * toque y el «Activo» pegado al lápiz.
 *
 * El llamador conserva su contenedor (celda de escritorio o tarjeta móvil).
 * El interruptor de un solo clic ya no es un `<form>` dentro de la celda: el
 * ítem del menú arma el `FormData` y llama a `toggleAction` dentro de una
 * transición, que es como React despacha un `useActionState` fuera de un form.
 */
export function CatalogRowActions({
  id, isActive, label, onEdit, toggleAction, editDisabled = false, editPending = false,
  onDeactivateRequest, onToggleRequest, togglePending = false,
}: CatalogRowActionsProps) {
  const [submitting, startTransition] = React.useTransition()

  function submitToggle() {
    const formData = new FormData()
    formData.set("id", id)
    formData.set("activate", String(!isActive))
    startTransition(() => { toggleAction(formData) })
  }

  // En el menú no hay un lápiz que gire: mientras carga el formulario de edición, el «⋯» de esa fila late.
  const actions: RowAction[] = [
    { label: "Editar", icon: <PencilSimple size={15} aria-hidden />, disabled: editDisabled || editPending, onSelect: onEdit },
    {
      label: isActive ? "Desactivar" : "Activar",
      icon: isActive ? <ToggleLeft size={15} aria-hidden /> : <ToggleRight size={15} aria-hidden />,
      disabled: togglePending || submitting,
      onSelect: onToggleRequest
        ? () => onToggleRequest(id, !isActive)
        : isActive && onDeactivateRequest
          ? onDeactivateRequest
          : submitToggle,
    },
  ]

  return (
    <RowActions
      label={label}
      actions={actions}
      className={editPending ? "animate-pulse motion-reduce:animate-none" : undefined}
    />
  )
}
