import { and, eq, inArray, isNull, sql } from "drizzle-orm"
import { db, type DB, type Tx } from "@/db"
import {
  pdtpAccreditationBindings,
  pdtpActivityInstrumentLinks,
  pdtpCatalogActivities,
  preventionCampaigns,
  preventionEmergencyPlans,
  preventionInspectionTemplates,
  preventionTrainingCatalogItems,
  sstDocumentTypes,
} from "@/db/schema"
import { nanoid } from "@/lib/id"
import { pdtpCatalogActivityIdForLegacyNumber } from "@/lib/services/pdtp-adapters/catalog-activities-2026"

import {
  PDTP_BINDING_EVENT_TYPES,
  pdtpInstrumentKey,
  type PdtpBindingEventType,
  type PdtpInstrumentRef,
} from "./instrument-links-contract"

export { PDTP_BINDING_EVENT_TYPES }
export type { PdtpBindingEventType }
type Client = DB | Tx

export type PdtpBindingScope = "catalog" | "linked"

/**
 * Compatibilidades de las fuentes dadas.
 *
 * Por omisión sólo devuelve las de alcance `catalog`: es lo que muestran y
 * reescriben los selectores de catálogo de los submódulos (plantillas, planes,
 * tipos documentales, campañas). Una fila `linked` nace de vincular una
 * actividad concreta y no es una selección del catálogo: si apareciera en esos
 * selectores, guardarlos la promovería a catálogo sin que nadie lo decidiera.
 * Quien necesite ambas lo pide con `applicationScope: "all"`.
 */
export async function listPdtpAccreditationBindings(input: {
  sourceType: string
  sourceIds: string[]
  applicationScope?: PdtpBindingScope | "all"
}, client: Client = db) {
  if (input.sourceIds.length === 0) return []
  const scope = input.applicationScope ?? "catalog"
  return client.select({
    id: pdtpAccreditationBindings.id,
    sourceType: pdtpAccreditationBindings.sourceType,
    sourceId: pdtpAccreditationBindings.sourceId,
    eventType: pdtpAccreditationBindings.eventType,
    catalogActivityId: pdtpAccreditationBindings.catalogActivityId,
    isActive: pdtpAccreditationBindings.isActive,
    applicationScope: pdtpAccreditationBindings.applicationScope,
  }).from(pdtpAccreditationBindings).where(and(
    eq(pdtpAccreditationBindings.sourceType, input.sourceType),
    inArray(pdtpAccreditationBindings.sourceId, [...new Set(input.sourceIds)]),
    scope === "all" ? undefined : eq(pdtpAccreditationBindings.applicationScope, scope),
  ))
}

/** Actividades de catálogo que el instrumento acredita en TODO programa: sólo bindings activos de alcance `catalog`. */
export async function resolvePdtpBindingCatalogIds(input: {
  sourceType: string
  sourceId: string
  eventType: PdtpBindingEventType
}, client: Client = db): Promise<string[]> {
  const rows = await client.select({ catalogActivityId: pdtpAccreditationBindings.catalogActivityId })
    .from(pdtpAccreditationBindings)
    .where(and(
      eq(pdtpAccreditationBindings.sourceType, input.sourceType),
      eq(pdtpAccreditationBindings.sourceId, input.sourceId),
      eq(pdtpAccreditationBindings.eventType, input.eventType),
      eq(pdtpAccreditationBindings.isActive, true),
      eq(pdtpAccreditationBindings.applicationScope, "catalog"),
    ))
  return rows.map((row) => row.catalogActivityId)
}

export type PdtpAccreditationTarget = {
  catalogActivityIds?: string[]
  activityNumbers?: number[]
  /** Compatibilidades activas de ambos alcances: el motor las cruza con los vínculos operativos. */
  instrumentBindingIds: string[]
}

/**
 * Qué actividades puede acreditar un hecho de este instrumento.
 *
 * - `catalogActivityIds`: sólo los bindings activos de alcance `catalog`.
 * - `instrumentBindingIds`: todos los bindings activos (`catalog` y `linked`);
 *   el motor los usa para encontrar los vínculos operativos abiertos.
 * - `activityNumbers`: los números heredados de la fuente, **sólo** si la fuente
 *   y el evento nunca tuvieron una fila de binding (activa o no). Quitar el
 *   último vínculo no los revive: «sin acreditación» es una decisión, no un
 *   olvido. Nunca vienen números y catálogo a la vez.
 */
export async function resolvePdtpAccreditationTarget(input: {
  sourceType: string
  sourceId: string
  eventType: PdtpBindingEventType
  legacyActivityNumbers?: number[] | null
}, client: Client = db): Promise<PdtpAccreditationTarget> {
  const rows = await client.select({
    id: pdtpAccreditationBindings.id,
    catalogActivityId: pdtpAccreditationBindings.catalogActivityId,
    isActive: pdtpAccreditationBindings.isActive,
    applicationScope: pdtpAccreditationBindings.applicationScope,
  }).from(pdtpAccreditationBindings).where(and(
    eq(pdtpAccreditationBindings.sourceType, input.sourceType),
    eq(pdtpAccreditationBindings.sourceId, input.sourceId),
    eq(pdtpAccreditationBindings.eventType, input.eventType),
  ))
  if (rows.length === 0) {
    const activityNumbers = Array.isArray(input.legacyActivityNumbers) ? input.legacyActivityNumbers : []
    return activityNumbers.length > 0 ? { activityNumbers, instrumentBindingIds: [] } : { instrumentBindingIds: [] }
  }
  const active = rows.filter((row) => row.isActive)
  const catalogActivityIds = active.filter((row) => row.applicationScope === "catalog").map((row) => row.catalogActivityId)
  return {
    ...(catalogActivityIds.length > 0 ? { catalogActivityIds } : {}),
    instrumentBindingIds: active.map((row) => row.id),
  }
}

/**
 * Bloqueo por instrumento y evento, retenido hasta el final de la transacción.
 * Lo toman tanto quien reemplaza el conjunto de catálogo como quien crea o
 * reutiliza la compatibilidad de un vínculo: así un selector de catálogo no
 * desactiva un binding que un vínculo concurrente está reutilizando (ni al
 * revés), y dos primeros vínculos no materializan dos veces los números.
 */
async function lockInstrumentBindings(client: Client, instrument: PdtpInstrumentRef): Promise<void> {
  await client.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`pdtp-binding:${pdtpInstrumentKey(instrument)}`}))`)
}

async function assertCatalogSelectionAllowed(
  input: { sourceType: string; sourceId: string; eventType: PdtpBindingEventType },
  ids: string[],
  client: Client,
) {
  if (ids.length === 0) return
  const existing = await client.select({ id: pdtpCatalogActivities.id }).from(pdtpCatalogActivities)
    .where(inArray(pdtpCatalogActivities.id, ids))
  if (existing.length !== ids.length) throw new Error("Una o más actividades de catálogo no existen.")
  const retired = await client.select({ id: pdtpCatalogActivities.id }).from(pdtpCatalogActivities)
    .where(and(inArray(pdtpCatalogActivities.id, ids), eq(pdtpCatalogActivities.status, "retired")))
  const currentlyLinked = new Set(await resolvePdtpBindingCatalogIds(input, client))
  if (retired.some((row) => !currentlyLinked.has(row.id))) {
    throw new Error("Una actividad retirada no puede seleccionarse nuevamente.")
  }
}

/**
 * Reemplaza el conjunto de alcance `catalog` de un instrumento y evento (lo que
 * eligen los selectores de plantillas, planes, campañas y tipos documentales).
 *
 * Es una diferencia, no un borrado total:
 *
 * - Lo que falta se agrega; si ya existía como `linked` se promueve a `catalog`
 *   (la persona decidió que aplique en todo programa).
 * - Lo que sale y tiene vínculos operativos abiertos baja a `linked`: sigue
 *   activo para esos vínculos, pero deja de aplicar por catálogo.
 * - Lo que sale sin vínculos abiertos se desactiva.
 * - Las filas `linked` que no se mencionan no se tocan.
 */
export async function replacePdtpAccreditationBindings(input: {
  sourceType: string
  sourceId: string
  eventType: PdtpBindingEventType
  catalogActivityIds: string[]
  updatedByUserId?: string
}, client: Client = db): Promise<string[]> {
  // El bloqueo es de transacción: sin una abierta no retendría nada. Quien llama dentro de la suya (lo normal)
  // conserva su transacción; si llega sin ella, se abre aquí.
  if (client === db) return db.transaction((tx) => replacePdtpAccreditationBindings(input, tx))
  await lockInstrumentBindings(client, input)
  const ids = [...new Set(input.catalogActivityIds.map((id) => id.trim()).filter(Boolean))]
  await assertCatalogSelectionAllowed(input, ids, client)

  const now = new Date().toISOString()
  const rows = await client.select({
    id: pdtpAccreditationBindings.id,
    catalogActivityId: pdtpAccreditationBindings.catalogActivityId,
    isActive: pdtpAccreditationBindings.isActive,
    applicationScope: pdtpAccreditationBindings.applicationScope,
  }).from(pdtpAccreditationBindings).where(and(
    eq(pdtpAccreditationBindings.sourceType, input.sourceType),
    eq(pdtpAccreditationBindings.sourceId, input.sourceId),
    eq(pdtpAccreditationBindings.eventType, input.eventType),
  ))
  const byCatalogId = new Map(rows.map((row) => [row.catalogActivityId, row]))
  const wanted = new Set(ids)

  for (const catalogActivityId of ids) {
    const existing = byCatalogId.get(catalogActivityId)
    if (!existing) {
      await client.insert(pdtpAccreditationBindings).values({
        id: `pdtp-binding-${nanoid()}`,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        eventType: input.eventType,
        catalogActivityId,
        isActive: true,
        applicationScope: "catalog",
        createdByUserId: input.updatedByUserId ?? null,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [pdtpAccreditationBindings.sourceType, pdtpAccreditationBindings.sourceId, pdtpAccreditationBindings.eventType, pdtpAccreditationBindings.catalogActivityId],
        set: { isActive: true, applicationScope: "catalog", updatedAt: now },
      })
      continue
    }
    if (existing.isActive && existing.applicationScope === "catalog") continue
    await client.update(pdtpAccreditationBindings)
      .set({ isActive: true, applicationScope: "catalog", updatedAt: now })
      .where(eq(pdtpAccreditationBindings.id, existing.id))
  }

  const leaving = rows.filter((row) => row.applicationScope === "catalog" && row.isActive && !wanted.has(row.catalogActivityId))
  if (leaving.length > 0) {
    const withOpenLinks = await client.select({ bindingId: pdtpActivityInstrumentLinks.bindingId })
      .from(pdtpActivityInstrumentLinks)
      .where(and(
        inArray(pdtpActivityInstrumentLinks.bindingId, leaving.map((row) => row.id)),
        isNull(pdtpActivityInstrumentLinks.validUntil),
      ))
      .groupBy(pdtpActivityInstrumentLinks.bindingId)
    const stillUsed = new Set(withOpenLinks.map((row) => row.bindingId))
    const toLinked = leaving.filter((row) => stillUsed.has(row.id)).map((row) => row.id)
    const toInactive = leaving.filter((row) => !stillUsed.has(row.id)).map((row) => row.id)
    if (toLinked.length > 0) {
      await client.update(pdtpAccreditationBindings)
        .set({ applicationScope: "linked", updatedAt: now })
        .where(inArray(pdtpAccreditationBindings.id, toLinked))
    }
    if (toInactive.length > 0) {
      await client.update(pdtpAccreditationBindings)
        .set({ isActive: false, updatedAt: now })
        .where(inArray(pdtpAccreditationBindings.id, toInactive))
    }
  }
  return ids
}

/* ── Compatibilidad creada al vincular ─────────────────────────────────── */

/**
 * Números de actividad que la fuente declaraba antes de tener bindings. Cada
 * módulo de origen los guarda en su propia columna; esta lectura los junta para
 * poder materializarlos al crear el primer binding.
 */
export async function loadPdtpLegacyActivityNumbers(client: Client, instrument: PdtpInstrumentRef): Promise<number[]> {
  const { sourceType, sourceId, eventType } = instrument
  let raw: unknown = null
  if (sourceType === "inspeccion") {
    const [row] = await client.select({
      execute: preventionInspectionTemplates.pdtpActivityNumbers,
      review: preventionInspectionTemplates.pdtpReviewActivityNumbers,
    }).from(preventionInspectionTemplates).where(eq(preventionInspectionTemplates.id, sourceId)).limit(1)
    raw = eventType === "review" ? row?.review : eventType === "execute" ? row?.execute : null
  } else if (sourceType === "emergencia") {
    const [row] = await client.select({ numbers: preventionEmergencyPlans.pdtpActivityNumbers })
      .from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, sourceId)).limit(1)
    raw = eventType === "complete_drill" ? row?.numbers : null
  } else if (sourceType === "documento") {
    const [row] = await client.select({
      publish: sstDocumentTypes.pdtpActivityNumbers,
      acknowledge: sstDocumentTypes.pdtpAcknowledgmentActivityNumbers,
    }).from(sstDocumentTypes).where(eq(sstDocumentTypes.id, sourceId)).limit(1)
    raw = eventType === "publish" ? row?.publish : eventType === "acknowledge" ? row?.acknowledge : null
  } else if (sourceType === "capacitacion_ocurrencia") {
    const [row] = await client.select({ numbers: preventionTrainingCatalogItems.pdtpActivityNumbers })
      .from(preventionTrainingCatalogItems).where(eq(preventionTrainingCatalogItems.id, sourceId)).limit(1)
    raw = eventType === "close" ? row?.numbers : null
  } else if (sourceType === "campana") {
    const [row] = await client.select({ numbers: preventionCampaigns.pdtpActivityNumbers })
      .from(preventionCampaigns).where(eq(preventionCampaigns.id, sourceId)).limit(1)
    raw = eventType === "close" ? row?.numbers : null
  }
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.filter((value): value is number => Number.isInteger(value) && value > 0))]
}

/** Número heredado → identidad de catálogo (puente del primer despliegue), sólo si existe y no está retirada. */
async function legacyNumbersToCatalogIds(client: Client, numbers: number[]): Promise<string[]> {
  const candidates: string[] = []
  for (const n of numbers) {
    try {
      candidates.push(pdtpCatalogActivityIdForLegacyNumber(n))
    } catch {
      // Sin identidad de catálogo: no hay a qué enlazar y el número queda sin materializar.
    }
  }
  if (candidates.length === 0) return []
  const unique = [...new Set(candidates)]
  const rows = await client.select({ id: pdtpCatalogActivities.id }).from(pdtpCatalogActivities).where(and(
    inArray(pdtpCatalogActivities.id, unique),
    inArray(pdtpCatalogActivities.status, ["draft", "active"]),
  ))
  const valid = new Set(rows.map((row) => row.id))
  return unique.filter((id) => valid.has(id))
}

/**
 * Compatibilidad que sostiene un vínculo operativo: devuelve el id del binding
 * del instrumento para esa actividad de catálogo, creándolo si hace falta.
 *
 * - Si la fila existe se reutiliza. Inactiva: se reactiva como `linked` (no
 *   amplía su alcance). Activa: conserva el alcance que tenía; un binding
 *   `catalog` existente se reutiliza tal cual.
 * - Si es la PRIMERA fila de esa fuente y evento y la fuente tenía números
 *   heredados, antes se materializan como bindings `catalog`: crear el primer
 *   binding apaga el respaldo por número (`resolvePdtpAccreditationTarget`), y
 *   sin esta copia el instrumento dejaría de acreditar lo que acreditaba.
 * - Un binding nuevo nace `linked`.
 *
 * Debe llamarse dentro de la transacción del vínculo.
 */
export async function ensurePdtpCompatibilityBindingTx(tx: Tx, input: {
  instrument: PdtpInstrumentRef
  catalogActivityId: string
  actorUserId: string
}): Promise<string> {
  const { instrument, catalogActivityId, actorUserId } = input
  // Mismo bloqueo que `replacePdtpAccreditationBindings`: ver `lockInstrumentBindings`.
  await lockInstrumentBindings(tx, instrument)

  const read = () => tx.select({
    id: pdtpAccreditationBindings.id,
    catalogActivityId: pdtpAccreditationBindings.catalogActivityId,
    isActive: pdtpAccreditationBindings.isActive,
    applicationScope: pdtpAccreditationBindings.applicationScope,
  }).from(pdtpAccreditationBindings).where(and(
    eq(pdtpAccreditationBindings.sourceType, instrument.sourceType),
    eq(pdtpAccreditationBindings.sourceId, instrument.sourceId),
    eq(pdtpAccreditationBindings.eventType, instrument.eventType),
  ))

  const now = new Date().toISOString()
  let rows = await read()

  if (rows.length === 0) {
    const legacy = await legacyNumbersToCatalogIds(tx, await loadPdtpLegacyActivityNumbers(tx, instrument))
    if (legacy.length > 0) {
      await tx.insert(pdtpAccreditationBindings).values(legacy.map((legacyCatalogId) => ({
        id: `pdtp-binding-${nanoid()}`,
        sourceType: instrument.sourceType,
        sourceId: instrument.sourceId,
        eventType: instrument.eventType,
        catalogActivityId: legacyCatalogId,
        isActive: true,
        applicationScope: "catalog" as const,
        createdByUserId: actorUserId,
        createdAt: now,
        updatedAt: now,
      }))).onConflictDoNothing()
      rows = await read()
    }
  }

  const existing = rows.find((row) => row.catalogActivityId === catalogActivityId)
  if (existing) {
    if (!existing.isActive) {
      await tx.update(pdtpAccreditationBindings)
        .set({ isActive: true, applicationScope: "linked", updatedAt: now })
        .where(eq(pdtpAccreditationBindings.id, existing.id))
    }
    return existing.id
  }

  const id = `pdtp-binding-${nanoid()}`
  await tx.insert(pdtpAccreditationBindings).values({
    id,
    sourceType: instrument.sourceType,
    sourceId: instrument.sourceId,
    eventType: instrument.eventType,
    catalogActivityId,
    isActive: true,
    applicationScope: "linked",
    createdByUserId: actorUserId,
    createdAt: now,
    updatedAt: now,
  })
  return id
}
