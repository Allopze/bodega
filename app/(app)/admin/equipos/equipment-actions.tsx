"use client"

import { useState } from "react"
import { PencilSimple, Plus } from "@phosphor-icons/react"
import { useCatalogSheet } from "@/components/admin/use-catalog-sheet"
import { Button } from "@/components/ui/button"
import { toggleServiceEquipmentActive } from "./actions"
import type { EquipmentKindOption } from "./catalog-contract"
import { EquipmentForm, type EquipmentForEdit } from "./equipment-form"

export function EquipmentActions({ worksites, kindOptions }: {
  worksites: { id: string; name: string }[]
  kindOptions: EquipmentKindOption[]
}) {
  const [formOpen, setFormOpen] = useState(false)

  return (
    <>
      <Button size="sm" onClick={() => setFormOpen(true)}>
        <Plus size={14} />Nuevo equipo
      </Button>
      <EquipmentForm
        key="nuevo"
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editEquipment={null}
        worksites={worksites}
        kindOptions={kindOptions}
      />
    </>
  )
}

/** Acciones de la ficha: editar y dar de baja o reactivar, las mismas de la lista. */
export function EquipmentDetailActions({ equipment, worksites, kindOptions }: {
  equipment: EquipmentForEdit
  worksites: { id: string; name: string }[]
  kindOptions: EquipmentKindOption[]
}) {
  const { sheetOpen, openEdit, closeSheet, toggleAction, togglePending } =
    useCatalogSheet<EquipmentForEdit>(toggleServiceEquipmentActive)

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => openEdit(equipment)}>
        <PencilSimple size={14} />Editar equipo
      </Button>
      <form action={toggleAction}>
        <input type="hidden" name="id" value={equipment.id} />
        <input type="hidden" name="activate" value={String(!equipment.isActive)} />
        <Button size="sm" variant={equipment.isActive ? "ghost-danger" : "secondary"} type="submit" disabled={togglePending}>
          {equipment.isActive ? "Dar de baja" : "Reactivar"}
        </Button>
      </form>
      <EquipmentForm
        key={equipment.id}
        open={sheetOpen}
        onClose={closeSheet}
        editEquipment={equipment}
        worksites={worksites}
        kindOptions={kindOptions}
      />
    </>
  )
}
