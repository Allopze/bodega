import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { and, eq } from "drizzle-orm"
import { describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error — PGlite es estructuralmente compatible en runtime.
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/can", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/auth/can")>(),
  guardPermission: vi.fn(async () => ({ session: { user: { id: "op-copec-ingesta", email: "copec@chome.test" } }, error: null })),
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { closeCopecPeriodWithIssues, recordCopecPeriodCoverage } = await import("@/lib/combustibles/copec-coverage-store")
const { canCloseCopecPeriodWithIssues, isTerminalCopecCoverage } = await import("@/lib/combustibles/copec-coverage")
const { listOpenCopecRejections, resolveFuelProviderRejection } = await import("@/lib/combustibles/fuel-provider-ledger")
const { loadVehicleResolver } = await import("@/lib/combustibles/plate-resolver")
const { resolveCopecRejectionAction } = await import("@/app/(app)/combustibles/fuentes/copec-review-actions")

const ACTOR = "op-copec-ingesta"
const WORKSITE = "ws-copec-ingesta"
const VEHICLE = "veh-copec-ingesta"

await inMemoryDb.insert(schema.users).values({ id: ACTOR, name: "Operador Copec", email: "copec@chome.test", hashedPassword: "x" })
await inMemoryDb.insert(schema.worksites).values({ id: WORKSITE, name: "Faena Copec", code: "FC-COPEC", isActive: true })
await inMemoryDb.insert(schema.fuelEquipmentTypes).values({ id: "et-copec", slug: "camion-copec", name: "Camión" })
await inMemoryDb.insert(schema.fuelVehicles).values({
  id: VEHICLE, plate: "KA-1", type: "camion", equipmentTypeId: "et-copec", worksiteId: WORKSITE,
})
await inMemoryDb.insert(schema.fuelProviderSyncRuns).values({
  id: "run-copec-mejoras", provider: "copec", requestedFrom: "2026-05-01", requestedTo: "2026-05-31",
  correlationId: "corr-copec-mejoras", actorUserId: ACTOR,
})

describe("C1 · cerrar un mes Copec con observaciones", () => {
  it("guarda el estado terminal, el motivo y el operador, y no vuelve a cerrarse", async () => {
    await recordCopecPeriodCoverage({
      channel: "TCT", product: "diesel", month: "2026-05-01", status: "incomplete", sourceAvailability: "available",
      rowsReceived: 10, rowsAccepted: 9, rowsRejected: 1, rowsPending: 0,
    })

    expect(canCloseCopecPeriodWithIssues({
      status: "incomplete", sourceAvailability: "available", rowsReceived: 10, rowsPending: 0,
    })).toEqual({ ok: true })
    expect(canCloseCopecPeriodWithIssues({
      status: "incomplete", sourceAvailability: "available", rowsReceived: 10, rowsPending: 1,
    }).ok).toBe(false)

    const closed = await closeCopecPeriodWithIssues({
      channel: "TCT", product: "diesel", month: "2026-05-01",
      reason: "Copec corrigió una fila con patente vacía; el resto se verificó contra el portal.",
      actorUserId: ACTOR,
    })
    expect(closed.status).toBe("closed_with_issues")
    expect(isTerminalCopecCoverage(closed.status)).toBe(true)

    const [saved] = await inMemoryDb.select().from(schema.fuelProviderPeriodCoverage)
      .where(and(
        eq(schema.fuelProviderPeriodCoverage.sourceAccount, "tct:diesel"),
        eq(schema.fuelProviderPeriodCoverage.periodMonth, "2026-05-01"),
      ))
    expect(saved).toMatchObject({
      status: "closed_with_issues",
      evidenceActorUserId: ACTOR,
      rowsReceived: 10,
      rowsAccepted: 9,
      rowsRejected: 1,
    })
    expect(saved?.evidence).toContain("Copec corrigió una fila")

    await expect(closeCopecPeriodWithIssues({
      channel: "TCT", product: "diesel", month: "2026-05-01",
      reason: "Segundo cierre que no debe aplicarse",
      actorUserId: ACTOR,
    })).rejects.toThrow(/ya tiene la cobertura cerrada/)
  })
})

describe("C2 · resolver una observación del proveedor", () => {
  it("marca la revisión y la transacción original, y deja de listarla como abierta", async () => {
    await inMemoryDb.insert(schema.fuelProviderRejections).values({
      id: "rej-copec-1", syncRunId: "run-copec-mejoras", provider: "copec", sourceAccount: "tct:diesel",
      sourceRowKey: "row-1", code: "possible_provider_correction", message: "La guía cambió de volumen", status: "open",
    })
    await inMemoryDb.insert(schema.fuelProviderTransactions).values({
      id: "tx-copec-1", syncRunId: "run-copec-mejoras", provider: "copec", sourceAccount: "tct:diesel",
      identityKey: "row:copec:tct:diesel:row-1", sourceRowKey: "row-1", fingerprint: "fp-1",
      status: "pending", payloadHash: "hash-1",
    })

    expect(await listOpenCopecRejections()).toHaveLength(1)
    await resolveFuelProviderRejection({
      rejectionId: "rej-copec-1", status: "resolved",
      reason: "La corrección coincide con el vale de despacho firmado.",
      actorUserId: ACTOR,
    })

    const [rejection] = await inMemoryDb.select().from(schema.fuelProviderRejections)
      .where(eq(schema.fuelProviderRejections.id, "rej-copec-1"))
    const [transaction] = await inMemoryDb.select().from(schema.fuelProviderTransactions)
      .where(eq(schema.fuelProviderTransactions.id, "tx-copec-1"))
    expect(rejection).toMatchObject({ status: "resolved", resolvedBy: ACTOR })
    expect(transaction).toMatchObject({ status: "superseded", resolutionCode: "correction_approved" })
    expect(await listOpenCopecRejections()).toHaveLength(0)
  })

  it("una fila inválida no se aprueba como corrección: sólo se marca revisada", async () => {
    await inMemoryDb.insert(schema.fuelProviderRejections).values({
      id: "rej-copec-invalida", syncRunId: "run-copec-mejoras", provider: "copec", sourceAccount: "tct:diesel",
      sourceRowKey: "row-invalida", code: "invalid_quantity", message: "Volumen negativo", status: "open",
    })
    const [listed] = await listOpenCopecRejections()
    expect(listed).toMatchObject({ id: "rej-copec-invalida", isCorrection: false })

    await expect(resolveFuelProviderRejection({
      rejectionId: "rej-copec-invalida", status: "resolved",
      reason: "Intento de aprobar una fila que no es corrección.",
      actorUserId: ACTOR,
    })).rejects.toThrow(/Sólo una corrección del proveedor se puede aprobar/)

    await resolveFuelProviderRejection({
      rejectionId: "rej-copec-invalida", status: "dismissed",
      reason: "Revisada contra el portal: la fila no corresponde a un despacho.",
      actorUserId: ACTOR,
    })
    const [rejection] = await inMemoryDb.select().from(schema.fuelProviderRejections)
      .where(eq(schema.fuelProviderRejections.id, "rej-copec-invalida"))
    expect(rejection).toMatchObject({ status: "dismissed", resolvedBy: ACTOR })
  })
})

describe("C3 · la flota del proveedor no depende de la cuenta", () => {
  it("un vínculo hecho en Diésel cuenta como flota al sincronizar BlueMax, sin heredar la asignación", async () => {
    await inMemoryDb.insert(schema.fuelProviderMappings).values({
      id: "map-copec-1", provider: "copec", sourceAccount: "tct:diesel", externalKey: "KA-1",
      normalizedValue: "KA1", worksiteId: WORKSITE, vehicleId: VEHICLE, decidedBy: ACTOR,
      reason: "Vínculo manual del lote diésel", effectiveFrom: "2026-01-01",
    })

    const resolver = await loadVehicleResolver({ provider: "copec", sourceAccount: "tct:bluemax" })
    expect(resolver.inFleet("KA-1")).toBe(true)
    // La asignación temporal sí es de la cuenta: en un período histórico BlueMax
    // no hereda el vínculo de Diésel (el fallback por patrón sólo aplica al mes en curso).
    expect(resolver("KA-1", "2026-02-01", "2026-02-28")).toBeUndefined()
  })
})

describe("C2 · un grupo de observaciones se decide entero o no se decide (revisión 2026-12-06)", () => {
  async function openRejection(id: string, overrides: Partial<typeof schema.fuelProviderRejections.$inferInsert> = {}) {
    await inMemoryDb.insert(schema.fuelProviderRejections).values({
      id, syncRunId: "run-copec-mejoras", provider: "copec", sourceAccount: "tae:diesel",
      sourceRowKey: `row-${id}`, code: "unmapped_tae_card", message: "Sin estanque", status: "open",
      sourcePlate: "1-242269-00258-9-8", ...overrides,
    })
  }
  const statusOf = async (id: string) => (await inMemoryDb.select({ status: schema.fuelProviderRejections.status })
    .from(schema.fuelProviderRejections).where(eq(schema.fuelProviderRejections.id, id)))[0]?.status
  const auditsOf = async (id: string) => inMemoryDb.select().from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, "fuel_provider_rejection"), eq(schema.auditLog.entityId, id)))

  it("si una fila del grupo ya estaba cerrada, ninguna se cierra ni se audita", async () => {
    await openRejection("lote-a")
    await openRejection("lote-b")
    await openRejection("lote-c", { status: "dismissed" })

    const result = await resolveCopecRejectionAction({
      rejectionIds: ["lote-a", "lote-b", "lote-c"], decision: "dismissed",
      reason: "Se enlazará la tarjeta al estanque desde Catálogos",
    })

    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/ya fue resuelta/) })
    // Antes la acción resolvía de a una: «lote-a» y «lote-b» quedaban cerradas, con auditoría, y la respuesta decía error.
    expect(await statusOf("lote-a")).toBe("open")
    expect(await statusOf("lote-b")).toBe("open")
    expect(await auditsOf("lote-a")).toHaveLength(0)

    expect(await resolveCopecRejectionAction({
      rejectionIds: ["lote-a", "lote-b"], decision: "dismissed",
      reason: "Se enlazará la tarjeta al estanque desde Catálogos",
    })).toEqual({ ok: true })
    expect(await statusOf("lote-a")).toBe("dismissed")
    expect(await statusOf("lote-b")).toBe("dismissed")
    const [audit] = await auditsOf("lote-b")
    expect(audit).toMatchObject({ userId: ACTOR, action: "status_change", reason: "Se enlazará la tarjeta al estanque desde Catálogos" })
  })

  it("M7: dos correcciones no se aprueban juntas; una sola sí", async () => {
    await openRejection("cor-x", { code: "possible_provider_correction", sourceAccount: "tct:diesel", sourcePlate: "KA-1" })
    await openRejection("cor-y", { code: "possible_provider_correction", sourceAccount: "tct:diesel", sourcePlate: "KA-1" })

    const both = await resolveCopecRejectionAction({ rejectionIds: ["cor-x", "cor-y"], decision: "resolved", reason: "Copec corrigió las dos guías del mes" })
    expect(both).toMatchObject({ ok: false, message: expect.stringMatching(/de a una/) })
    expect(await statusOf("cor-x")).toBe("open")
    expect(await statusOf("cor-y")).toBe("open")

    expect(await resolveCopecRejectionAction({ rejectionIds: ["cor-x"], decision: "resolved", reason: "El vale de despacho coincide con la corrección" })).toEqual({ ok: true })
    expect(await statusOf("cor-x")).toBe("resolved")
    expect(await statusOf("cor-y")).toBe("open")
  })

  it("M7: una corrección abierta trae la carga registrada que reemplazaría, sin las de otra patente ni las ya reemplazadas", async () => {
    const prefix = "2026-05:diesel:guide:tok-guia:"
    const tx = (id: string, sourceRowKey: string, values: Partial<typeof schema.fuelProviderTransactions.$inferInsert>) => ({
      id, syncRunId: "run-copec-mejoras", provider: "copec", sourceAccount: "tct:diesel",
      identityKey: `row:copec:tct:diesel:${sourceRowKey}`, sourceRowKey, fingerprint: `fp-${id}`,
      payloadHash: `hash-${id}`, status: "accepted", ...values,
    })
    await inMemoryDb.insert(schema.fuelProviderTransactions).values([
      tx("prev-ok", `${prefix}sig:old:1`, { sourcePlate: "KA-1", quantity: 100, amount: 120000, occurredAt: "2026-05-04T12:00:00.000Z" }),
      tx("prev-otra-patente", `${prefix}sig:other:1`, { sourcePlate: "ZZ-9", quantity: 55 }),
      tx("prev-reemplazada", `${prefix}sig:older:1`, { sourcePlate: "KA-1", quantity: 90, status: "superseded" }),
      tx("prev-revision", `${prefix}sig:new:1:correction-review`, { sourcePlate: "KA-1", quantity: 120, status: "pending" }),
      tx("prev-otra-guia", "2026-05:diesel:guide:otra:sig:x:1", { sourcePlate: "KA-1", quantity: 33 }),
    ])
    await openRejection("cor-previa", {
      code: "possible_provider_correction", sourceAccount: "tct:diesel", sourcePlate: "KA-1",
      sourceRowKey: `${prefix}sig:new:1:correction-review`, quantity: 120,
    })

    await openRejection("cor-sin-clave", { code: "possible_provider_correction", sourceAccount: "tct:diesel", sourcePlate: "KA-1" })

    const open = await listOpenCopecRejections({ limit: 500 })
    expect(open.find((row) => row.id === "cor-previa")?.previous)
      .toEqual([{ quantity: 100, amount: 120000, occurredAt: "2026-05-04T12:00:00.000Z" }])
    // Una clave sin `:sig:` no tiene con qué compararse: lista vacía, no un error.
    expect(open.find((row) => row.id === "cor-sin-clave")?.previous).toEqual([])
  })
})
