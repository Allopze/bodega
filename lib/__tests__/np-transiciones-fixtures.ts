import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, asc, desc, eq, sql } from "drizzle-orm"
import path from "node:path"
import { expect } from "vitest"
import * as schema from "@/db/schema"
import type { DB, Tx } from "@/db"
import type { MantEquipmentSnapshot } from "@/db/schema"
import type { SyncPartsNote } from "@/lib/mantencion/contracts"
import { getUserRbacById } from "@/lib/auth/rbac"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { createPartsNote } from "@/lib/services/mantencion/parts-notes/create-manual"
import { createPartsNoteFromDevice } from "@/lib/services/mantencion/parts-notes/create"
import { linkNoteItemsToRequestTx, unlinkNoteItemsFromRequestTx } from "@/lib/services/mantencion/parts-notes/request-link"
import { insertNoteEventTx } from "@/lib/services/mantencion/parts-notes/set-status"
import { registerReceipt } from "@/lib/services/receiving"
import { voidReceipt } from "@/lib/services/receiving-void"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { configureZodLocale } from "@/lib/validation/zod-locale"
import { IDS, seedMantFixtures } from "./mantencion-sync-fixtures"
import { clearNoteHistory } from "./np-history-reset"

/**
 * Banco de pruebas de las transiciones de la nota de pedido y de las notas sin OT (ADR 0001, 2026-11-27): una base PGlite
 * por suite, la semilla de mantención, y los helpers de alta, compra, recepción e historial que comparten
 * `np-transiciones-pglite.test.ts` y `np-sin-ot-pglite.test.ts`. Cada suite declara su propio `vi.mock("@/db")` (hoisted)
 * apuntando a `globalThis.__db`, que este módulo fija al cargar.
 */

export const pg = new PGlite()
export const testDb = drizzle(pg, { schema }) as unknown as DB
;(globalThis as typeof globalThis & { __db?: DB }).__db = testDb

export { createPartsNote, createPartsNoteFromDevice, linkNoteItemsToRequestTx, unlinkNoteItemsFromRequestTx }
export { insertNoteEventTx, registerReceipt, voidReceipt }
export { IDS }

/**
 * Quien aprueba las notas (2026-12-02, ADR 0001 D35): un usuario global con el rol `aprobador_np`, sembrado como lo sembraría
 * `db:sync-rbac`. Jefatura (`IDS.jefe`) NO lo tiene: resuelve, pero no aprueba.
 */
export const APROBADOR_ID = "u-aprobador-np"

/** Semilla de la suite: migraciones completas, mantención, el aprobador de notas y la OT de Javier en Biodiversa. */
export async function setupDatabase(): Promise<void> {
  configureZodLocale()
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  await seedAprobador()
  await testDb.insert(schema.suppliers).values({ id: "sup-tr", name: "Repuestos Tr", rut: "76.000.444-4", isActive: true, createdAt: NOW, updatedAt: NOW })
  await testDb.insert(schema.productCategories).values({ id: "cat-tr", name: "Repuestos TR", slug: "repuestos-tr", isEpp: false, requiresPrevencion: false, sortOrder: 1 })
  await testDb.insert(schema.costCenters).values([
    { id: "cc-tr-bio", code: "CC-TR-BIO", name: "Taller Biodiversa", worksiteId: IDS.wsBio, isActive: true, createdAt: NOW, updatedAt: NOW },
    { id: "cc-tr-cho", code: "CC-TR-CHO", name: "Taller Cholguán", worksiteId: IDS.wsCho, isActive: true, createdAt: NOW, updatedAt: NOW },
  ])
  await insertOt()
  await insertOtCho()
}

/** El rol `aprobador_np` y un usuario global que lo tiene, con los grants que siembra `ensureSystemRbac`. */
async function seedAprobador(): Promise<void> {
  const role = SYSTEM_ROLES.find((entry) => entry.name === "aprobador_np")!
  await testDb.insert(schema.roles).values(role).onConflictDoNothing()
  const grants = SYSTEM_ROLE_PERMISSIONS.filter((grant) => grant.roleId === role.id)
  /* El rol trae grants de otros módulos (p. ej. denunciar en Casos reservados,
   * que tiene todo rol): se siembran sus permisos del catálogo para que la FK
   * no dependa de qué sembró antes cada archivo. */
  const grantedIds = new Set(grants.map((grant) => grant.permissionId))
  await testDb.insert(schema.permissions)
    .values(SYSTEM_PERMISSIONS.filter((permission) => grantedIds.has(permission.id)))
    .onConflictDoNothing()
  await testDb.insert(schema.rolePermissions).values(grants).onConflictDoNothing()
  await testDb.insert(schema.users).values({
    id: APROBADOR_ID, name: "Alexis Morales", email: `${APROBADOR_ID}@chome.test`, hashedPassword: "hash",
    isActive: true, createdAt: NOW, updatedAt: NOW,
  })
  await testDb.insert(schema.userRoles).values({ userId: APROBADOR_ID, roleId: role.id })
}

/**
 * Sin administradores de contrato que aprueben: la aprobación queda en el rol global `aprobador_np` (el respaldo de las faenas
 * que no tienen administrador, ADR 0001 D41). Devuelve cómo dejarlo como estaba.
 */
export async function withoutLocalApprovers(): Promise<() => Promise<void>> {
  const grant = and(eq(schema.rolePermissions.roleId, "rol-admin-contrato"), eq(schema.rolePermissions.permissionId, "p-mant-np-approve"))
  const removed = await testDb.delete(schema.rolePermissions).where(grant).returning()
  expect(removed).toHaveLength(1)
  return async () => { await testDb.insert(schema.rolePermissions).values(removed) }
}

export const NOW = "2026-11-27T10:00:00.000Z"
export const OT_ID = "ot-tr-1"
export const SNAPSHOT: MantEquipmentSnapshot = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" }
export const MIGRATION_0405 = path.resolve(process.cwd(), "db/migrations/0405_friendly_vampiro.sql")

export async function contextOf(userId: string, mutate?: (permissions: string[]) => string[]) {
  const rbac = (await getUserRbacById(userId, true))!
  return {
    userName: rbac.name, deviceId: "dev-test-tr", credentialId: "cred-test-tr",
    viewer: {
      userId: rbac.id, email: rbac.email, permissions: mutate ? mutate([...rbac.permissions]) : rbac.permissions,
      worksiteIds: rbac.worksiteIds, isGlobal: rbac.isGlobal,
    },
  }
}
export const viewerOf = async (userId: string, mutate?: (permissions: string[]) => string[]) => (await contextOf(userId, mutate)).viewer

/** La OT de Cholguán (equipo KA-200, de su faena), asignada a su mecánico: para las notas de esa faena. */
export const OT_CHO_ID = "ot-tr-cho"
export async function insertOtCho() {
  await testDb.insert(schema.mantWorkOrders).values({
    id: OT_CHO_ID, folio: "OT-TR-CHO", vehicleId: IDS.truckCho, worksiteId: IDS.wsCho,
    equipmentSnapshot: { ...SNAPSHOT, code: "KA-200", plate: "BCDF-12", worksite: "Cholguán" },
    repair: true, maintenance: false, requestDate: "2026-11-01", requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    repairDescription: "Fuga en el circuito de frenos", status: "en_ejecucion",
    assignedToUserId: IDS.mecCho, assignedByUserId: IDS.jefe, assignedAt: "2026-11-01T12:00:00Z",
    workshopKind: "interno", workshopEntryAt: "2026-11-02T08:00:00Z", estimatedDeliveryDate: "2026-12-31",
    startedAt: "2026-11-02T08:00:00Z", startedByUserId: IDS.mecCho,
  })
}

export async function insertOt() {
  await testDb.insert(schema.mantWorkOrders).values({
    id: OT_ID, folio: "OT-TR-1", vehicleId: IDS.truckBio, worksiteId: IDS.wsBio, equipmentSnapshot: SNAPSHOT,
    repair: true, maintenance: false, requestDate: "2026-11-01", requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    repairDescription: "Fuga hidráulica en la pluma", status: "en_ejecucion",
    assignedToUserId: IDS.mecBio, assignedByUserId: IDS.jefe, assignedAt: "2026-11-01T12:00:00Z",
    workshopKind: "interno", workshopEntryAt: "2026-11-02T08:00:00Z", estimatedDeliveryDate: "2026-12-31",
    startedAt: "2026-11-02T08:00:00Z", startedByUserId: IDS.mecBio,
  })
}

let productSeq = 0
export async function makeProduct(name: string): Promise<string> {
  productSeq += 1
  const id = `p-tr-${productSeq}`
  await testDb.insert(schema.products).values({
    id, sku: `REP-TR-${productSeq}`, name, categoryId: "cat-tr", unitOfMeasure: "unidad", isSparePart: true,
    partNumber: `PN-TR-${productSeq}`, isActive: true, createdAt: NOW, updatedAt: NOW,
  })
  return id
}

/** Un ingreso directo a la faena (stock existente), para que la reserva o el repuesto tengan de dónde salir. */
export async function ingress(productId: string, quantity: number) {
  await testDb.insert(schema.worksiteStock).values({ id: `ws-stock-${productId}`, worksiteId: IDS.wsBio, productId, quantity, updatedAt: NOW })
}

let opSeq = 0
export const opId = () => `op-tr-${++opSeq}-${crypto.randomUUID()}`

/** Nota desde el teléfono: con OT (lo de siempre) o sin OT (`worksiteId`). */
export function phoneNote(overrides: Partial<SyncPartsNote> = {}): SyncPartsNote {
  return {
    id: crypto.randomUUID(), destination: "faena", workOrderId: OT_ID, deviceId: crypto.randomUUID(), appVersion: "test", createdAt: NOW,
    equipmentStopped: false, notes: null,
    lines: [
      { description: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad", partNumber: "FA-1", productId: null },
      { description: "Aceite hidráulico", quantity: 20, unitOfMeasure: "litro", partNumber: null, productId: null },
    ],
    ...overrides,
  }
}

type NoteIds = { noteId: string; code: string; itemIds: string[] }

export async function itemsOf(noteId: string): Promise<string[]> {
  const rows = await testDb.select({ id: schema.mantPartsNoteItems.id }).from(schema.mantPartsNoteItems)
    .where(eq(schema.mantPartsNoteItems.noteId, noteId)).orderBy(asc(schema.mantPartsNoteItems.sortOrder))
  return rows.map((row) => row.id)
}

/** Alta desde el teléfono con OT (la NP es de Javier, mecánico asignado). */
export async function phoneOtNote(overrides: Partial<SyncPartsNote> = {}): Promise<NoteIds> {
  const result = await createPartsNoteFromDevice(phoneNote(overrides), await contextOf(IDS.mecBio))
  expect(result.status).toBe(200)
  if (!result.body.ok) throw new Error(result.body.message)
  return { noteId: result.body.noteId, code: result.body.code, itemIds: await itemsOf(result.body.noteId) }
}

/**
 * La OT en la que pide quien pide (ADR 0001, D35: una NP nace de una OT que está asignada a quien pide, o que administra
 * jefatura). Jefatura usa la OT de la faena; cualquier otro solicitante recibe una OT suya, abierta en esa faena, creada una
 * vez por persona y faena.
 */
const requesterOts = new Map<string, string>()
let requesterOtSeq = 0
export async function otFor(requesterId: string, worksiteId: string): Promise<string> {
  if (requesterId === IDS.jefe) return worksiteId === IDS.wsCho ? OT_CHO_ID : OT_ID
  if (requesterId === IDS.mecBio && worksiteId === IDS.wsBio) return OT_ID
  if (requesterId === IDS.mecCho && worksiteId === IDS.wsCho) return OT_CHO_ID
  const key = `${requesterId}|${worksiteId}`
  const known = requesterOts.get(key)
  if (known) return known
  requesterOtSeq += 1
  const id = `ot-tr-req-${requesterOtSeq}`
  await testDb.insert(schema.mantWorkOrders).values({
    id, folio: `OT-TR-REQ-${requesterOtSeq}`, vehicleId: worksiteId === IDS.wsCho ? IDS.truckCho : IDS.machineBio, worksiteId,
    // Un equipo de la faena que no es el camión de las pruebas: así los filtros por equipo de la bandeja no cambian.
    equipmentSnapshot: worksiteId === IDS.wsCho ? { ...SNAPSHOT, code: "KA-200", plate: "BCDF-12", worksite: "Cholguán" } : { ...SNAPSHOT, code: "MQ-01", plate: "MQ-01", type: "Máquina", unit: "h" },
    repair: true, maintenance: false, requestDate: "2026-11-01", requestedByUserId: IDS.jefe, requesterName: "Alexis Morales",
    repairDescription: "Reparación de prueba", status: "en_ejecucion",
    assignedToUserId: requesterId, assignedByUserId: IDS.jefe, assignedAt: "2026-11-01T12:00:00Z",
    workshopKind: "interno", workshopEntryAt: "2026-11-02T08:00:00Z", estimatedDeliveryDate: "2026-12-31",
    startedAt: "2026-11-02T08:00:00Z", startedByUserId: requesterId,
  })
  requesterOts.set(key, id)
  return id
}

/** Alta desde la web, con la OT en la que pide quien pide (la de la semilla para jefatura y para Javier). */
export async function manualNote(lines: Array<{ description: string; quantity?: number; productId?: string | null; chargeVehicleId?: string; chargeCostCenterId?: string; suggestedSupplierId?: string }> = [{ description: "Filtro de aceite", quantity: 2 }], viewerId: string = IDS.jefe): Promise<NoteIds> {
  const result = await createPartsNote(await viewerOf(viewerId), {
    clientOpId: opId(), worksiteId: IDS.wsBio, workOrderId: await otFor(viewerId, IDS.wsBio), urgent: false,
    lines: lines.map((line) => ({ unitOfMeasure: "unidad", quantity: 2, ...line })),
  })
  if (!result.ok) throw new Error(result.message)
  return { noteId: result.noteId, code: result.code, itemIds: await itemsOf(result.noteId) }
}

/** Las columnas de una nota, con su OT (o sin ella) y el marcador de legado. */
export function noteValues(overrides: Partial<typeof schema.mantPartsNotes.$inferInsert> = {}) {
  const seq = crypto.randomUUID().slice(0, 8)
  return {
    id: `np-tr-${seq}`, code: `NP-TR-${seq}`, workOrderId: null, vehicleId: null, worksiteId: IDS.wsBio,
    requestedByUserId: IDS.mecBio, requestedByName: null, deviceId: null, clientOpId: null, externalRef: null,
    legacyWithoutWorkOrder: false, equipmentStopped: false, urgent: false, notes: null, status: "enviada",
    createdAt: NOW, updatedAt: NOW, ...overrides,
  }
}

/** Una NP de antes de 2026-12-02, sin OT y sin folio de origen: un pedido de taller, con una línea pendiente. */
export async function insertLegacyNote(overrides: Partial<typeof schema.mantPartsNotes.$inferInsert> = {}) {
  const values = noteValues({ legacyWithoutWorkOrder: true, ...overrides })
  await testDb.insert(schema.mantPartsNotes).values(values)
  await testDb.insert(schema.mantPartsNoteItems).values({
    id: `${values.id}-i1`, noteId: values.id, description: "Correa de ventilador", quantity: 1, unitOfMeasure: "unidad",
    resolution: "pendiente", sortOrder: 0, createdAt: NOW,
  })
  await testDb.insert(schema.mantPartsNoteEvents).values({
    id: `${values.id}-e1`, noteId: values.id, kind: "creada", fromStatus: null, toStatus: "enviada", actorUserId: values.requestedByUserId, createdAt: NOW,
  })
  return { noteId: values.id, code: values.code, itemId: `${values.id}-i1` }
}

/**
 * Un pedido de taller de ANTES de 2026-12-02, sin OT: la misma forma que `manualNote`, con el marcador de legado. Sólo para
 * probar lo que una nota histórica sigue pudiendo hacer (comprarse, recibirse, avisar): ya no se crea así.
 */
export async function legacyNote(lines: Array<{ description: string; quantity?: number; productId?: string | null; chargeVehicleId?: string; chargeCostCenterId?: string; suggestedSupplierId?: string }> = [{ description: "Filtro de aceite", quantity: 2 }], requestedByUserId: string = IDS.jefe, overrides: Partial<typeof schema.mantPartsNotes.$inferInsert> = {}): Promise<NoteIds> {
  const values = noteValues({ legacyWithoutWorkOrder: true, requestedByUserId, clientOpId: opId(), ...overrides })
  await testDb.insert(schema.mantPartsNotes).values(values)
  await testDb.insert(schema.mantPartsNoteItems).values(lines.map((line, index) => ({
    id: `${values.id}-i${index + 1}`, noteId: values.id, description: line.description, quantity: line.quantity ?? 2,
    unitOfMeasure: (line as { unitOfMeasure?: string }).unitOfMeasure ?? "unidad", partNumber: (line as { partNumber?: string | null }).partNumber ?? null,
    productId: line.productId ?? null, chargeVehicleId: line.chargeVehicleId ?? null, chargeCostCenterId: line.chargeCostCenterId ?? null,
    suggestedSupplierId: line.suggestedSupplierId ?? null, resolution: "pendiente", sortOrder: index, createdAt: NOW,
  })))
  await testDb.insert(schema.mantPartsNoteEvents).values({
    id: `${values.id}-e1`, noteId: values.id, kind: "creada", fromStatus: null, toStatus: "enviada", actorUserId: requestedByUserId, createdAt: NOW,
  })
  return { noteId: values.id, code: values.code, itemIds: await itemsOf(values.id) }
}

/** Drizzle envuelve el error del motor: el texto útil (el del trigger o el CHECK) viene en `cause`. */
export async function expectDbError(run: () => Promise<unknown>, pattern: RegExp): Promise<void> {
  const error = await run().then(() => null, (caught: unknown) => caught)
  expect(error, "debía fallar").toBeInstanceOf(Error)
  const cause = (error as { cause?: { message?: string } }).cause
  expect(`${(error as Error).message} ${cause?.message ?? ""}`).toMatch(pattern)
}

export const noteRow = async (noteId: string) => (await testDb.select().from(schema.mantPartsNotes).where(eq(schema.mantPartsNotes.id, noteId)))[0]!
export const itemRow = async (itemId: string) => (await testDb.select().from(schema.mantPartsNoteItems).where(eq(schema.mantPartsNoteItems.id, itemId)))[0]!
export const eventsOf = (noteId: string) => testDb.select().from(schema.mantPartsNoteEvents)
  .where(eq(schema.mantPartsNoteEvents.noteId, noteId)).orderBy(asc(schema.mantPartsNoteEvents.seq))

/** La invariante del historial: el estado de la nota es el `to_status` de su último evento. Devuelve el estado. */
export async function expectInvariant(noteId: string): Promise<string> {
  const note = await noteRow(noteId)
  const [last] = await testDb.select({ toStatus: schema.mantPartsNoteEvents.toStatus }).from(schema.mantPartsNoteEvents)
    .where(eq(schema.mantPartsNoteEvents.noteId, noteId)).orderBy(desc(schema.mantPartsNoteEvents.seq)).limit(1)
  expect(last?.toStatus, `la nota ${note.code} debe estar en su último evento`).toBe(note.status)
  return note.status
}

/** Lo que hace una acción fallida: no escribe ni estado ni evento. Devuelve el mensaje. */
export async function refused(run: () => Promise<{ ok: boolean; message?: string; field?: string }>, noteId: string): Promise<{ message: string; field?: string }> {
  const before = (await eventsOf(noteId)).length
  const statusBefore = (await noteRow(noteId)).status
  const result = await run()
  expect(result.ok).toBe(false)
  expect((await eventsOf(noteId)).length).toBe(before)
  expect((await noteRow(noteId)).status).toBe(statusBefore)
  return { message: result.message ?? "", ...(result.field ? { field: result.field } : {}) }
}

let requestSeq = 0
/** Una solicitud de repuestos que compra la línea (sin OT si la línea no tiene OT). */
export async function requestFor(noteItemId: string, status = "approved") {
  requestSeq += 1
  const requestId = `req-tr-${requestSeq}`
  const itemId = `rqi-tr-${requestSeq}`
  // Como el envío real (`prefill`): la línea de la solicitud lleva la OT de la nota, si la tiene; así la llegada reserva para ella.
  const [owner] = await testDb.select({ workOrderId: schema.mantPartsNotes.workOrderId, vehicleId: schema.mantPartsNotes.vehicleId }).from(schema.mantPartsNoteItems)
    .innerJoin(schema.mantPartsNotes, eq(schema.mantPartsNotes.id, schema.mantPartsNoteItems.noteId))
    .where(eq(schema.mantPartsNoteItems.id, noteItemId)).limit(1)
  await testDb.insert(schema.purchaseRequests).values({
    id: requestId, code: `SOL-TR-${requestSeq}`, worksiteId: IDS.wsBio, requesterId: IDS.jefe, requestType: "repuestos", urgency: "high", status: "submitted",
  })
  await testDb.insert(schema.purchaseRequestItems).values({
    id: itemId, requestId, productNameFree: "Filtro de aceite", quantity: 2, unitOfMeasure: "unidad", status, partsNoteItemId: noteItemId,
    workOrderId: owner?.workOrderId ?? null, vehicleId: owner?.vehicleId ?? null,
  })
  return { requestId, itemId }
}

/** La OC que compra esa solicitud, enviada al proveedor, lista para recibirse en faena. */
export async function orderFor(requestItemId: string, productId: string | null, quantity: number) {
  requestSeq += 1
  const orderId = `oc-tr-${requestSeq}`
  const ocItemId = `ocitem-tr-${requestSeq}`
  await testDb.insert(schema.purchaseOrders).values({
    id: orderId, code: `OC-TR-${requestSeq}`, worksiteId: IDS.wsBio, supplierId: "sup-tr", createdBy: IDS.jefe,
    status: "sent", deliveryMode: "directo_faena", createdAt: NOW, updatedAt: NOW,
  })
  await testDb.insert(schema.purchaseOrderItems).values({
    id: ocItemId, purchaseOrderId: orderId, requestItemId, productId, quantity, unitOfMeasure: "unidad", sortOrder: 0,
  })
  return { orderId, ocItemId }
}

export const link = (noteItemId: string, requestItemId: string) => testDb.transaction((raw) => linkNoteItemsToRequestTx(raw as unknown as Tx, {
  links: [{ noteItemId, requestItemId }], actorUserId: IDS.jefe,
}))

export async function resetState() {
  await clearNoteHistory(testDb)
  for (const table of [
    schema.notifications, schema.auditLog, schema.rateLimits, schema.receipts, schema.receiptItems,
    schema.purchaseOrderItems, schema.purchaseOrders, schema.purchaseRequestItems, schema.purchaseRequests,
    schema.mantPartsAllocationSources, schema.mantPartsAllocations, schema.mantPartsNotes,
  ]) await testDb.delete(table)
  await testDb.delete(schema.mantWorkOrderEvents).where(sql`true`)
}


export async function stockIn(productId: string): Promise<number> {
  const [row] = await testDb.select({ quantity: schema.worksiteStock.quantity }).from(schema.worksiteStock)
    .where(and(eq(schema.worksiteStock.worksiteId, IDS.wsBio), eq(schema.worksiteStock.productId, productId)))
  return Number(row?.quantity ?? 0)
}
