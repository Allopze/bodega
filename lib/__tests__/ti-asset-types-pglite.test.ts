import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import path from "node:path"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { seedTiBase, seedAssetType } from "./helpers/ti-seeds"

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb

vi.mock("@/db", () => ({
  get db() { return testGlobal.__db },
  get Tx() { return undefined },
}))

import { upsertAssetType, listAssetTypes, setAssetTypeActive } from "@/lib/services/ti/asset-types"
import { createAsset } from "@/lib/services/ti/assets"

function auditRowsFor(entityId: string) {
  return testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, entityId))
}

describe("módulo TI — catálogo de tipos de activo", () => {
  const actor = { userId: "user-ti-tecnico", userEmail: "tecnico@ti.cl" }
  let worksiteId: string

  beforeAll(async () => {
    await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
    const seeds = await seedTiBase(testDb)
    worksiteId = seeds.worksiteId
  })

  afterAll(async () => pg.close())

  it("rechaza un nombre duplicado sin distinguir mayúsculas ni espacios", async () => {
    await upsertAssetType({ name: "Periférico", codePrefix: "PER", category: "periferico", hasSpecs: false }, actor)
    await expect(
      upsertAssetType({ name: "  periférico  ", codePrefix: "PER", category: "periferico", hasSpecs: false }, actor),
    ).rejects.toThrow(/ya existe/i)
  })

  it("crea un tipo de activo y audita la creación", async () => {
    const id = await upsertAssetType(
      { name: "Notebook", codePrefix: "nb", category: "computacion", hasSpecs: true },
      actor,
    )

    const [row] = await testDb.select().from(schema.itAssetTypes).where(eq(schema.itAssetTypes.id, id))
    expect(row!.name).toBe("Notebook")
    expect(row!.codePrefix).toBe("NB")
    expect(row!.category).toBe("computacion")
    expect(row!.hasSpecs).toBe(true)
    expect(row!.isActive).toBe(true)

    const [audit] = await auditRowsFor(id)
    expect(audit!.action).toBe("create")
    expect(audit!.entityType).toBe("it_asset_type")
    expect(JSON.parse(audit!.newState as string)).toMatchObject({ name: "Notebook", codePrefix: "NB", category: "computacion" })
  })

  it("rechaza un prefijo ya usado por otro tipo", async () => {
    await upsertAssetType({ name: "Tablet", codePrefix: "TB", category: "movilidad", hasSpecs: false }, actor)
    await expect(
      upsertAssetType({ name: "Telefono basico", codePrefix: "tb", category: "telefonia", hasSpecs: false }, actor),
    ).rejects.toThrow(/prefijo TB/)
  })

  it("edita un tipo existente y audita el antes/después", async () => {
    const id = await seedAssetType(testDb, { id: "type-ti-edit", name: "Mouse", codePrefix: "MOU", category: "periferico", hasSpecs: false })

    await upsertAssetType(
      { id, name: "Mouse inalámbrico", codePrefix: "MIN", category: "periferico", hasSpecs: false },
      actor,
    )

    const [row] = await testDb.select().from(schema.itAssetTypes).where(eq(schema.itAssetTypes.id, id))
    expect(row!.name).toBe("Mouse inalámbrico")
    expect(row!.codePrefix).toBe("MIN")

    const audits = await auditRowsFor(id)
    const update = audits.find((a) => a.action === "update")
    expect(update).toBeDefined()
    expect(JSON.parse(update!.oldState as string)).toMatchObject({ name: "Mouse", codePrefix: "MOU" })
    expect(JSON.parse(update!.newState as string)).toMatchObject({ name: "Mouse inalámbrico", codePrefix: "MIN" })
  })

  it("rechaza editar un tipo inexistente", async () => {
    await expect(upsertAssetType(
      { id: "no-existe", name: "X", codePrefix: "XX", category: "otro", hasSpecs: false },
      actor,
    )).rejects.toThrow(/Tipo de activo no encontrado/)
  })

  it("rechaza crear un tipo con un nombre ya usado", async () => {
    await seedAssetType(testDb, { id: "type-ti-dup-base", name: "Impresora láser", codePrefix: "IL", category: "periferico" })
    await expect(upsertAssetType(
      { name: "Impresora láser", codePrefix: "IL2", category: "periferico", hasSpecs: false },
      actor,
    )).rejects.toThrow(/Ya existe un tipo de activo con ese nombre/)
  })

  it("rechaza renombrar un tipo al nombre de otro, pero permite conservar el propio", async () => {
    const idA = await seedAssetType(testDb, { id: "type-ti-dup-a", name: "Monitor", codePrefix: "MON", category: "computacion" })
    const idB = await seedAssetType(testDb, { id: "type-ti-dup-b", name: "Teclado", codePrefix: "TEC", category: "periferico" })

    await expect(upsertAssetType(
      { id: idB, name: "Monitor", codePrefix: "TEC", category: "periferico", hasSpecs: false },
      actor,
    )).rejects.toThrow(/Ya existe un tipo de activo con ese nombre/)

    // Reenviar el propio nombre al editar otros campos no debe chocar consigo mismo.
    await upsertAssetType({ id: idA, name: "Monitor", codePrefix: "MON", category: "computacion", hasSpecs: true }, actor)
    const [row] = await testDb.select().from(schema.itAssetTypes).where(eq(schema.itAssetTypes.id, idA))
    expect(row!.hasSpecs).toBe(true)
  })

  it("listAssetTypes excluye inactivos salvo que se pidan, y ordena por nombre", async () => {
    await seedAssetType(testDb, { id: "type-ti-zzz", name: "Zebra", codePrefix: "ZEB", category: "otro" })
    await seedAssetType(testDb, { id: "type-ti-aaa", name: "Access point", codePrefix: "AP", category: "red" })
    await seedAssetType(testDb, { id: "type-ti-inactivo-list", name: "Impresora vieja", codePrefix: "IV", category: "periferico", isActive: false })

    const active = await listAssetTypes()
    expect(active.some((t) => t.id === "type-ti-inactivo-list")).toBe(false)

    const all = await listAssetTypes({ includeInactive: true })
    expect(all.some((t) => t.id === "type-ti-inactivo-list")).toBe(true)

    const names = active.map((t) => t.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
  })

  it("setAssetTypeActive cambia solo isActive y audita el cambio", async () => {
    const id = await seedAssetType(testDb, { id: "type-ti-toggle", name: "Router", codePrefix: "ROU", category: "red" })

    const result = await setAssetTypeActive(id, false, actor)
    expect(result).toEqual({ id, name: "Router", isActive: false })

    const [row] = await testDb.select().from(schema.itAssetTypes).where(eq(schema.itAssetTypes.id, id))
    expect(row!.isActive).toBe(false)
    expect(row!.name).toBe("Router") // no se toca ningún otro campo

    const audits = await auditRowsFor(id)
    const toggle = audits.find((a) => JSON.parse(a.newState as string)?.isActive === false)
    expect(toggle).toBeDefined()
    expect(JSON.parse(toggle!.oldState as string)).toEqual({ isActive: true })
  })

  it("rechaza desactivar un tipo inexistente", async () => {
    await expect(setAssetTypeActive("no-existe", false, actor)).rejects.toThrow(/Tipo de activo no encontrado/)
  })

  it("desactivar un tipo en uso no modifica los activos que ya lo tienen", async () => {
    const id = await seedAssetType(testDb, { id: "type-ti-en-uso", name: "Switch", codePrefix: "SWI", category: "red" })
    const assetId = await createAsset({ assetTypeId: id, worksiteId }, actor)

    await setAssetTypeActive(id, false, actor)

    const [asset] = await testDb.select().from(schema.itAssets).where(eq(schema.itAssets.id, assetId))
    expect(asset!.assetTypeId).toBe(id)
    expect(asset!.code).toBe("SWI-001")
    expect(asset!.status).toBe("disponible")
  })
})
