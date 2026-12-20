"use server"

import { revalidatePath } from "next/cache"
import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { workerPositions, workers, worksites } from "@/db/schema"
import { nanoid } from "@/lib/id"
import { recordAudit } from "@/lib/audit"
import { safeActionMessage } from "@/lib/action-error"
import { canAccessWorksite, requirePermission } from "@/lib/auth/can"
import { worksiteScopeSql } from "@/lib/auth/scope"
import { logger } from "@/lib/logger"
import { parseCatalogWorkbook } from "@/lib/services/catalog-import"
import { buildImportTemplateBase64, WORKER_IMPORT_TEMPLATE } from "@/lib/services/catalog-import-template"
import { onWorkerEnteredDotacion } from "@/lib/services/pdtp-adapters/worker-lifecycle-connector"
import { evaluateWorksitePreventiveOrganization } from "@/lib/services/pdtp-adapters/preventive-organization-connector"
import { importLifecycleEvents, insertWorker, setWorkerActive, updateWorkerFields, type WorkerLifecycleEvent } from "@/lib/services/workers"
import {
  BULK_ASSIGN_WORKER_POSITION_LIMIT,
  bulkAssignWorkerPosition,
  recordWorkerPositionChange,
  resolveWorkerPosition,
  WorkerPositionDomainError,
} from "@/lib/services/worker-positions"
import { normalizeWorkerPositionKey } from "@/lib/services/worker-positions/normalization"
import {
  describeWorkerOffboarding,
  describeWorkerTransfer,
  getWorkerOffboardingSummary,
} from "@/lib/services/worker-offboarding"
import { workerSchema, type ActionState } from "@/lib/validation/masters"

const REVALIDATE = "/admin/trabajadores"
/** Lo que depende del cargo de un trabajador además de esta pantalla. */
const POSITION_DEPENDENT_PATHS = ["/admin/cargos", "/flota/conductores"] as const

/** Identifica un cargo del XLSX por lo que de verdad decide su identidad: el
 *  código explícito y la clave normalizada del nombre — la misma sobre la que
 *  el trigger de unicidad toma su lock. Ordenar por ella hace determinista el
 *  orden de bloqueo de toda la importación. */
function positionCacheKey(code: string | undefined, name: string | undefined): string {
  return `${normalizeWorkerPositionKey(name ?? "")}|${(code ?? "").trim().toUpperCase()}`
}

/**
 * El cargo es obligatorio. Sin esto, un `positionId` vacío caía en
 * `resolveWorkerPosition`, que lo resuelve en silencio a «Sin clasificar»: el
 * formulario lo preseleccionaba y quien creaba al trabajador no decidía nada.
 * «Sin clasificar» sigue siendo una elección válida, pero hay que hacerla.
 * (La importación desde Excel no pasa por aquí: resuelve el cargo por su nombre.)
 */
function workerPositionRequired(formData: FormData): Record<string, string[]> | null {
  const hasPosition = Boolean(String(formData.get("positionId") ?? "").trim() || String(formData.get("position") ?? "").trim())
  return hasPosition ? null : { positionId: ["Selecciona un cargo"] }
}

export async function createWorker(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:workers") }
  catch { return { ok: false, message: "Sin permisos" } }

  const parsed = workerSchema.safeParse({
    firstName:  formData.get("firstName"),
    lastName:   formData.get("lastName"),
    rut:        formData.get("rut") || undefined,
    positionId: formData.get("positionId") || undefined,
    position:   formData.get("position") || undefined,
    worksiteId: formData.get("worksiteId"),
    isActive:   formData.get("isActive") === "on",
    sex:        formData.get("sex") || undefined,
    sizeTop:    formData.get("sizeTop") || undefined,
    sizeBottom: formData.get("sizeBottom") || undefined,
    sizeShoe:   formData.get("sizeShoe") || undefined,
    sizeGloves: formData.get("sizeGloves") || undefined,
    sizeHelmet: formData.get("sizeHelmet") || undefined,
  })
  // Todos los defectos a la vez, cada uno bajo su campo: el cargo también cuenta.
  const missingPosition = workerPositionRequired(formData)
  if (!parsed.success) {
    return { ok: false, fieldErrors: { ...(parsed.error.flatten().fieldErrors as Record<string, string[]>), ...missingPosition } }
  }
  if (missingPosition) return { ok: false, fieldErrors: missingPosition }
  const d = parsed.data

  if (!canAccessWorksite(session, d.worksiteId)) {
    return { ok: false, message: "No tienes acceso a la faena seleccionada" }
  }

  if (d.rut) {
    const rutConflict = await db.query.workers.findFirst({ where: eq(workers.rut, d.rut) })
    if (rutConflict) return { ok: false, fieldErrors: { rut: ["Este RUT ya está registrado"] } }
  }

  const id = nanoid()
  let events: WorkerLifecycleEvent[] = []
  let positionName = "Sin clasificar"
  try {
    await db.transaction(async (tx) => {
      const resolved = await resolveWorkerPosition({ id: d.positionId, name: d.position }, {}, tx)
      positionName = resolved.position.name
      const inserted = await insertWorker({
        id,
        rut:        d.rut ?? null,
        firstName:  d.firstName,
        lastName:   d.lastName,
        positionId: resolved.position.id,
        position:   resolved.position.name,
        worksiteId: d.worksiteId,
        isActive:   d.isActive,
        sex:        d.sex || null,
        sizeTop:    d.sizeTop || null,
        sizeBottom: d.sizeBottom || null,
        sizeShoe:   d.sizeShoe || null,
        sizeGloves: d.sizeGloves || null,
        sizeHelmet: d.sizeHelmet || null,
      }, tx)
      events = inserted.events
      await recordWorkerPositionChange({
        workerId: id,
        nextPosition: resolved.position,
        source: "admin",
        reason: "Cargo asignado al crear el trabajador",
        actorUserId: session.user.id,
      }, tx)
    })
  } catch (err) {
    if (err instanceof WorkerPositionDomainError) {
      return { ok: false, fieldErrors: { positionId: [err.message], position: [err.message] } }
    }
    throw err
  }

  await recordAudit({
    userId:     session.user.id,
    userEmail:  session.user.email ?? undefined,
    action:     "create",
    entityType: "worker",
    entityId:   id,
    newState:   { firstName: d.firstName, lastName: d.lastName, rut: d.rut, position: positionName },
  })

  await notifyDotacionChange(events, session.user.id)

  revalidatePath(REVALIDATE)
  return { ok: true, message: `Trabajador ${d.firstName} ${d.lastName} creado`, data: { id } }
}

export async function updateWorker(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:workers") }
  catch { return { ok: false, message: "Sin permisos" } }

  const parsed = workerSchema.safeParse({
    id:         formData.get("id"),
    firstName:  formData.get("firstName"),
    lastName:   formData.get("lastName"),
    rut:        formData.get("rut") || undefined,
    positionId: formData.get("positionId") || undefined,
    position:   formData.get("position") || undefined,
    worksiteId: formData.get("worksiteId"),
    isActive:   formData.get("isActive") === "on",
    sex:        formData.get("sex") || undefined,
    sizeTop:    formData.get("sizeTop") || undefined,
    sizeBottom: formData.get("sizeBottom") || undefined,
    sizeShoe:   formData.get("sizeShoe") || undefined,
    sizeGloves: formData.get("sizeGloves") || undefined,
    sizeHelmet: formData.get("sizeHelmet") || undefined,
  })
  const missingPosition = workerPositionRequired(formData)
  if (!parsed.success) {
    return { ok: false, fieldErrors: { ...(parsed.error.flatten().fieldErrors as Record<string, string[]>), ...missingPosition } }
  }
  const d = parsed.data
  if (!d.id) return { ok: false, message: "ID requerido" }
  if (missingPosition) return { ok: false, fieldErrors: missingPosition }

  if (d.rut) {
    const conflict = await db.query.workers.findFirst({ where: eq(workers.rut, d.rut) })
    if (conflict && conflict.id !== d.id) return { ok: false, fieldErrors: { rut: ["Este RUT ya está registrado"] } }
  }

  const current = await db.query.workers.findFirst({ where: eq(workers.id, d.id) })
  if (!current) return { ok: false, message: "Trabajador no encontrado" }
  if (!canAccessWorksite(session, current.worksiteId) || !canAccessWorksite(session, d.worksiteId)) {
    return { ok: false, message: "No tienes acceso a la faena seleccionada" }
  }

  /*
   * TRB-002 / E2E-008 (auditoría 2026-09-14): el traslado de faena era un campo
   * más del formulario. Cada módulo valida bien *en el momento de operar* que la
   * persona pertenezca a la faena, pero nadie miraba el estado anterior: las
   * actas TI abiertas seguían apuntando a la faena antigua, el EPP entregado
   * seguía contabilizado allá, los accesos y las cuadrillas de permisos abiertos
   * tampoco se revisaban. El evento de ciclo de vida existía, pero sólo miraba
   * hacia adelante.
   *
   * Se reutiliza el módulo que ya sabe responder esto para la baja
   * (`worker-offboarding`, escrito para E2E-007) en vez de una segunda consulta
   * que se desincronizaría de la primera.
   *
   * **Advierte, no bloquea**, siguiendo el criterio ya establecido por
   * `toggleWorkerActive`: un traslado responde a un hecho ya ocurrido —la
   * persona ya está en la otra faena— y tiene que poder registrarse el mismo
   * día. Bloquear obligaría a cerrar los pendientes antes de poder reflejar la
   * realidad, y el sistema quedaría más desfasado, no menos. Lo que sí hace es
   * mirar y dejarlo escrito: el resumen entra en la auditoría junto al cambio y
   * vuelve en el mensaje.
   *
   * Sólo cuando de verdad hay traslado: mismo criterio que
   * `deriveWorkerLifecycleEvents`. Mover de faena a alguien inactivo no lo
   * incorpora a ninguna dotación, y desactivarlo en el mismo guardado ya lo
   * cubre la advertencia de baja.
   */
  const isTransfer = current.isActive && d.isActive && current.worksiteId !== d.worksiteId
  const transferPendings = isTransfer ? await getWorkerOffboardingSummary(d.id) : null
  const originWorksite = isTransfer
    ? await db.query.worksites.findFirst({ where: eq(worksites.id, current.worksiteId) })
    : null

  let events: WorkerLifecycleEvent[] = []
  let positionName = current.position ?? "Sin clasificar"
  try {
    await db.transaction(async (tx) => {
      const resolved = await resolveWorkerPosition({ id: d.positionId, name: d.position }, {}, tx)
      positionName = resolved.position.name
      const updated = await updateWorkerFields(d.id!, {
        rut:        d.rut ?? null,
        firstName:  d.firstName,
        lastName:   d.lastName,
        positionId: resolved.position.id,
        position:   resolved.position.name,
        worksiteId: d.worksiteId,
        isActive:   d.isActive,
        sex:        d.sex || null,
        sizeTop:    d.sizeTop || null,
        sizeBottom: d.sizeBottom || null,
        sizeShoe:   d.sizeShoe || null,
        sizeGloves: d.sizeGloves || null,
        sizeHelmet: d.sizeHelmet || null,
      }, current, tx)
      events = updated.events
      await recordWorkerPositionChange({
        workerId: d.id!,
        previousPositionId: current.positionId,
        previousPositionLabel: current.position,
        nextPosition: resolved.position,
        source: "admin",
        reason: "Cargo actualizado desde la ficha del trabajador",
        actorUserId: session.user.id,
      }, tx)
    })
  } catch (err) {
    if (err instanceof WorkerPositionDomainError) {
      return { ok: false, fieldErrors: { positionId: [err.message], position: [err.message] } }
    }
    throw err
  }

  await recordAudit({
    userId:     session.user.id,
    userEmail:  session.user.email ?? undefined,
    action:     "update",
    entityType: "worker",
    entityId:   d.id,
    oldState:   {
      firstName: current.firstName,
      lastName: current.lastName,
      position: current.position,
      ...(isTransfer ? { worksiteId: current.worksiteId } : {}),
    },
    newState:   {
      firstName: d.firstName,
      lastName: d.lastName,
      rut: d.rut,
      position: positionName,
      ...(isTransfer ? { worksiteId: d.worksiteId } : {}),
      // Sólo el hecho, no el valor: la auditoría es append-only y no debe
      // volverse una segunda copia de un dato personal sensible.
      ...((current.sex ?? null) !== (d.sex || null) ? { sexoModificado: true } : {}),
      ...(transferPendings ? { pendientesEnFaenaDeOrigen: transferPendings.items } : {}),
    },
  })

  await notifyDotacionChange(events, session.user.id)

  revalidatePath(REVALIDATE)
  return {
    ok: true,
    message: transferPendings && !transferPendings.clear
      ? `Trabajador ${d.firstName} ${d.lastName} trasladado. `
        + `${describeWorkerTransfer(transferPendings, originWorksite?.name)}. `
        + "Decide en cada caso si se arrastra al destino o se cierra en el origen."
      : `Trabajador ${d.firstName} ${d.lastName} actualizado`,
  }
}

export async function toggleWorkerActive(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:workers") }
  catch { return { ok: false, message: "Sin permisos" } }

  const id       = formData.get("id") as string
  const activate = formData.get("activate") === "true"
  if (!id) return { ok: false, message: "ID requerido" }

  const current = await db.query.workers.findFirst({ where: eq(workers.id, id) })
  if (!current) return { ok: false, message: "Trabajador no encontrado" }
  if (!canAccessWorksite(session, current.worksiteId)) {
    return { ok: false, message: "No tienes acceso a la faena de este trabajador" }
  }

  /*
   * TRB-001 (auditoría 2026-09-14): desactivar era un `UPDATE isActive` que no
   * consultaba nada de lo que la plataforma ya sabe —activos TI sin devolver,
   * accesos vigentes, licencias ocupando asiento, EPP entregado, cuadrillas de
   * permisos abiertos— ni dejaba constancia de ello.
   *
   * No bloquea: a diferencia del cierre de faena, la baja de una persona
   * responde a un hecho ya ocurrido y debe poder registrarse el mismo día. Lo
   * que sí hace es mirar y dejarlo escrito: el resumen entra en la auditoría
   * junto al cambio de bandera y vuelve en el mensaje, para que quien
   * desactiva sepa qué queda por cerrar en vez de descubrirlo meses después.
   */
  const pendings = activate ? null : await getWorkerOffboardingSummary(id)

  const { events } = await setWorkerActive(id, activate, current)

  await recordAudit({
    userId:     session.user.id,
    userEmail:  session.user.email ?? undefined,
    action:     "update",
    entityType: "worker",
    entityId:   id,
    oldState:   { isActive: !activate },
    newState:   {
      isActive: activate,
      ...(pendings ? { pendientesAlDesactivar: pendings.items } : {}),
    },
  })

  await notifyDotacionChange(events, session.user.id)

  revalidatePath(REVALIDATE)
  if (activate) return { ok: true, message: "Trabajador activado" }
  return {
    ok: true,
    message: pendings && !pendings.clear
      ? `Trabajador desactivado. Queda pendiente de cerrar: ${describeWorkerOffboarding(pendings)}.`
      : "Trabajador desactivado",
  }
}

const bulkAssignInputSchema = z.object({
  workerIds: z.array(z.string().trim().min(1)).min(1, "Elige al menos un trabajador.")
    .max(BULK_ASSIGN_WORKER_POSITION_LIMIT, `Se pueden clasificar hasta ${BULK_ASSIGN_WORKER_POSITION_LIMIT} trabajadores a la vez.`),
  positionId: z.string().trim().min(1, "Elige un cargo."),
  reason: z.string().trim().max(500, "El motivo admite hasta 500 caracteres.").optional(),
})

const BULK_ASSIGN_DEFAULT_REASON = "Clasificación masiva desde Trabajadores"

/**
 * Asigna un mismo cargo a los trabajadores seleccionados en la vista «Sin cargo».
 *
 * El alcance de faena se verifica **por trabajador y todo o nada**: si uno solo
 * está fuera de las faenas de quien opera, no se clasifica a nadie. Lo evalúa el
 * servicio dentro de la transacción y sobre las filas ya bloqueadas, de modo que
 * un traslado concurrente no abre una rendija entre la comprobación y la
 * escritura. El historial de cargos y la auditoría quedan por trabajador.
 */
export async function bulkAssignWorkerPositionAction(
  input: { workerIds: string[]; positionId: string; reason?: string },
): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:workers") }
  catch { return { ok: false, message: "Sin permisos" } }

  const parsed = bulkAssignInputSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la selección." }
  const { workerIds, positionId, reason } = parsed.data

  try {
    const position = await db.query.workerPositions.findFirst({
      columns: { id: true, name: true },
      where: eq(workerPositions.id, positionId),
    })
    if (!position) return { ok: false, message: "El cargo seleccionado no existe." }

    const result = await bulkAssignWorkerPosition({
      workerIds,
      positionId,
      reason: reason || BULK_ASSIGN_DEFAULT_REASON,
      actorUserId: session.user.id,
      actorEmail: session.user.email ?? null,
      source: "admin",
      canAccessWorksite: (worksiteId) => canAccessWorksite(session, worksiteId),
    })

    revalidatePath(REVALIDATE)
    for (const path of POSITION_DEPENDENT_PATHS) revalidatePath(path)

    const changed = result.changed.length
    const unchanged = result.unchanged.length
    const alreadyThere = unchanged > 0
      ? ` ${unchanged} ya ${unchanged === 1 ? "tenía" : "tenían"} ese cargo.`
      : ""
    return {
      ok: true,
      message: changed > 0
        ? `${changed} ${changed === 1 ? "trabajador clasificado" : "trabajadores clasificados"} como ${position.name}.${alreadyThere}`
        : `Nadie cambió: los ${unchanged} trabajadores ya tenían el cargo ${position.name}.`,
      data: { changed: result.changed, unchanged: result.unchanged, positionName: position.name },
    }
  } catch (error) {
    if (error instanceof WorkerPositionDomainError) return { ok: false, message: error.message }
    logger.error("[admin/trabajadores] bulkAssignWorkerPosition", error)
    return { ok: false, message: safeActionMessage(error, "No se pudo asignar el cargo. Inténtalo de nuevo.") }
  }
}

export async function importWorkersFromXlsx(_prev: ActionState, formData: FormData): Promise<ActionState> {
  let session
  try { session = await requirePermission("admin:workers") }
  catch { return { ok: false, message: "Sin permisos" } }

  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) return { ok: false, fieldErrors: { file: ["Selecciona un archivo Excel"] } }
  if (!file.name.toLowerCase().endsWith(".xlsx")) return { ok: false, fieldErrors: { file: ["El archivo debe estar en formato .xlsx"] } }

  const buffer = Buffer.from(await file.arrayBuffer())
  const result = await parseCatalogWorkbook(buffer)
  if (!result.ok) return { ok: false, message: result.errors.join("; ") }

  let created = 0; let updated = 0; let skipped = 0
  const createdPositionIds = new Set<string>()
  const pendingPositionNames = new Set<string>()
  // Estado antes/después de cada fila escrita, para derivar los eventos de
  // entrada a la dotación con la misma regla que el alta manual. Se acumula
  // dentro de la transacción y se consume después del commit.
  const lifecyclePairs: Parameters<typeof importLifecycleEvents>[0][number][] = []

  try {
    await db.transaction(async (tx) => {
      const worksiteScope = worksiteScopeSql(session, worksites.id)
      const visibleWorksites = await tx.query.worksites.findMany({
        columns: { id: true, name: true },
        where: worksiteScope,
      })
      const worksiteByName = new Map(visibleWorksites.map((worksite) => [worksiteMatchKey(worksite.name), worksite.id]))
      const updateIds = result.rows
        .filter((row) => row.decision === "update" && row.existingId)
        .map((row) => row.existingId!)
      const visibleWorkers = updateIds.length > 0
        ? await tx.query.workers.findMany({
            // `worksiteId` e `isActive` viajan además del id para derivar el
            // evento de entrada: una fila que pasa de inactiva a activa es una
            // reincorporación y vuelve a hacer exigible la inducción.
            columns: { id: true, worksiteId: true, isActive: true, positionId: true, position: true },
            where: and(inArray(workers.id, updateIds), worksiteScopeSql(session, workers.worksiteId)),
          })
        : []
      const visibleWorkerIds = new Set(visibleWorkers.map((worker) => worker.id))
      const stateBefore = new Map(visibleWorkers.map((worker) => [worker.id, { worksiteId: worker.worksiteId, isActive: worker.isActive }]))
      const positionBefore = new Map(visibleWorkers.map((worker) => [worker.id, {
        positionId: worker.positionId,
        position: worker.position,
      }]))

      for (const row of result.rows) {
        if (!row.existingId || row.decision !== "update") continue
        if (!visibleWorkerIds.has(row.existingId)) {
          throw new Error(`Fila ${row.rowNumber}: el trabajador indicado no pertenece a una faena de tu alcance`)
        }
      }

      const destinationByRow = new Map<number, string>()
      for (const row of result.rows) {
        if (row.decision !== "create" || !Object.values(row.values).some(Boolean)) continue
        const worksiteName = (row.values["Faena"] ?? "").trim()
        const worksiteId = worksiteByName.get(worksiteMatchKey(worksiteName))
        if (!worksiteId) {
          throw new Error(`Fila ${row.rowNumber}: indica una faena existente y accesible en la columna "Faena"`)
        }
        destinationByRow.set(row.rowNumber, worksiteId)
      }

      // Los cargos se resuelven antes del bucle y en orden estable de clave
      // normalizada. Crear un cargo toma un advisory lock sobre esa clave que
      // dura hasta el commit, así que dos importaciones simultáneas que
      // introdujeran cargos nuevos en orden distinto podían quedar en deadlock
      // y perder la importación entera. Con un orden común no hay ciclo posible.
      const positionInputs = new Map<string, { code?: string; name?: string }>()
      for (const row of result.rows) {
        const v = row.values
        if (!(v["Nombre"] ?? "").trim() && !(v["Apellido"] ?? "").trim()) continue
        const code = v["Código cargo"] ?? v["Codigo cargo"]
        const name = v["Cargo"]
        positionInputs.set(positionCacheKey(code, name), { code, name })
      }
      const resolvedPositions = new Map<string, Awaited<ReturnType<typeof resolveWorkerPosition>>>()
      for (const key of [...positionInputs.keys()].sort()) {
        const resolved = await resolveWorkerPosition(positionInputs.get(key)!, {}, tx)
        resolvedPositions.set(key, resolved)
        if (resolved.created) {
          createdPositionIds.add(resolved.position.id)
          pendingPositionNames.add(resolved.position.name)
        }
      }

      for (const row of result.rows) {
        const v = row.values
        const firstName = (v["Nombre"] ?? "").trim()
        const lastName = (v["Apellido"] ?? "").trim()
        if (!firstName && !lastName) { skipped++; continue }
        const isActive = v["Activo"]?.trim() !== "No"
        const resolvedPosition = resolvedPositions.get(positionCacheKey(v["Código cargo"] ?? v["Codigo cargo"], v["Cargo"]))!

        if (row.decision === "update" && row.existingId) {
          const changed = await tx.update(workers).set({
            rut: (v["RUT"] ?? "").trim() || null,
            firstName, lastName,
            positionId: resolvedPosition.position.id,
            position: resolvedPosition.position.name,
            supervisor: (v["Supervisor"] ?? "").trim() || null,
            prevencionista: (v["Prevencionista"] ?? "").trim() || null,
            isActive,
          }).where(and(eq(workers.id, row.existingId), worksiteScopeSql(session, workers.worksiteId))).returning({ id: workers.id })
          if (changed.length !== 1) {
            throw new Error(`Fila ${row.rowNumber}: el trabajador dejó de pertenecer a una faena de tu alcance`)
          }
          const before = stateBefore.get(row.existingId)
          // La rama de actualización no mueve `worksiteId`, así que la faena de
          // después es la de antes: el único evento posible acá es reincorporar.
          if (before) lifecyclePairs.push({ before, after: { id: row.existingId, worksiteId: before.worksiteId, isActive } })
          const previousPosition = positionBefore.get(row.existingId)
          await recordWorkerPositionChange({
            workerId: row.existingId,
            previousPositionId: previousPosition?.positionId,
            previousPositionLabel: previousPosition?.position,
            nextPosition: resolvedPosition.position,
            source: "import",
            reason: `Cargo importado desde fila ${row.rowNumber}`,
            actorUserId: session.user.id,
          }, tx)
          updated++
        } else {
          const worksiteId = destinationByRow.get(row.rowNumber)
          if (!worksiteId) throw new Error(`Fila ${row.rowNumber}: falta una faena destino accesible`)
          created++
          const newId = nanoid()
          lifecyclePairs.push({ before: null, after: { id: newId, worksiteId, isActive } })
          await tx.insert(workers).values({
            id: newId, rut: (v["RUT"] ?? "").trim() || null,
            firstName, lastName,
            positionId: resolvedPosition.position.id,
            position: resolvedPosition.position.name,
            supervisor: (v["Supervisor"] ?? "").trim() || null,
            prevencionista: (v["Prevencionista"] ?? "").trim() || null,
            worksiteId,
            isActive,
            createdAt: new Date().toISOString(),
          })
          await recordWorkerPositionChange({
            workerId: newId,
            nextPosition: resolvedPosition.position,
            source: "import",
            reason: `Cargo asignado desde fila ${row.rowNumber}`,
            actorUserId: session.user.id,
          }, tx)
        }
      }
    })
    await recordAudit({ userId: session.user.id, userEmail: session.user.email ?? undefined, action: "create", entityType: "worker", entityId: "import_xlsx", newState: { created, updated, skipped } })
    await notifyDotacionChange(importLifecycleEvents(lifecyclePairs), session.user.id)
    revalidatePath(REVALIDATE)
    const reviewSuffix = pendingPositionNames.size > 0
      ? `. Cargos nuevos pendientes de revisión: ${[...pendingPositionNames].join(", ")}`
      : ""
    return {
      ok: true,
      message: `Importados: ${created} creados, ${updated} actualizados, ${skipped} omitidos${reviewSuffix}`,
      data: {
        created,
        updated,
        skipped,
        positionsCreated: createdPositionIds.size,
        pendingPositionNames: [...pendingPositionNames],
      },
    }
  } catch (err) {
    logger.error("[admin/trabajadores] importXlsx", err)
    return { ok: false, message: (err as Error).message }
  }
}

/** Plantilla del importador: las columnas que lee `importWorkersFromXlsx`, más sus instrucciones. */
export async function downloadWorkerImportTemplateAction() {
  try { await requirePermission("admin:workers") }
  catch { return { ok: false as const, message: "Sin permisos" } }
  return {
    ok: true as const,
    data: { base64: await buildImportTemplateBase64(WORKER_IMPORT_TEMPLATE), filename: WORKER_IMPORT_TEMPLATE.filename },
  }
}

/**
 * Lo que el resto de la plataforma tiene que saber cuando cambia la dotación.
 *
 * Va **después** del commit y nunca propaga su error: el trabajador ya está
 * escrito, y un problema del PDTP no puede deshacerlo ni hacer fallar la
 * pantalla de administración.
 *
 * Dos cosas distintas cuelgan de acá. La entrada de una persona abre su
 * inducción (N°15, N°16, N°52). Y la faena que la recibe puede haber cruzado el
 * umbral de dotación que obliga a constituir comité paritario (N°11): el
 * barrido diario lo detectaría igual, pero evaluarlo acá hace que se note el
 * mismo día en que ocurre.
 */
async function notifyDotacionChange(events: WorkerLifecycleEvent[], userId: string): Promise<void> {
  if (events.length === 0) return
  try {
    await onWorkerEnteredDotacion(events, userId)
    await evaluateWorksitePreventiveOrganization(events.map((event) => event.worksiteId))
  } catch (err) {
    logger.error("[admin/trabajadores] no se pudo registrar el cambio de dotación en el PDTP", err)
  }
}

function worksiteMatchKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim()
}
