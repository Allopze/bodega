/**
 * Equipos del filtro «Equipo» del Panel y del Historial, dentro del alcance de quien mira, y el equipo pedido en la URL.
 */
import { and, asc, eq } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles } from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { equipmentScope, type MantViewer } from "../access"
import { equipmentText } from "./common"

export interface PanelEquipment {
  id: string
  code: string | null
  plate: string
  worksiteId: string
  label: string
}

function toPanelEquipment(row: { id: string; code: string | null; plate: string; worksiteId: string }): PanelEquipment {
  return { ...row, label: equipmentText(row.code, row.plate, "") }
}

/** Equipos activos dentro del alcance (y de la faena elegida): las opciones del filtro «Equipo». */
export async function loadPanelEquipment(viewer: MantViewer, worksiteId: string | undefined): Promise<PanelEquipment[]> {
  const rows = await db.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, worksiteId: fuelVehicles.worksiteId })
    .from(fuelVehicles)
    .where(and(eq(fuelVehicles.isActive, true), worksiteScopeSqlFor(equipmentScope(viewer), fuelVehicles.worksiteId, worksiteId)))
    .orderBy(asc(fuelVehicles.code), asc(fuelVehicles.plate))
  return rows.map(toPanelEquipment)
}

/**
 * El equipo pedido en la URL, sólo si cae dentro del alcance (y de la faena elegida). Uno inventado o de una
 * faena que no se ve devuelve `null` y el Panel lo ignora, igual que con `?faena=`.
 */
export async function resolvePanelEquipment(viewer: MantViewer, worksiteId: string | undefined, vehicleId: string | undefined): Promise<PanelEquipment | null> {
  if (!vehicleId) return null
  const [row] = await db.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, worksiteId: fuelVehicles.worksiteId })
    .from(fuelVehicles)
    .where(and(eq(fuelVehicles.id, vehicleId), worksiteScopeSqlFor(equipmentScope(viewer), fuelVehicles.worksiteId, worksiteId)))
    .limit(1)
  return row ? toPanelEquipment(row) : null
}

/**
 * El equipo pedido, validado contra el alcance de QUIEN MIRA y no contra la faena elegida (UI-PAN-19 y UI-HIS-16). Un
 * equipo que trabajó en la faena elegida y hoy está en otra se devuelve con su faena actual (`currentWorksiteId`), para
 * que la vista lo diga sin descartarlo en silencio. Uno fuera del alcance, o inexistente, devuelve `null`, igual que
 * `resolvePanelEquipment`, que se conserva para quien sí filtra por faena.
 */
export async function resolvePanelEquipmentInScope(
  viewer: MantViewer,
  vehicleId: string | undefined,
): Promise<(PanelEquipment & { currentWorksiteId: string }) | null> {
  if (!vehicleId) return null
  const [row] = await db.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, worksiteId: fuelVehicles.worksiteId })
    .from(fuelVehicles)
    .where(and(eq(fuelVehicles.id, vehicleId), worksiteScopeSqlFor(equipmentScope(viewer), fuelVehicles.worksiteId)))
    .limit(1)
  return row ? { ...toPanelEquipment(row), currentWorksiteId: row.worksiteId } : null
}
