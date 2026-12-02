"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import type { Session } from "next-auth"
import { z } from "zod"
import { actionErrorResult } from "@/lib/actions/action-error-result"
import { guardPermission } from "@/lib/auth/can"
import type { ExportActionResult } from "@/components/ui/export-button"
import { equipmentScope, viewerFromSession } from "@/lib/services/mantencion/access"
import {
  createEquipment, lookupFleetCalce, updateEquipmentPlan, type EquipmentInput, type EquipmentResult, type FleetCalceLookup,
} from "@/lib/services/mantencion/equipment"
import { buildEquipmentTemplate, commitEquipmentImport, IMPORT_MAX_BYTES, previewEquipmentImport, type ImportPreview, type ImportSummary } from "@/lib/services/mantencion/equipment-import"
import { exportEquipment } from "@/lib/services/mantencion/export-equipment"
import { INCORPORATE_MAX_ROWS, incorporateFleetVehicles, type IncorporationResult } from "@/lib/services/mantencion/fleet-incorporation"
import type { MantActionResult } from "@/lib/services/mantencion/result"
import type { ActionState } from "@/lib/validation/operations"
import { revalidateVehicleFicha } from "@/lib/routing/revalidate-vehicle-ficha"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import { FUEL_VEHICLE_CODE_UNIQUE, duplicateEquipmentCodeMessage } from "@/lib/services/fleet-vehicle-code"

/**
 * Acciones de «Equipos». Cada una pide su permiso del §6 EN el servidor
 * (`mant:equipment:manage` para escribir, `mant:export` para el Excel); ocultar
 * un botón no es control de acceso. Los servicios devuelven los errores por
 * campo ya redactados en español.
 *
 * `mant:equipment:manage` no alcanza a todas las faenas: el alcance se calcula
 * con `equipmentScope` y viaja en el actor, así que un encargado no global no
 * puede editar, dar de baja ni importar equipos de otra faena por id.
 */

const PATH = "/mantencion/equipos"

/**
 * Quien actúa, las faenas cuyos equipos puede escribir y sus permisos: el servicio exige `flota:transfer` para
 * cambiar la faena de un equipo de la flota (FLO-1), así que los permisos viajan con el actor, de la sesión.
 */
function equipmentActor(session: Session) {
  return {
    userId: session.user.id,
    email: session.user.email ?? null,
    scope: equipmentScope(viewerFromSession(session)),
    permissions: session.user.permissions ?? [],
  }
}

/** Después de un cambio de equipos se refrescan la lista, la ficha, el panel y las pautas (cuentan equipos). */
function revalidateEquipment(vehicleId?: string) {
  revalidatePath(PATH)
  if (vehicleId) revalidateVehicleFicha(vehicleId)
  revalidatePath("/mantencion/panel")
  revalidatePath("/mantencion/pautas")
}

const text = (formData: FormData, key: string, max = 200) => String(formData.get(key) ?? "").trim().slice(0, max)

/** «40.312» o «5.400,5» → número; vacío → null; basura → NaN (el servicio la rechaza con su mensaje). */
function numberOrNull(value: string): number | null {
  if (!value) return null
  const normalized = value.includes(",") ? value.replace(/\./g, "").replace(",", ".") : value.replace(/\.(?=\d{3}(\D|$))/g, "")
  return /^\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : Number.NaN
}

function readEquipmentForm(formData: FormData): EquipmentInput {
  const year = text(formData, "year", 6)
  return {
    code: text(formData, "code", 40),
    plate: text(formData, "plate", 20),
    noPlate: formData.get("noPlate") === "1",
    equipmentTypeId: text(formData, "equipmentTypeId", 64),
    brandId: text(formData, "brandId", 64),
    model: text(formData, "model", 120),
    year: year ? (/^\d{4}$/.test(year) ? Number(year) : Number.NaN) : null,
    worksiteId: text(formData, "worksiteId", 64),
    // El formulario ya no crea faenas: el nombre escrito se ignora y `createEquipment`/`updateEquipment` rechazan `__new__`.
    newWorksiteName: "",
    scheduleId: text(formData, "scheduleId", 64) || null,
    initialReading: numberOrNull(text(formData, "initialReading", 20)),
    initialReadingDate: text(formData, "initialReadingDate", 10) || null,
    // La unidad del alta (`km` u `h`): el servidor rechaza cualquier otro valor con un error del campo `unit`.
    unit: text(formData, "unit", 8) || null,
  }
}

function toState<T>(result: EquipmentResult<T>): ActionState {
  if (result.ok) return { ok: true, message: result.message }
  const entries = Object.entries(result.fieldErrors).map(([key, message]) => [key, [message]] as [string, string[]])
  // Sin errores por campo (la ficha cambió, faena fuera de alcance, equipo inexistente…) `fieldErrors` queda
  // `undefined`: los formularios muestran el mensaje general sólo en ese caso, y un `{}` lo escondía (EQ-1).
  return { ok: false, message: result.message, fieldErrors: entries.length ? Object.fromEntries(entries) : undefined }
}

export async function createEquipmentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("mant:equipment:manage", PATH)
  if (guard.error) return guard.error
  let vehicleId: string
  let incorporated = false
  const input = readEquipmentForm(formData)
  try {
    const result = await createEquipment(equipmentActor(guard.session), input)
    if (!result.ok) return toState(result)
    vehicleId = result.data.vehicleId
    incorporated = result.data.incorporated
  } catch (error) {
    // El índice único del código (tras normalizarlo) es la última barrera: «KA-071» y «KA-71» son el mismo equipo.
    const message = duplicateEquipmentCodeMessage(input.code)
    return actionErrorResult(error, "No se pudo crear el equipo. Inténtalo de nuevo.", { unique: { [FUEL_VEHICLE_CODE_UNIQUE]: message } })
  }
  revalidateEquipment(vehicleId)
  // Cae en la ficha del equipo recién creado, ya en modo lectura. Si era un vehículo que ya estaba en la flota, lo dice (UI-EQ-1).
  redirect(`${vehicleFichaHref(vehicleId, "mantencion")}?${incorporated ? "incorporado" : "creado"}=1`)
}

const fleetCalceSchema = z.object({
  code: z.string().max(40),
  plate: z.string().max(20),
  noPlate: z.boolean(),
  equipmentTypeId: z.string().max(64),
  worksiteId: z.string().max(64),
  model: z.string().max(120),
  /** Tal como lo escribe el formulario (sólo dígitos o vacío): el servidor lo lleva a número. */
  year: z.string().max(6),
})

/**
 * Consulta de «Nuevo equipo» (UI-EQ-1): ¿el código o la patente que se escribe ya están en la flota? Sólo lee; el alta
 * vuelve a validar todo al enviar. Quien no tiene el permiso recibe «sin coincidencia», no un dato de la flota.
 */
export async function fleetCalceAction(input: z.input<typeof fleetCalceSchema>): Promise<FleetCalceLookup> {
  const guard = await guardPermission("mant:equipment:manage", PATH)
  if (guard.error) return { kind: "none" }
  const parsed = fleetCalceSchema.safeParse(input)
  if (!parsed.success) return { kind: "none" }
  const year = /^\d{4}$/.test(parsed.data.year.trim()) ? Number(parsed.data.year.trim()) : null
  return lookupFleetCalce(equipmentActor(guard.session), { ...parsed.data, year })
}

/**
 * «Editar plan de mantención» de la pestaña Mantención: pauta, lectura inicial y baja. La identidad
 * del equipo (código, patente, tipo, marca, modelo, año y faena) se edita en el padrón, con las
 * reglas de Mantención (crítica 2026-11-15, paso 4b); aquí no viaja.
 */
export async function updateEquipmentPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const guard = await guardPermission("mant:equipment:manage", PATH)
  if (guard.error) return guard.error
  const vehicleId = text(formData, "vehicleId", 64)
  if (!vehicleId) return { ok: false, message: "No se reconoce el equipo." }
  const retired = formData.get("status") === "baja"
  try {
    const result = await updateEquipmentPlan(
      equipmentActor(guard.session),
      vehicleId,
      {
        scheduleId: text(formData, "scheduleId", 64) || null,
        initialReading: numberOrNull(text(formData, "initialReading", 20)),
        initialReadingDate: text(formData, "initialReadingDate", 10) || null,
        // Características (matrices 2026-12): sólo viajan si el formulario trae su marca; la lista completa reemplaza la guardada.
        // Sin la marca (formulario sin la sección) no se tocan. El servidor valida que sean del catálogo.
        features: formData.get("featuresForm") === "1" ? formData.getAll("features").map((value) => String(value).slice(0, 40)) : undefined,
        // La preventiva declarada sólo viaja si el formulario trae su sección: uno sin ella no la borra.
        // Quién la declara es quien guarda; el servidor valida todo (`resolvePriorPreventive`).
        priorPreventive: formData.get("priorPreventiveForm") === "1"
          ? {
            date: text(formData, "priorPreventiveDate", 10) || null,
            reading: numberOrNull(text(formData, "priorPreventiveReading", 20)),
            intervalValue: numberOrNull(text(formData, "priorPreventiveInterval", 12)),
            milestone: numberOrNull(text(formData, "priorPreventiveMilestone", 12)),
            evidence: text(formData, "priorPreventiveEvidence", 200) || null,
            declaredBy: guard.session.user.id,
            source: "Editar mantención",
          }
          : undefined,
        expectedUpdatedAt: text(formData, "expectedUpdatedAt", 64) || null,
      },
      { active: !retired, retiredReason: text(formData, "retiredReason", 1000) },
    )
    if (result.ok) revalidateEquipment(vehicleId)
    return toState(result)
  } catch (error) {
    return actionErrorResult(error, "No se pudieron guardar los cambios. Inténtalo de nuevo.")
  }
}

const exportSchema = z.object({
  vehicleIds: z.array(z.string().min(1).max(64)).max(5000).nullable(),
  includeRetired: z.boolean(),
  /** Los filtros que la persona tenía puestos; sólo para la hoja de metadatos y la auditoría. */
  filters: z.record(z.string().max(60), z.union([z.string().max(200), z.boolean()])),
})

/** Excel de los equipos que se ven en la lista; el servidor los vuelve a cargar dentro del alcance de faenas. */
export async function exportEquipmentAction(input: z.input<typeof exportSchema>): Promise<ExportActionResult> {
  const guard = await guardPermission("mant:export", PATH)
  if (guard.error) return guard.error
  const parsed = exportSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "No se pudo preparar la exportación." }
  try {
    const { base64, filename } = await exportEquipment(guard.session, parsed.data)
    return { ok: true, data: { base64, filename } }
  } catch (error) {
    return actionErrorResult(error, "No se pudo generar el Excel.")
  }
}

// ── Importación ──────────────────────────────────────────────────────────────

async function readUpload(formData: FormData): Promise<{ ok: true; buffer: ArrayBuffer; name: string } | { ok: false; message: string }> {
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Elige la planilla de Excel que quieres importar." }
  if (file.size > IMPORT_MAX_BYTES) return { ok: false, message: "El archivo pesa más de 5 MB. Divide la planilla en partes." }
  if (!/\.xlsx$/i.test(file.name)) return { ok: false, message: "El archivo tiene que ser una planilla de Excel (.xlsx), como la plantilla." }
  return { ok: true, buffer: await file.arrayBuffer(), name: file.name }
}

export async function previewImportAction(formData: FormData): Promise<MantActionResult<ImportPreview>> {
  const guard = await guardPermission("mant:equipment:manage", PATH)
  if (guard.error) return guard.error
  const upload = await readUpload(formData)
  if (!upload.ok) return upload
  try {
    // La vista previa también se limita a las faenas del actor: no anuncia filas que no va a poder escribir.
    return await previewEquipmentImport(upload.buffer, equipmentScope(viewerFromSession(guard.session)))
  } catch (error) {
    return actionErrorResult(error, "No se pudo revisar la planilla.")
  }
}

export async function commitImportAction(formData: FormData): Promise<MantActionResult<ImportSummary>> {
  const guard = await guardPermission("mant:equipment:manage", PATH)
  if (guard.error) return guard.error
  const upload = await readUpload(formData)
  if (!upload.ok) return upload
  try {
    // Se vuelve a leer y validar el archivo: la vista previa no es una promesa.
    // Faenas y marcas nuevas sólo se crean si la persona marcó su casilla en la vista previa.
    const result = await commitEquipmentImport(equipmentActor(guard.session), upload.buffer, upload.name, {
      allowNewWorksites: formData.get("allowNewWorksites") === "1",
      allowNewBrands: formData.get("allowNewBrands") === "1",
    })
    if (result.ok) revalidateEquipment()
    return result
  } catch (error) {
    // El código de la fila que chocó no se conoce aquí: el mensaje no lo nombra.
    return actionErrorResult(error, "No se pudo importar la planilla. No se guardó ningún cambio.", { unique: { [FUEL_VEHICLE_CODE_UNIQUE]: duplicateEquipmentCodeMessage(null) } })
  }
}

/** Plantilla `.xlsx` vacía, con las listas vigentes de tipos, marcas, faenas y pautas. */
export async function downloadTemplateAction(): Promise<ExportActionResult> {
  const guard = await guardPermission("mant:equipment:manage", PATH)
  if (guard.error) return guard.error
  try {
    // Precargada con los vehículos de la flota de SUS faenas que aún no están en Mantención.
    return { ok: true, data: await buildEquipmentTemplate(equipmentScope(viewerFromSession(guard.session))) }
  } catch (error) {
    return actionErrorResult(error, "No se pudo generar la plantilla.")
  }
}

// ── Incorporar desde la flota ────────────────────────────────────────────────

const incorporateSchema = z.object({
  rows: z.array(z.object({
    vehicleId: z.string().min(1).max(64),
    brandId: z.string().max(64),
    newBrandName: z.string().max(80).nullable().optional(),
    scheduleId: z.string().max(64).nullable(),
    initialReading: z.string().max(20),
    initialReadingDate: z.string().max(10).nullable(),
    /** `km` u `h`; ausente o vacía = la de su tipo. Otro valor lo rechaza el servidor, fila por fila. */
    unit: z.string().max(8).nullable().optional(),
  })).min(1).max(INCORPORATE_MAX_ROWS),
})

/**
 * Crea la ficha de mantención de vehículos que ya están en la flota. Sólo viaja
 * lo propio de Mantención (marca, unidad, pauta, lectura); código, patente, tipo y
 * faena los lee el servidor de la flota y no se cambian.
 */
export async function incorporateFleetAction(input: z.input<typeof incorporateSchema>): Promise<MantActionResult<IncorporationResult>> {
  const guard = await guardPermission("mant:equipment:manage", PATH)
  if (guard.error) return guard.error
  const parsed = incorporateSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: "Elige al menos un vehículo para incorporar." }
  try {
    const result = await incorporateFleetVehicles(equipmentActor(guard.session), parsed.data.rows.map((row) => ({
      vehicleId: row.vehicleId,
      brandId: row.brandId,
      newBrandName: row.newBrandName?.trim() || null,
      scheduleId: row.scheduleId || null,
      initialReading: numberOrNull(row.initialReading.trim()),
      initialReadingDate: row.initialReadingDate || null,
      unit: row.unit?.trim() || null,
    })))
    if (result.incorporated > 0) {
      revalidateEquipment()
      revalidatePath(`${PATH}/incorporar`)
    }
    const failed = result.rows.length - result.incorporated
    const message = [
      result.incorporated ? `${result.incorporated} ${result.incorporated === 1 ? "equipo incorporado" : "equipos incorporados"}` : "",
      failed ? `${failed} con error` : "",
    ].filter(Boolean).join(" · ")
    return { ok: true, data: result, message }
  } catch (error) {
    return actionErrorResult(error, "No se pudo incorporar. No se guardó ningún cambio.", { unique: { [FUEL_VEHICLE_CODE_UNIQUE]: duplicateEquipmentCodeMessage(null) } })
  }
}

