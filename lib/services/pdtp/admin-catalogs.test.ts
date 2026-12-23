import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

beforeEach(async () => {
  await inMemoryDb.delete(schema.pdtpResponsibleCatalog)
})

afterEach(() => {})

describe("upsertPdtpResponsible", () => {
  it("rechaza un tipo fuera de los 4 valores conocidos en un responsable nuevo", async () => {
    const { upsertPdtpResponsible } = await import("./admin-catalogs")
    await expect(upsertPdtpResponsible({
      slug: "resp-invalid-kind",
      displayName: "Responsable con tipo inválido",
      kind: "inventado",
    })).rejects.toThrow(/Tipo de responsable inválido/)
  })

  it("acepta cada uno de los 4 tipos válidos", async () => {
    const { upsertPdtpResponsible } = await import("./admin-catalogs")
    for (const kind of ["rol_rbac", "grupo", "persona", "otro"]) {
      const row = await upsertPdtpResponsible({
        slug: `resp-${kind}`,
        displayName: `Responsable ${kind}`,
        kind,
      })
      expect(row?.kind).toBe(kind)
    }
  })

  it("rechaza un rol que no existe en el registry de módulos", async () => {
    const { upsertPdtpResponsible } = await import("./admin-catalogs")
    await expect(upsertPdtpResponsible({
      slug: "resp-bad-role",
      displayName: "Responsable con rol inventado",
      kind: "rol_rbac",
      roleName: "no_existe_este_rol_xyz",
    })).rejects.toThrow(/no es un rol del sistema conocido/)
  })

  it("acepta un rol real del registry", async () => {
    const { upsertPdtpResponsible } = await import("./admin-catalogs")
    const row = await upsertPdtpResponsible({
      slug: "resp-good-role",
      displayName: "Responsable con rol real",
      kind: "rol_rbac",
      roleName: "administrador",
    })
    expect(row?.roleName).toBe("administrador")
  })

  it("conserva un tipo y un rol heredados al reguardar sin tocarlos", async () => {
    const { upsertPdtpResponsible } = await import("./admin-catalogs")
    // Simula un responsable creado antes de que existiera la validación —
    // kind y roleName fuera de convención — insertado directo, sin pasar por
    // el servicio (que ya los habría rechazado).
    await inMemoryDb.insert(schema.pdtpResponsibleCatalog).values({
      slug: "resp_legacy",
      displayName: "Responsable heredado",
      kind: "role",
      roleName: "rol_retirado_hace_tiempo",
    })

    const row = await upsertPdtpResponsible({
      slug: "resp_legacy",
      displayName: "Responsable heredado (editado)",
      kind: "role",
      roleName: "rol_retirado_hace_tiempo",
    })
    expect(row?.kind).toBe("role")
    expect(row?.roleName).toBe("rol_retirado_hace_tiempo")
    expect(row?.displayName).toBe("Responsable heredado (editado)")
  })
})

describe("hojas: sólo se cambian plantillas y programas en borrador", () => {
  const now = "2026-12-22T12:00:00.000Z"
  const LOCKED = /su contenido está bloqueado/

  beforeEach(async () => {
    await inMemoryDb.delete(schema.pdtpSheets)
    await inMemoryDb.delete(schema.pdtpPrograms)
    const base = { title: "P", elaboratedByName: "P", elaboratedByTitle: "P", appliesToAllWorksites: true, createdAt: now, updatedAt: now }
    await inMemoryDb.insert(schema.pdtpPrograms).values([
      { ...base, id: "p-borrador", year: 2091, version: 1, status: "draft" },
      { ...base, id: "p-vigente", year: 2090, version: 1, status: "active" },
      // En borrador pero con la revisión iniciada: el contenido ya está congelado.
      { ...base, id: "p-en-revision", year: 2092, version: 1, status: "draft", reviewStartedAt: now },
    ])
    const sheet = { label: "Original", area: "A", defaultScopeRoles: [] }
    await inMemoryDb.insert(schema.pdtpSheets).values([
      { ...sheet, id: "s-borrador", code: "H1", programId: "p-borrador" },
      { ...sheet, id: "s-vigente", code: "H1", programId: "p-vigente" },
      { ...sheet, id: "s-en-revision", code: "H1", programId: "p-en-revision" },
      { ...sheet, id: "s-plantilla", code: "H0", programId: null },
    ])
  })

  const edit = (id: string, programId: string | null) =>
    ({ id, code: "H9", programId, label: "Cambiada", area: "A", defaultScopeRoles: [] })
  const row = async (id: string) =>
    (await inMemoryDb.select().from(schema.pdtpSheets).where(eq(schema.pdtpSheets.id, id)))[0]!

  it.each(["vigente", "en-revision"])("no edita ni desactiva la hoja de un programa %s", async (state) => {
    const { upsertPdtpSheet, setPdtpSheetActive } = await import("./admin-catalogs")
    const id = `s-${state}`
    await expect(upsertPdtpSheet(edit(id, `p-${state}`))).rejects.toThrow(LOCKED)
    await expect(setPdtpSheetActive(id, false)).rejects.toThrow(LOCKED)
    expect(await row(id)).toMatchObject({ label: "Original", isActive: true })
  })

  it("no saca una hoja de un programa vigente moviéndola a un borrador o a plantilla", async () => {
    const { upsertPdtpSheet } = await import("./admin-catalogs")
    await expect(upsertPdtpSheet(edit("s-vigente", "p-borrador"))).rejects.toThrow(LOCKED)
    await expect(upsertPdtpSheet(edit("s-vigente", null))).rejects.toThrow(LOCKED)
    expect((await row("s-vigente")).programId).toBe("p-vigente")
  })

  it("no agrega hojas a un programa vigente, ni nuevas ni movidas", async () => {
    const { upsertPdtpSheet } = await import("./admin-catalogs")
    await expect(upsertPdtpSheet({ code: "H7", programId: "p-vigente", label: "Nueva", area: "A", defaultScopeRoles: [] })).rejects.toThrow(LOCKED)
    await expect(upsertPdtpSheet(edit("s-plantilla", "p-vigente"))).rejects.toThrow(LOCKED)
  })

  it("sí edita y desactiva plantillas y hojas de un borrador", async () => {
    const { upsertPdtpSheet, setPdtpSheetActive } = await import("./admin-catalogs")
    for (const [id, programId] of [["s-borrador", "p-borrador"], ["s-plantilla", null]] as const) {
      await expect(upsertPdtpSheet(edit(id, programId))).resolves.toMatchObject({ label: "Cambiada" })
      await expect(setPdtpSheetActive(id, false)).resolves.toMatchObject({ previousIsActive: true })
    }
  })

  it("el listado marca qué programas admiten cambios en sus hojas", async () => {
    const { listPdtpAdminCatalogs } = await import("./admin-catalogs")
    const { programs } = await listPdtpAdminCatalogs()
    expect(Object.fromEntries(programs.map((program) => [program.id, program.editable])))
      .toEqual({ "p-borrador": true, "p-vigente": false, "p-en-revision": false })
  })
})

describe("systemRoleLabels", () => {
  it("da la etiqueta legible de cada rol del sistema por su identificador", async () => {
    const { systemRoleLabels } = await import("./admin-catalogs")
    const labels = systemRoleLabels()
    expect(labels.jefa_chome).toBe("Jefatura")
    expect(labels.jefe_terreno).toBe("Jefe de terreno")
    // Un rol fuera del sistema no tiene etiqueta: la pantalla cae a su identificador.
    expect(labels.rol_personalizado).toBeUndefined()
  })
})
