"use client"

import * as React from "react"
import type { EquipmentDrawing } from "@/lib/fleet/equipment-drawing"
import { loadEquipmentDrawing, type EquipmentDrawingKey } from "@/lib/fleet/equipment-drawings"

/** Las medidas del dibujo de un equipo elegido en el navegador (el formulario de la orden). `null` mientras llegan o si no hay dibujo. */
export function useEquipmentDrawing(key: EquipmentDrawingKey | null): EquipmentDrawing | null {
  const [loaded, setLoaded] = React.useState<{ key: EquipmentDrawingKey; drawing: EquipmentDrawing } | null>(null)
  React.useEffect(() => {
    if (!key) return
    let current = true
    // Sin el dibujo quedan los botones de las partes: no hay nada que avisar.
    loadEquipmentDrawing(key).then((drawing) => { if (current) setLoaded({ key, drawing }) }, () => {})
    return () => { current = false }
  }, [key])
  return loaded && loaded.key === key ? loaded.drawing : null
}
