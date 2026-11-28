import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { db } from "@/db"
import { fuelLoads, fuelVehicles, fuelSuppliers, worksites } from "@/db/schema"
import { and, inArray, sql } from "drizzle-orm"
import { can, canAccessWorksite, requirePermission } from "@/lib/auth/can"
import { isGlobalRole, worksiteScopeSql } from "@/lib/auth/scope"
import { assertFuelCostAccess } from "@/lib/operational-control/capabilities"
import { nanoid } from "@/lib/id"
import { logger } from "@/lib/logger"
import { recordAudit } from "@/lib/audit"
import { fuelProductIdForLegacy } from "@/lib/combustibles/fuel-products"
import { fuelEquipmentTypeIdForLegacy, fuelMetricDefaultsForLegacy } from "@/lib/combustibles/validation"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { ensurePreventionProgramSlotsForWorksiteTx } from "@/lib/services/prevention-program-slots"
import { FUEL_PATHS } from "@/lib/combustibles/routes"

const CREATE_FAENA = "__create__"
const SKIP_FAENA = "__skip__"

const parsedFuelLoadSchema = z.object({
  rowIndex:         z.number().int(),
  loadDate:         z.string().min(1),
  month:            z.string().regex(/^\d{4}-\d{2}$/),
  serviceType:      z.enum(["TCT", "TAE"]),
  vehicle:          z.string().min(1),
  supplier:         z.string().min(1),
  worksite:         z.string().min(1),
  product:          z.string().min(1),
  receiptNumber:    z.string(),
  odometerReading:  z.number().nullable().optional(),
  hourMeterReading: z.number().nullable().optional(),
  liters:           z.number().min(0),
  iecFixed:         z.number().default(0),
  iecVariable:      z.number().default(0),
  baseAmount:       z.number().positive(),
  iecTotal:         z.number().default(0),
  ivaAmount:        z.number().min(0).default(0),
  totalAmount:      z.number().min(0),
})

const importBodySchema = z.object({
  loads:         z.array(parsedFuelLoadSchema),
  createMissing: z.boolean().default(false),
  faenaMapping:  z.record(z.string(), z.string()).default({}),
})

// Conectores que se mantienen en minúscula en title-case (salvo al inicio).
const TITLE_LOWER = new Set(["de", "del", "la", "las", "los", "el", "y", "e", "a"])

/** "FAENA BIODIVERSA" → "Faena Biodiversa"; "FLOR DEL LAJA" → "Flor del Laja". */
function toTitleCase(s: string): string {
  return s.toLowerCase().replace(/\p{L}+/gu, (word, idx: number) =>
    idx > 0 && TITLE_LOWER.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1),
  )
}

/** Genera un código de faena único (esquema "FN-XXXX") a partir del nombre. */
function makeWorksiteCode(name: string, taken: Set<string>): string {
  const slug = name.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 8) || "FAENA"
  let code = `FN-${slug}`
  let i = 1
  while (taken.has(code)) code = `FN-${slug}-${i++}`
  taken.add(code)
  return code
}

const loadKey = (supplierId: string, receipt: string | null, vehicleId: string, loadDate: string, liters: number) =>
  `${supplierId}::${(receipt ?? "").toUpperCase()}::${vehicleId}::${loadDate}::${liters}`

export async function POST(req: NextRequest) {
  let session
  try {
    session = await requirePermission("combustibles:import")
    // Cada fila de este archivo crea una carga CON montos (base, IEC, IVA, total):
    // es un alta de cifras de costo igual que `createFuelLoadAction`, y su único
    // cliente (la opción «Cargas facturadas (Excel)» del botón Importar) sólo se
    // ofrece con `view_costs`. Ocultar la opción no es autorización: sin esto, un
    // rol con `import` pero sin acceso a costos podía postear aquí a mano.
    assertFuelCostAccess(session)
  }
  catch { return NextResponse.json({ ok: false, message: "Sin permisos" }, { status: 403 }) }
  if (!await isRouteOperational(FUEL_PATHS.fuentes)) {
    return NextResponse.json({ ok: false, message: "Importación de combustibles inactiva" }, { status: 503 })
  }

  let body: z.infer<typeof importBodySchema>
  try {
    const raw = await req.json()
    const parsed = importBodySchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json({ ok: false, message: "Payload inválido", details: parsed.error.flatten() }, { status: 400 })
    }
    body = parsed.data
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido" }, { status: 400 })
  }

  const { loads, createMissing, faenaMapping } = body
  if (loads.length === 0) {
    return NextResponse.json({ ok: false, message: "No hay cargas para importar" }, { status: 400 })
  }

  try {
    const result = await db.transaction(async (tx) => {
      // CMB-1: `fuel_loads` no tiene índice único sobre la clave natural de una
      // carga facturada, así que la deduplicación depende de leer lo existente.
      // Sin candado, dos envíos del mismo archivo (o un reintento tras un timeout
      // del navegador) leían «sin duplicados» y los dos insertaban. Se serializa
      // por proveedor y mes —la granularidad de la clave— antes de leer nada; en
      // orden estable, para que dos importaciones que se solapan no se crucen. El
      // candado se toma por nombre de proveedor (no por id) porque el proveedor
      // puede crearse en esta misma transacción. Se libera al confirmar.
      const lockKeys = [...new Set(loads.map((load) => `fuel_import:${load.supplier.toUpperCase()}:${load.month}`))].sort()
      for (const key of lockKeys) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`)

      // H8: los catálogos con faena se leen ya acotados al alcance. Antes, una
      // patente o una faena de otra faena aparecía en el mapa y el mensaje
      // («El vehículo pertenece a otra faena») confirmaba datos fuera del alcance.
      const [allVehicles, allSuppliers, allWorksites, worksiteCodes, allVehiclePlates] = await Promise.all([
        tx.query.fuelVehicles.findMany({ where: worksiteScopeSql(session, fuelVehicles.worksiteId) }),
        tx.query.fuelSuppliers.findMany(),
        tx.query.worksites.findMany({ where: worksiteScopeSql(session, worksites.id) }),
        // Los códigos se miran sobre todas las faenas: `worksites.code` es único
        // global y crear una faena no debe chocar con una que no se puede ver.
        tx.query.worksites.findMany({ columns: { code: true } }),
        // La patente también es única global: si existe fuera del alcance no se
        // puede recrear, pero tampoco se revela a qué faena pertenece.
        tx.query.fuelVehicles.findMany({ columns: { plate: true } }),
      ])

      const vehicleMap = new Map(allVehicles.map((v: { plate: string; id: string }) => [v.plate.toUpperCase(), v.id]))
      const vehicleWorksiteMap = new Map(allVehicles.map((v: { id: string; worksiteId: string }) => [v.id, v.worksiteId]))
      const existingPlates = new Set(allVehiclePlates.map((v: { plate: string }) => v.plate.toUpperCase()))
      const supplierMap = new Map(allSuppliers.map((s: { name: string; id: string }) => [s.name.toUpperCase(), s.id]))
      const worksiteMap = new Map(allWorksites.map((w: { name: string; id: string }) => [w.name.toUpperCase(), w.id]))
      const worksiteById = new Map(allWorksites.map((worksite: { id: string }) => [worksite.id, worksite]))

      // Resolver el mapeo de faenas una vez: crea las faenas marcadas para crear
      // y produce fileFaena → worksiteId, o null cuando el usuario eligió omitir.
      const takenCodes = new Set(worksiteCodes.map((w: { code: string }) => w.code))
      const resolvedFaena = new Map<string, string | null>()
      const createdWorksiteIds = new Set<string>()
      const created: Array<{ type: string; name: string }> = []
      for (const [fileFaena, target] of Object.entries(faenaMapping)) {
        if (target === SKIP_FAENA) { resolvedFaena.set(fileFaena, null); continue }
        if (target === CREATE_FAENA) {
          if (!isGlobalRole(session) && !can(session, "admin:worksites")) {
            throw new Error(`No tienes permisos para crear la faena "${fileFaena}" durante la importación`)
          }
          if (!loads.some((load) => load.worksite === fileFaena)) continue
          const id = nanoid()
          const name = toTitleCase(fileFaena)
          await tx.insert(worksites).values({ id, name, code: makeWorksiteCode(fileFaena, takenCodes), isActive: true })
          await ensurePreventionProgramSlotsForWorksiteTx(tx, id)
          resolvedFaena.set(fileFaena, id)
          createdWorksiteIds.add(id)
          worksiteMap.set(fileFaena.toUpperCase(), id)
          created.push({ type: "faena", name })
        } else {
          const targetWorksite = worksiteById.get(target)
          if (!targetWorksite || !canAccessWorksite(session, targetWorksite.id)) {
            throw new Error(`La faena destino seleccionada para "${fileFaena}" no existe o está fuera de tu alcance`)
          }
          resolvedFaena.set(fileFaena, target) // worksiteId existente
        }
      }

      // Deduplicación (H3): consultar cargas existentes para los meses del archivo.
      // Acotada al alcance: una carga de otra faena no puede contar como duplicado
      // ni aparecer (con su factura/fecha) en el mensaje de la fila.
      const monthsInFile = [...new Set(loads.map(l => l.month))]
      const existingLoads = monthsInFile.length > 0
        ? await tx.select({
            fuelSupplierId: fuelLoads.fuelSupplierId,
            receiptNumber: fuelLoads.receiptNumber,
            vehicleId: fuelLoads.vehicleId,
            loadDate: fuelLoads.loadDate,
            liters: fuelLoads.liters,
          }).from(fuelLoads).where(and(
            inArray(fuelLoads.month, monthsInFile),
            worksiteScopeSql(session, fuelLoads.worksiteId),
          ))
        : []
      const seenLoads = new Set(
        existingLoads.map(l =>
          loadKey(
            l.fuelSupplierId as string,
            l.receiptNumber as string | null,
            l.vehicleId as string,
            l.loadDate as string,
            l.liters as number,
          ),
        ),
      )

      const toInsert: typeof fuelLoads.$inferInsert[] = []
      const importErrors: Array<{ rowIndex: number; field: string; message: string }> = []

      for (const load of loads) {
        // Coherencia financiera (H2): totalAmount debe igualar base + IEC + IVA con tolerancia ±1 CLP
        const expectedTotal = load.baseAmount + load.iecTotal + load.ivaAmount
        if (Math.abs(load.totalAmount - expectedTotal) > 1) {
          importErrors.push({ rowIndex: load.rowIndex, field: "TOTAL FACTURA", message: `Total ${load.totalAmount} no cuadra con base+IEC+IVA (${expectedTotal})` })
          continue
        }

        let vehicleId = vehicleMap.get(load.vehicle.toUpperCase())
        let supplierId = supplierMap.get(load.supplier.toUpperCase())

        const mapped = resolvedFaena.has(load.worksite) ? resolvedFaena.get(load.worksite) : undefined
        if (mapped === null) {
          importErrors.push({ rowIndex: load.rowIndex, field: "FAENA", message: `"${load.worksite}" omitida` })
          continue
        }
        const worksiteId = mapped ?? worksiteMap.get(load.worksite.toUpperCase())

        // Las faenas no se auto-crean aquí (se crean vía faenaMapping)
        if (!worksiteId) {
          importErrors.push({ rowIndex: load.rowIndex, field: "FAENA", message: `"${load.worksite}" no encontrada` })
          continue
        }
        // Verificación de alcance (H7): la sesión debe tener acceso a esta faena
        if (!createdWorksiteIds.has(worksiteId) && !canAccessWorksite(session, worksiteId)) {
          importErrors.push({ rowIndex: load.rowIndex, field: "FAENA", message: `Sin acceso a la faena "${load.worksite}"` })
          continue
        }

        // Auto-crear entidades faltantes si está habilitado
        if (!vehicleId && createMissing) {
          // La patente existe fuera del alcance: no se crea un duplicado (el
          // único es global) ni se dice a qué faena pertenece.
          if (existingPlates.has(load.vehicle.toUpperCase())) {
            importErrors.push({ rowIndex: load.rowIndex, field: "VEHICULO", message: `"${load.vehicle}" no encontrado` })
            continue
          }
          const id = nanoid()
          await tx.insert(fuelVehicles).values({ id, plate: load.vehicle, type: "camion", equipmentTypeId: fuelEquipmentTypeIdForLegacy("camion"), ...fuelMetricDefaultsForLegacy("camion"), worksiteId, isActive: true })
          vehicleId = id
          vehicleMap.set(load.vehicle.toUpperCase(), id)
          vehicleWorksiteMap.set(id, worksiteId)
          created.push({ type: "vehículo", name: load.vehicle })
        }
        if (!supplierId && createMissing) {
          const id = nanoid()
          await tx.insert(fuelSuppliers).values({ id, name: load.supplier, isActive: true })
          supplierId = id
          supplierMap.set(load.supplier.toUpperCase(), id)
          created.push({ type: "proveedor", name: load.supplier })
        }
        if (!vehicleId) {
          importErrors.push({ rowIndex: load.rowIndex, field: "VEHICULO", message: `"${load.vehicle}" no encontrado` })
          continue
        }
        if (!supplierId) {
          importErrors.push({ rowIndex: load.rowIndex, field: "PROVEEDOR", message: `"${load.supplier}" no encontrado` })
          continue
        }

        // Validación cruzada (H8): la faena de la carga debe coincidir con la faena del vehículo existente
        const vehicleWorksite = vehicleWorksiteMap.get(vehicleId)
        if (vehicleWorksite && vehicleWorksite !== worksiteId) {
          importErrors.push({ rowIndex: load.rowIndex, field: "VEHICULO", message: `La faena de la carga no coincide con la faena del vehículo "${load.vehicle}". El vehículo pertenece a otra faena. Verifica los datos.` })
          continue
        }

        // Deduplicación (H3): omitir cargas ya presentes en la BD
        const key = loadKey(supplierId, load.receiptNumber || null, vehicleId, load.loadDate, load.liters)
        if (seenLoads.has(key)) {
          importErrors.push({ rowIndex: load.rowIndex, field: "FACTURA", message: `Carga duplicada (factura "${load.receiptNumber}", ${load.loadDate})` })
          continue
        }
        seenLoads.add(key)

        toInsert.push({
          id: nanoid(),
          loadDate: load.loadDate, month: load.month, serviceType: load.serviceType,
          vehicleId, fuelSupplierId: supplierId, worksiteId,
          product: load.product, productId: fuelProductIdForLegacy(load.product), receiptNumber: load.receiptNumber || null,
          odometerReading: load.odometerReading ?? null,
          hourMeterReading: load.hourMeterReading ?? null,
          liters: load.liters, iecFixed: load.iecFixed, iecVariable: load.iecVariable,
          baseAmount: load.baseAmount, iecTotal: load.iecTotal, ivaAmount: load.ivaAmount,
          totalAmount: load.totalAmount, status: "registered", createdBy: session.user.id,
        })
      }

      if (toInsert.length > 0) {
        await tx.insert(fuelLoads).values(toInsert)
      }

      // La auditoría comparte la transacción: cargas con costo (base, IVA, total)
      // no pueden quedar en la cuenta corriente del proveedor sin saber quién las
      // importó ni cuándo. Un archivo sin nada nuevo no escribe, así que no audita.
      if (toInsert.length > 0 || created.length > 0) {
        await recordAudit({
          userId: session.user.id,
          userEmail: session.user.email ?? undefined,
          action: "create",
          entityType: "fuel_load_import",
          entityId: nanoid(),
          newState: {
            fileRows: loads.length,
            imported: toInsert.length,
            rejected: importErrors.length,
            months: monthsInFile,
            totalAmount: toInsert.reduce((sum, row) => sum + (row.totalAmount ?? 0), 0),
            totalLiters: toInsert.reduce((sum, row) => sum + (row.liters ?? 0), 0),
            created,
          },
        }, tx)
      }

      return { imported: toInsert.length, errors: importErrors, created }
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    logger.error("import API error", { error: e })
    return NextResponse.json({ ok: false, message: "Error al importar" }, { status: 500 })
  }
}
