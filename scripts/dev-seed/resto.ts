/**
 * Catálogo y fichas de mantención de una base de desarrollo, a partir de los vehículos sintéticos
 * (reutiliza `seedMantencion`, el mismo servicio que carga la planilla real).
 */
import * as schema from "../../db/schema"
import { seedMantencion, type MantSeedData } from "@/lib/services/mantencion/seed"
import type { SeedContext, SeedResult } from "./shared"

/** Catálogo y fichas de mantención a partir de los vehículos sintéticos. */
export async function seedMantencionSintetica(context: SeedContext): Promise<SeedResult> {
  const { db, apply, log, actors } = context
  const notes: string[] = []

  const [worksites, vehicles] = await Promise.all([
    db.select().from(schema.worksites),
    db.select().from(schema.fuelVehicles),
  ])
  const worksitesByName = new Map(worksites.map((worksite) => [worksite.id, worksite]))
  const usable = vehicles.filter((vehicle) => vehicle.worksiteId && worksitesByName.has(vehicle.worksiteId))
  if (usable.length === 0 || worksites.length === 0) {
    return { domain: "resto", inserted: 0, skipped: 0, notes: ["Sin faenas o vehículos; no se sembró mantención."] }
  }

  const faenas = worksites.slice(0, 8).map((worksite, index) => ({
    nombre: worksite.name,
    codigoFolio: `D${String.fromCharCode(65 + index)}${String.fromCharCode(88 + (index % 3))}`,
  }))
  const byUnit = { km: usable.filter((vehicle) => vehicle.performanceUnit !== "liters_per_hour"), h: usable.filter((vehicle) => vehicle.performanceUnit === "liters_per_hour") }

  const typeFor = (vehicle: (typeof usable)[number], index: number) =>
    vehicle.performanceUnit === "liters_per_hour"
      ? (index % 2 === 0 ? "Excavadora" : "Tractor")
      : (index % 3 === 0 ? "Camioneta" : "Camión")
  const tiposEquipo = [...new Set(usable.map((vehicle, index) => `${typeFor(vehicle, index)}|${vehicle.performanceUnit === "liters_per_hour" ? "h" : "km"}`))]
    .map((entry) => {
      const [nombre, unidad] = entry.split("|") as [string, "km" | "h"]
      return { nombre, unidad }
    })

  const pautas: MantSeedData["pautas"] = [
    {
      id: "dev-pauta-km",
      nombre: "Pauta demo km",
      unidad: "km",
      intervalos: [5000, 10000],
      grupos: [
        {
          nombre: "Motor",
          items: [
            { clave: "aceite", nombre: "Cambio de aceite", aplicaPorIntervalo: [1, 1] },
            { clave: "filtro-aceite", nombre: "Cambio de filtro de aceite", aplicaPorIntervalo: [1, 1] },
            { clave: "filtro-aire", nombre: "Cambio de filtro de aire", aplicaPorIntervalo: [0, 1] },
          ],
        },
        {
          nombre: "Frenos",
          items: [{ clave: "frenos", nombre: "Revisión de frenos", aplicaPorIntervalo: [1, 1] }],
        },
      ],
    },
    {
      id: "dev-pauta-h",
      nombre: "Pauta demo horas",
      unidad: "h",
      intervalos: [250, 500],
      grupos: [
        {
          nombre: "Hidráulico",
          items: [
            { clave: "aceite-hidraulico", nombre: "Cambio de aceite hidráulico", aplicaPorIntervalo: [1, 1] },
            { clave: "filtro-hidraulico", nombre: "Cambio de filtro hidráulico", aplicaPorIntervalo: [0, 1] },
          ],
        },
        {
          nombre: "Seguridad",
          items: [{ clave: "luces", nombre: "Revisión de luces y alarma", aplicaPorIntervalo: [1, 0] }],
        },
      ],
    },
  ]

  const data: MantSeedData = {
    faenas,
    tiposEquipo,
    marcasConReglas: [...new Set(usable.map((vehicle) => vehicle.brand ?? "Demo"))],
    mecanicos: [{ nombre: "Mecánico Demo", faena: faenas[0]!.nombre }],
    talleresExternos: ["Taller Demo Uno", "Taller Demo Dos", "Taller Demo Tres"],
    conductores: context.base.workers.slice(0, 4).map((worker) => `${worker.firstName} ${worker.lastName}`),
    tiposTrabajo: ["Cambio de aceite", "Revisión de frenos", "Cambio de filtros"],
    aceites: ["Aceite demo 15W40", "Aceite hidráulico demo"],
    pautas,
    equipos: usable.map((vehicle, index) => ({
      codigo: vehicle.code ?? vehicle.plate,
      patente: vehicle.plate,
      tipo: typeFor(vehicle, index),
      marca: vehicle.brand ?? "Demo",
      modelo: vehicle.model ?? "",
      anio: vehicle.year ?? null,
      faena: worksitesByName.get(vehicle.worksiteId!)!.name,
      unidad: vehicle.performanceUnit === "liters_per_hour" ? "h" : "km",
      pautaId: vehicle.performanceUnit === "liters_per_hour" ? "dev-pauta-h" : "dev-pauta-km",
    })),
  }
  if (byUnit.km.length === 0) data.equipos = data.equipos.map((equipo) => ({ ...equipo, pautaId: "dev-pauta-h" }))

  if (!apply) {
    return { domain: "resto", inserted: 0, skipped: data.equipos.length, notes: ["Mantención planificada."] }
  }

  const report = await seedMantencion(db as unknown as Parameters<typeof seedMantencion>[0], data, { actorUserId: actors.adminUserId })
  notes.push(`mantención: ${report.equipment.profilesCreated} fichas creadas, ${report.schedules.length} pautas`)
  notes.push(`equipos: ${report.equipment.created} creados, ${report.equipment.existing} existentes, ${report.equipment.skipped.length} omitidos`)
  for (const skipped of report.equipment.skipped.slice(0, 3)) notes.push(`${skipped.code}: ${skipped.reason}`)
  for (const warning of report.warnings.slice(0, 3)) notes.push(warning)

  log(`  mantención: ${report.equipment.profilesCreated} fichas, ${report.schedules.length} pautas`)
  return { domain: "resto", inserted: report.equipment.profilesCreated, skipped: 0, notes }
}
