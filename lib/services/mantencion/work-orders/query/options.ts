import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/db"
import { fuelEquipmentTypes, fuelVehicles, mantBrands, mantEquipmentProfiles, worksites } from "@/db/schema"
import { equipmentDrawingKey, isTrackedEquipment, type EquipmentDrawingKey } from "@/lib/fleet/equipment-drawings"
import { type MantViewer } from "../../access"
import { isOwnWorkshopOffered, listMantCatalogs, listOwnWorkshops } from "../../catalogs"
import { unitFromMeter } from "../../fleet"
import { effectiveMeterSql } from "../../unit-sql"
import { workOrderVisibility } from "../access"
import { findAssignableMechanics, findWorksiteMechanics, listAssignableMechanicsWithWorksites, type AssignableMechanicOption, type WorksiteMechanic } from "../mechanics"
import type { WorkOrderEntryCatalogs } from "../types"

export interface WorkOrderFilterOptions {
  worksites: Array<{ id: string; name: string }>
  mechanics: Array<{ id: string; name: string }>
}

export async function loadWorkOrderFilterOptions(viewer: MantViewer): Promise<WorkOrderFilterOptions> {
  const visibility = workOrderVisibility(viewer)
  const [places, mechanics] = await Promise.all([
    db.select({ id: worksites.id, name: worksites.name }).from(worksites)
      .where(and(
        eq(worksites.isActive, true),
        visibility.kind === "all" ? undefined : inArray(worksites.id, visibility.worksiteIds.length ? visibility.worksiteIds : ["__none__"]),
      ))
      .orderBy(asc(worksites.name)),
    findAssignableMechanics(db),
  ])
  return { worksites: places, mechanics }
}

/**
 * Faenas activas para elegir la «Faena de ejecución» de una OT. No se recorta por alcance: el taller
 * de otra faena puede atender equipos ajenos, y la faena de imputación sigue siendo la del equipo.
 */
export async function listExecutionWorksiteOptions(): Promise<Array<{ id: string; name: string }>> {
  return db.select({ id: worksites.id, name: worksites.name }).from(worksites).where(eq(worksites.isActive, true)).orderBy(asc(worksites.name))
}

/**
 * Equipos del alcance de quien mira (un rol global o `view_all`, todos; si no, los de sus faenas).
 * Sirve al selector del alta y al filtro «Equipo» de la lista, también para roles de sólo lectura:
 * que pueda CREAR sobre ese equipo lo valida `createWorkOrder`, no esta lectura.
 */
export interface WorkOrderEquipmentOption {
  id: string
  code: string
  plate: string
  typeName: string
  worksiteId: string
  worksiteName: string
  unit: "km" | "h"
  /** El dibujo de este modelo, para señalar en él la parte que falla; `null` si no hay. */
  drawingKey: EquipmentDrawingKey | null
  /** Tiene orugas: la parte se llama «Orugas» y no «Neumáticos». */
  tracked: boolean
}

/**
 * Equipos a los que se les puede pedir una OT, dentro del alcance de quien pregunta. Con `vehicleId` el filtro va en
 * SQL: la ficha de un equipo lee uno solo y no carga todos los del alcance (UI-FIC-12).
 */
export async function listWorkOrderEquipmentOptions(viewer: MantViewer, options?: { vehicleId?: string }): Promise<WorkOrderEquipmentOption[]> {
  const visibility = workOrderVisibility(viewer)
  const worksiteScope = visibility.kind === "all" ? null : visibility.worksiteIds
  if (worksiteScope && worksiteScope.length === 0) return []
  const rows = await db
    .select({
      id: fuelVehicles.id,
      code: fuelVehicles.code,
      plate: fuelVehicles.plate,
      typeName: fuelEquipmentTypes.name,
      typeSlug: fuelEquipmentTypes.slug,
      // La misma precedencia que la ficha (`loadFichaVehicle`): la marca del catálogo de Mantención y, si no, la del padrón.
      brand: sql<string | null>`coalesce(${mantBrands.name}, ${fuelVehicles.brand})`,
      model: fuelVehicles.model,
      year: fuelVehicles.year,
      features: mantEquipmentProfiles.features,
      // Unidad efectiva (perfil o tipo): la OT pide la lectura en la unidad del equipo.
      meterType: effectiveMeterSql,
      worksiteId: fuelVehicles.worksiteId,
      worksiteName: worksites.name,
    })
    .from(mantEquipmentProfiles)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, mantEquipmentProfiles.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .innerJoin(worksites, eq(worksites.id, fuelVehicles.worksiteId))
    .leftJoin(mantBrands, eq(mantBrands.id, mantEquipmentProfiles.brandId))
    .where(and(
      eq(fuelVehicles.isActive, true),
      worksiteScope ? inArray(fuelVehicles.worksiteId, worksiteScope) : undefined,
      options?.vehicleId ? eq(fuelVehicles.id, options.vehicleId) : undefined,
    ))
    .orderBy(asc(worksites.name), asc(fuelVehicles.code))
  return rows.flatMap((row) => {
    const unit = unitFromMeter(row.meterType)
    return unit ? [{
      id: row.id, code: row.code ?? row.plate, plate: row.plate, typeName: row.typeName, worksiteId: row.worksiteId, worksiteName: row.worksiteName, unit,
      drawingKey: equipmentDrawingKey(row), tracked: isTrackedEquipment(row),
    }] : []
  })
}

/** Mecánicos asignables: activos con `mant:ot:execute`, de TODAS las faenas. */
export async function listAssignableMechanics(): Promise<AssignableMechanicOption[]> {
  return listAssignableMechanicsWithWorksites()
}

/** Mecánicos de las faenas de quien crea (el administrador de contrato): a quién queda asignada su OT. */
export async function listWorksiteMechanics(viewer: MantViewer): Promise<WorksiteMechanic[]> {
  return findWorksiteMechanics(db, viewer.isGlobal ? "all" : viewer.worksiteIds)
}

/**
 * Catálogos del formulario de ingreso: talleres EXTERNOS activos, talleres PROPIOS que se ofrecen (activos y de una faena
 * activa o sueltos; con su faena, para preseleccionar el de la faena de la OT y avisar si el elegido es de otra) y
 * conductores/operadores.
 *
 * `currentWorkshopId`: el taller del ingreso que se va a corregir. Si es un taller propio que ya no se ofrece (se desactivó o
 * su faena cerró), viaja aparte en `currentOwnWorkshop`, con su faena y el motivo, para que el diálogo lo muestre elegido y
 * avise si es de otra faena; no entra a `ownWorkshops`, así que no se ofrece a otros ingresos.
 */
export async function loadWorkOrderEntryCatalogs(opts: { currentWorkshopId?: string | null } = {}): Promise<WorkOrderEntryCatalogs> {
  const currentWorkshopId = opts.currentWorkshopId || null
  const [catalogs, own] = await Promise.all([listMantCatalogs(), listOwnWorkshops({ includeInactive: currentWorkshopId !== null })])
  const brief = (entries: Array<{ id: string; name: string }>) => entries.map((entry) => ({ id: entry.id, name: entry.name }))
  const option = (workshop: (typeof own)[number]) => ({ id: workshop.id, name: workshop.name, worksiteId: workshop.worksiteId, worksiteName: workshop.worksiteName })
  const current = currentWorkshopId ? own.find((workshop) => workshop.id === currentWorkshopId && !isOwnWorkshopOffered(workshop)) : undefined
  const currentOwnWorkshop: WorkOrderEntryCatalogs["currentOwnWorkshop"] = current
    ? { ...option(current), unavailable: current.isActive ? "faena cerrada" : "inactivo" }
    : undefined
  return {
    workshops: brief(catalogs.workshops),
    ownWorkshops: own.filter(isOwnWorkshopOffered).map(option),
    ...(currentOwnWorkshop ? { currentOwnWorkshop } : {}),
    drivers: brief(catalogs.drivers),
  }
}
