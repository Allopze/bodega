"use client"

import * as React from "react"
import { Plus } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { EquipmentTypeForm } from "./equipment-type-form"

export function EquipmentTypeActions() {
  const [formOpen, setFormOpen] = React.useState(false)

  return (
    <>
      <Button size="sm" onClick={() => setFormOpen(true)}>
        <Plus size={15} />Nuevo tipo
      </Button>

      <EquipmentTypeForm
        key="nuevo"
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editRow={null}
      />
    </>
  )
}
