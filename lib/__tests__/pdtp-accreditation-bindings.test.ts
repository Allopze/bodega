import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { DB } from "@/db"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import {
  ensurePdtpCompatibilityBindingTx,
  listPdtpAccreditationBindings,
  replacePdtpAccreditationBindings,
  resolvePdtpAccreditationTarget,
  resolvePdtpBindingCatalogIds,
} from "@/lib/services/pdtp/accreditation-bindings"

const pg = new PGlite()
const database = drizzle(pg, { schema })
const client = database as unknown as DB
const now = new Date().toISOString()

const USER = "user-bindings-1"
const WS = "ws-bindings-1"

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await database.insert(schema.pdtpCatalogActivities).values([
    { id: "binding-active", code: "PDT-TEST-BINDING", status: "active", currentRevision: 1, createdAt: now, updatedAt: now },
    { id: "binding-second", code: "PDT-TEST-SECOND", status: "active", currentRevision: 1, createdAt: now, updatedAt: now },
    { id: "binding-third", code: "PDT-TEST-THIRD", status: "active", currentRevision: 1, createdAt: now, updatedAt: now },
    { id: "binding-retired", code: "PDT-TEST-RETIRED", status: "retired", currentRevision: 1, retiredReason: "Retirada para probar conservación histórica", retiredAt: now, createdAt: now, updatedAt: now },
  ])
  await database.insert(schema.pdtpCatalogActivityRevisions).values([
    { id: "binding-active-r1", catalogActivityId: "binding-active", revision: 1, title: "Ejecutar prueba de binding", description: "Descripción activa", executionGuidance: "Ejecutar prueba", createdAt: now },
    { id: "binding-second-r1", catalogActivityId: "binding-second", revision: 1, title: "Segunda prueba de binding", description: "Descripción segunda", executionGuidance: "Ejecutar prueba", createdAt: now },
    { id: "binding-third-r1", catalogActivityId: "binding-third", revision: 1, title: "Tercera prueba de binding", description: "Descripción tercera", executionGuidance: "Ejecutar prueba", createdAt: now },
    { id: "binding-retired-r1", catalogActivityId: "binding-retired", revision: 1, title: "Conservar prueba retirada", description: "Descripción retirada", executionGuidance: "Conservar historial", createdAt: now },
  ])
  await database.insert(schema.users).values({ id: USER, name: "Bindings", email: "bindings@example.test", hashedPassword: "x" })
  await database.insert(schema.worksites).values({ id: WS, name: "Faena bindings", code: "FB", isActive: true })
  await database.insert(schema.pdtpPrograms).values({
    id: "program-bindings", version: 1, year: 2031, title: "PDTP bindings", status: "draft",
    elaboratedByName: "Prevencionista", elaboratedByTitle: "Experto en Prevención", creationMode: "blank",
    complianceTarget: 0.9, pesoEjecucion: 0.5, pesoVerificacion: 0.3, pesoCierre: 0.2,
    appliesToAllWorksites: true, createdAt: now, updatedAt: now,
  })
  await database.insert(schema.pdtpActivities).values({
    id: "activity-bindings", programId: "program-bindings", n: 1, catalogActivityId: "binding-active", catalogRevision: 1,
    activity: "Actividad de binding", program: "Prevención", responsibleSlugs: ["prevencionista"], responsibleDisplay: "Prevencionista",
    sourceSheetRow: 1, createdAt: now, updatedAt: now,
  })
})
afterAll(async () => pg.close())

async function rowsOf(sourceId: string, eventType: "close" | "publish" = "close") {
  return database.select().from(schema.pdtpAccreditationBindings).where(and(
    eq(schema.pdtpAccreditationBindings.sourceType, "campana"),
    eq(schema.pdtpAccreditationBindings.sourceId, sourceId),
    eq(schema.pdtpAccreditationBindings.eventType, eventType),
  ))
}

describe("bindings corporativos de acreditación PDTP", () => {
  it("prioriza identidades de catálogo y sólo usa números mientras la fuente nunca tuvo un binding", async () => {
    expect(await resolvePdtpAccreditationTarget({ sourceType: "campana", sourceId: "source-1", eventType: "close", legacyActivityNumbers: [85] }, client))
      .toEqual({ activityNumbers: [85], instrumentBindingIds: [] })

    await replacePdtpAccreditationBindings({ sourceType: "campana", sourceId: "source-1", eventType: "close", catalogActivityIds: ["binding-active"] }, client)

    const [row] = await rowsOf("source-1")
    expect(await resolvePdtpAccreditationTarget({ sourceType: "campana", sourceId: "source-1", eventType: "close", legacyActivityNumbers: [85] }, client))
      .toEqual({ catalogActivityIds: ["binding-active"], instrumentBindingIds: [row!.id] })
  })

  it("quitar todos los bindings no revive los números heredados", async () => {
    await replacePdtpAccreditationBindings({ sourceType: "campana", sourceId: "source-empty", eventType: "close", catalogActivityIds: ["binding-active"] }, client)
    await replacePdtpAccreditationBindings({ sourceType: "campana", sourceId: "source-empty", eventType: "close", catalogActivityIds: [] }, client)

    expect(await resolvePdtpAccreditationTarget({ sourceType: "campana", sourceId: "source-empty", eventType: "close", legacyActivityNumbers: [85] }, client))
      .toEqual({ instrumentBindingIds: [] })
  })

  it("sólo los bindings de alcance catálogo acreditan por catálogo; los vinculados sólo aparecen para el motor", async () => {
    await database.insert(schema.pdtpAccreditationBindings).values([
      { id: "scope-catalog", sourceType: "campana", sourceId: "source-scope", eventType: "close", catalogActivityId: "binding-active", isActive: true, applicationScope: "catalog", createdAt: now, updatedAt: now },
      { id: "scope-linked", sourceType: "campana", sourceId: "source-scope", eventType: "close", catalogActivityId: "binding-second", isActive: true, applicationScope: "linked", createdAt: now, updatedAt: now },
      { id: "scope-inactive", sourceType: "campana", sourceId: "source-scope", eventType: "close", catalogActivityId: "binding-third", isActive: false, applicationScope: "catalog", createdAt: now, updatedAt: now },
    ])

    expect(await resolvePdtpBindingCatalogIds({ sourceType: "campana", sourceId: "source-scope", eventType: "close" }, client)).toEqual(["binding-active"])
    const target = await resolvePdtpAccreditationTarget({ sourceType: "campana", sourceId: "source-scope", eventType: "close", legacyActivityNumbers: [85] }, client)
    expect(target.catalogActivityIds).toEqual(["binding-active"])
    expect(target.activityNumbers).toBeUndefined()
    expect([...target.instrumentBindingIds].sort()).toEqual(["scope-catalog", "scope-linked"])
    // Sin más que un binding vinculado, nada acredita por catálogo ni por número.
    await database.insert(schema.pdtpAccreditationBindings).values({
      id: "only-linked", sourceType: "campana", sourceId: "source-only-linked", eventType: "close", catalogActivityId: "binding-active",
      isActive: true, applicationScope: "linked", createdAt: now, updatedAt: now,
    })
    expect(await resolvePdtpAccreditationTarget({ sourceType: "campana", sourceId: "source-only-linked", eventType: "close", legacyActivityNumbers: [85] }, client))
      .toEqual({ instrumentBindingIds: ["only-linked"] })
  })

  it("los listados de los selectores de catálogo no incluyen los vinculados salvo que se pidan", async () => {
    const catalogOnly = await listPdtpAccreditationBindings({ sourceType: "campana", sourceIds: ["source-scope"] }, client)
    expect(catalogOnly.map((row) => row.id).sort()).toEqual(["scope-catalog", "scope-inactive"])
    const everything = await listPdtpAccreditationBindings({ sourceType: "campana", sourceIds: ["source-scope"], applicationScope: "all" }, client)
    expect(everything.map((row) => row.id).sort()).toEqual(["scope-catalog", "scope-inactive", "scope-linked"])
  })

  it("reemplazar el conjunto de catálogo es una diferencia: promueve los vinculados, baja los que tienen vínculos abiertos y apaga el resto", async () => {
    await database.insert(schema.pdtpAccreditationBindings).values([
      { id: "diff-keep", sourceType: "campana", sourceId: "source-diff", eventType: "close", catalogActivityId: "binding-active", isActive: true, applicationScope: "catalog", createdAt: now, updatedAt: now },
      { id: "diff-used", sourceType: "campana", sourceId: "source-diff", eventType: "close", catalogActivityId: "binding-second", isActive: true, applicationScope: "catalog", createdAt: now, updatedAt: now },
      { id: "diff-promote", sourceType: "campana", sourceId: "source-diff", eventType: "close", catalogActivityId: "binding-third", isActive: true, applicationScope: "linked", createdAt: now, updatedAt: now },
    ])
    await database.insert(schema.pdtpActivityInstrumentLinks).values({
      id: "link-diff-used", programId: "program-bindings", activityId: "activity-bindings", bindingId: "diff-used",
      validFrom: "2031-01-01", origin: "manual", createdAt: now,
    })

    // Sale «second» (con vínculo abierto), entra «third» (existía vinculado), se queda «active».
    await replacePdtpAccreditationBindings({ sourceType: "campana", sourceId: "source-diff", eventType: "close", catalogActivityIds: ["binding-active", "binding-third"] }, client)

    const byId = new Map((await rowsOf("source-diff")).map((row) => [row.id, row]))
    expect(byId.get("diff-keep")).toMatchObject({ isActive: true, applicationScope: "catalog" })
    expect(byId.get("diff-promote")).toMatchObject({ isActive: true, applicationScope: "catalog" })
    expect(byId.get("diff-used")).toMatchObject({ isActive: true, applicationScope: "linked" })

    // Sin vínculos abiertos, lo que sale se desactiva; las filas vinculadas que no se mencionan no se tocan.
    await database.update(schema.pdtpActivityInstrumentLinks)
      .set({ validUntil: "2031-02-01", endedAt: now })
      .where(eq(schema.pdtpActivityInstrumentLinks.id, "link-diff-used"))
    await replacePdtpAccreditationBindings({ sourceType: "campana", sourceId: "source-diff", eventType: "close", catalogActivityIds: [] }, client)
    const after = new Map((await rowsOf("source-diff")).map((row) => [row.id, row]))
    expect(after.get("diff-keep")).toMatchObject({ isActive: false })
    expect(after.get("diff-promote")).toMatchObject({ isActive: false })
    expect(after.get("diff-used")).toMatchObject({ isActive: true, applicationScope: "linked" })
  })

  it("conserva un vínculo retirado existente pero impide seleccionarlo de nuevo", async () => {
    await database.insert(schema.pdtpAccreditationBindings).values({
      id: "existing-retired-binding", sourceType: "documento", sourceId: "source-history", eventType: "publish",
      catalogActivityId: "binding-retired", isActive: true, createdAt: now, updatedAt: now,
    })
    await expect(replacePdtpAccreditationBindings({ sourceType: "documento", sourceId: "source-history", eventType: "publish", catalogActivityIds: ["binding-retired"] }, client)).resolves.toEqual(["binding-retired"])
    await replacePdtpAccreditationBindings({ sourceType: "documento", sourceId: "source-history", eventType: "publish", catalogActivityIds: [] }, client)
    await expect(replacePdtpAccreditationBindings({ sourceType: "documento", sourceId: "source-history", eventType: "publish", catalogActivityIds: ["binding-retired"] }, client)).rejects.toThrow(/retirada/i)
  })
})

describe("compatibilidad creada al vincular", () => {
  const ensure = (sourceId: string, catalogActivityId: string) => database.transaction((tx) => ensurePdtpCompatibilityBindingTx(tx as never, {
    instrument: { sourceType: "campana", sourceId, eventType: "close" }, catalogActivityId, actorUserId: USER,
  }))

  it("crea un binding vinculado y lo reutiliza en la siguiente llamada", async () => {
    const first = await ensure("source-ensure", "binding-active")
    const again = await ensure("source-ensure", "binding-active")

    expect(again).toBe(first)
    const rows = await rowsOf("source-ensure")
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: first, applicationScope: "linked", isActive: true, createdByUserId: USER })
  })

  it("reactiva una fila inactiva como vinculada y conserva el alcance de una activa", async () => {
    await database.insert(schema.pdtpAccreditationBindings).values([
      { id: "ensure-off", sourceType: "campana", sourceId: "source-ensure-2", eventType: "close", catalogActivityId: "binding-active", isActive: false, applicationScope: "catalog", createdAt: now, updatedAt: now },
      { id: "ensure-on", sourceType: "campana", sourceId: "source-ensure-2", eventType: "close", catalogActivityId: "binding-second", isActive: true, applicationScope: "catalog", createdAt: now, updatedAt: now },
    ])

    expect(await ensure("source-ensure-2", "binding-active")).toBe("ensure-off")
    expect(await ensure("source-ensure-2", "binding-second")).toBe("ensure-on")
    const byId = new Map((await rowsOf("source-ensure-2")).map((row) => [row.id, row]))
    expect(byId.get("ensure-off")).toMatchObject({ isActive: true, applicationScope: "linked" })
    expect(byId.get("ensure-on")).toMatchObject({ isActive: true, applicationScope: "catalog" })
  })
})
