import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Las acciones de Catálogos exigen `mant:equipment:manage` en el servidor (el menú sólo lo
 * refleja), validan la forma de lo recibido y sólo revalidan la página cuando el cambio se hizo.
 * Los talleres (2026-12-17) suman `kind` y `worksiteId` al alta y una acción de edición propia.
 */

const guard = vi.hoisted(() => vi.fn())
const revalidatePath = vi.hoisted(() => vi.fn())
const service = vi.hoisted(() => ({ createCatalogEntry: vi.fn(), renameCatalogEntry: vi.fn(), setCatalogEntryActive: vi.fn(), updateWorkshopEntry: vi.fn(), workshopScopeError: vi.fn() }))

vi.mock("@/db", () => ({ db: {} }))
vi.mock("next/cache", () => ({ revalidatePath }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: guard }))
vi.mock("@/lib/services/mantencion/catalog-admin", () => service)

const { createCatalogEntryAction, renameCatalogEntryAction, setCatalogEntryActiveAction, updateWorkshopAction } = await import("./actions")

const SESSION = { user: { id: "u-jefe", email: "jefe@example.test", permissions: ["mant:equipment:manage", "mant:records:view_all"], worksiteIds: [], isGlobal: true } }
/** Encargado de una faena: administra equipos, pero los catálogos son comunes a todas. */
const SCOPED = { user: { id: "u-sup", email: "sup@example.test", permissions: ["mant:equipment:manage", "mant:records:view_worksite"], worksiteIds: ["ws-bio"], isGlobal: false } }
const DENIED = { ok: false, message: "No tienes permisos para realizar esta acción" }

describe("acciones de Catálogos", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION, error: null })
  })

  it("piden mant:equipment:manage con la ruta de la página como operación", async () => {
    service.createCatalogEntry.mockResolvedValue({ ok: true, data: { id: "b1", name: "Kia", reactivated: false } })
    await createCatalogEntryAction({ catalog: "brands", name: "Kia" })
    expect(guard).toHaveBeenCalledWith("mant:equipment:manage", "/mantencion/catalogos")
  })

  it("sin permiso no tocan el servicio ni revalidan", async () => {
    guard.mockResolvedValue({ session: null, error: DENIED })
    expect(await createCatalogEntryAction({ catalog: "brands", name: "Kia" })).toEqual(DENIED)
    expect(await renameCatalogEntryAction({ catalog: "brands", id: "b1", name: "Kia" })).toEqual(DENIED)
    expect(await setCatalogEntryActiveAction({ catalog: "brands", id: "b1", active: false })).toEqual(DENIED)
    expect(service.createCatalogEntry).not.toHaveBeenCalled()
    expect(service.renameCatalogEntry).not.toHaveBeenCalled()
    expect(service.setCatalogEntryActive).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("la supervisión de una faena no cambia catálogos comunes (revisión final)", async () => {
    guard.mockResolvedValue({ session: SCOPED, error: null })
    expect(await createCatalogEntryAction({ catalog: "brands", name: "Kia" })).toMatchObject({ ok: false, message: expect.stringContaining("comunes a todas las faenas") })
    expect(await renameCatalogEntryAction({ catalog: "brands", id: "b1", name: "Kia" })).toMatchObject({ ok: false })
    expect(await setCatalogEntryActiveAction({ catalog: "brands", id: "b1", active: false })).toMatchObject({ ok: false })
    expect(service.createCatalogEntry).not.toHaveBeenCalled()
    expect(service.renameCatalogEntry).not.toHaveBeenCalled()
    expect(service.setCatalogEntryActive).not.toHaveBeenCalled()
  })

  it("el administrador de contrato los cambia; el taller de otra faena no llega al servicio", async () => {
    const user = { ...SCOPED.user, permissions: [...SCOPED.user.permissions, "mant:schedules:manage"] }
    guard.mockResolvedValue({ session: { user }, error: null })
    service.createCatalogEntry.mockResolvedValue({ ok: true, data: { id: "b1", name: "Kia", reactivated: false } })
    expect(await createCatalogEntryAction({ catalog: "brands", name: "Kia" })).toMatchObject({ ok: true })
    expect(service.workshopScopeError).not.toHaveBeenCalled()

    service.createCatalogEntry.mockClear()
    service.workshopScopeError.mockResolvedValue({ ok: false, message: "ajeno" })
    for (const result of [
      await createCatalogEntryAction({ catalog: "workshops", name: "Taller", kind: "interno", worksiteId: "ws-otra" }),
      await renameCatalogEntryAction({ catalog: "workshops", id: "w1", name: "Taller" }),
      await setCatalogEntryActiveAction({ catalog: "workshops", id: "w1", active: false }),
      await updateWorkshopAction({ id: "w1", name: "Taller", worksiteId: "ws-otra" }),
    ]) expect(result).toEqual({ ok: false, message: "ajeno" })
    expect(service.workshopScopeError).toHaveBeenLastCalledWith(["ws-bio"], { id: "w1", worksiteId: "ws-otra" })
    for (const call of [service.createCatalogEntry, service.renameCatalogEntry, service.setCatalogEntryActive, service.updateWorkshopEntry]) expect(call).not.toHaveBeenCalled()
    service.workshopScopeError.mockReset()
  })

  it("rechazan un catálogo desconocido, un id vacío y un estado que no es booleano", async () => {
    expect(await createCatalogEntryAction({ catalog: "worksites", name: "Kia" })).toMatchObject({ ok: false })
    expect(await renameCatalogEntryAction({ catalog: "brands", id: "  ", name: "Kia" })).toMatchObject({ ok: false })
    expect(await setCatalogEntryActiveAction({ catalog: "brands", id: "b1", active: "no" as unknown as boolean })).toMatchObject({ ok: false })
    expect(service.createCatalogEntry).not.toHaveBeenCalled()
    expect(service.renameCatalogEntry).not.toHaveBeenCalled()
    expect(service.setCatalogEntryActive).not.toHaveBeenCalled()
  })

  it("pasan al servicio el actor de la sesión y revalidan sólo si el cambio se hizo", async () => {
    service.setCatalogEntryActive.mockResolvedValue({ ok: true, data: { id: "b1", isActive: false } })
    await setCatalogEntryActiveAction({ catalog: "brands", id: "b1", active: false })
    expect(service.setCatalogEntryActive).toHaveBeenCalledWith({ catalog: "brands", id: "b1", active: false, actor: { userId: "u-jefe", email: "jefe@example.test" } })
    expect(revalidatePath).toHaveBeenCalledWith("/mantencion/catalogos")

    revalidatePath.mockClear()
    service.renameCatalogEntry.mockResolvedValue({ ok: false, field: "name", message: "Ya existe una marca llamada «Kia»." })
    expect(await renameCatalogEntryAction({ catalog: "brands", id: "b1", name: "Kia" })).toMatchObject({ ok: false, field: "name" })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe("renombrar una marca revalida también la flota y los equipos de Mantención (UI-CAT-2)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION, error: null })
    service.renameCatalogEntry.mockResolvedValue({ ok: true, message: "Renombrada a «Scania AB».", data: { id: "b1", name: "Scania AB" } })
  })

  it("renombrar una marca con éxito revalida el catálogo, /flota y /mantencion/equipos con sus subrutas", async () => {
    expect(await renameCatalogEntryAction({ catalog: "brands", id: "b1", name: "Scania AB" })).toMatchObject({ ok: true, data: { name: "Scania AB" } })
    expect(revalidatePath).toHaveBeenCalledWith("/mantencion/catalogos")
    expect(revalidatePath).toHaveBeenCalledWith("/flota", "layout")
    expect(revalidatePath).toHaveBeenCalledWith("/mantencion/equipos", "layout")
  })

  it("renombrar otra entrada del catálogo revalida sólo su lista", async () => {
    service.renameCatalogEntry.mockResolvedValueOnce({ ok: true, message: "Renombrado a «Taller Cholguán».", data: { id: "w1", name: "Taller Cholguán" } })
    await renameCatalogEntryAction({ catalog: "workshops", id: "w1", name: "Taller Cholguán" })
    expect(revalidatePath).toHaveBeenCalledWith("/mantencion/catalogos")
    expect(revalidatePath).not.toHaveBeenCalledWith("/flota", "layout")
    expect(revalidatePath).not.toHaveBeenCalledWith("/mantencion/equipos", "layout")
  })

  it("si la marca no se renombra (nombre repetido), no revalida la flota", async () => {
    service.renameCatalogEntry.mockResolvedValueOnce({ ok: false, field: "name", message: "Ya existe una marca llamada «Volvo»." })
    expect(await renameCatalogEntryAction({ catalog: "brands", id: "b1", name: "Volvo" })).toMatchObject({ ok: false, field: "name" })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe("talleres: alta con tipo y faena, y edición", () => {
  const ACTOR = { userId: "u-jefe", email: "jefe@example.test" }

  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION, error: null })
  })

  it("el alta pasa el tipo y la faena al servicio (propio con faena, suelto y externo) y revalida", async () => {
    service.createCatalogEntry.mockResolvedValue({ ok: true, message: "Agregado «Taller Cholguán».", data: { id: "w1", name: "Taller Cholguán", reactivated: false } })
    await createCatalogEntryAction({ catalog: "workshops", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-cholguan" })
    expect(service.createCatalogEntry).toHaveBeenLastCalledWith({ catalog: "workshops", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-cholguan", actor: ACTOR })
    await createCatalogEntryAction({ catalog: "workshops", name: "Taller Suelto", kind: "interno", worksiteId: null })
    expect(service.createCatalogEntry).toHaveBeenLastCalledWith({ catalog: "workshops", name: "Taller Suelto", kind: "interno", worksiteId: null, actor: ACTOR })
    await createCatalogEntryAction({ catalog: "workshops", name: "Salfa", kind: "externo", worksiteId: null })
    expect(service.createCatalogEntry).toHaveBeenLastCalledWith({ catalog: "workshops", name: "Salfa", kind: "externo", worksiteId: null, actor: ACTOR })
    expect(revalidatePath).toHaveBeenCalledWith("/mantencion/catalogos")
  })

  it("las marcas siguen dándose de alta sólo con el nombre (tipo y faena quedan sin definir)", async () => {
    service.createCatalogEntry.mockResolvedValue({ ok: true, data: { id: "b1", name: "Kia", reactivated: false } })
    await createCatalogEntryAction({ catalog: "brands", name: "Kia" })
    expect(service.createCatalogEntry).toHaveBeenCalledWith({ catalog: "brands", name: "Kia", kind: undefined, worksiteId: undefined, actor: ACTOR })
  })

  it("el servicio decide si falta el tipo: el error con su campo llega tal cual y no revalida", async () => {
    service.createCatalogEntry.mockResolvedValue({ ok: false, field: "kind", message: "Elige si el taller es propio o externo." })
    expect(await createCatalogEntryAction({ catalog: "workshops", name: "Taller" })).toEqual({ ok: false, field: "kind", message: "Elige si el taller es propio o externo." })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("rechaza un tipo que no es propio ni externo, y una faena vacía o que no es texto", async () => {
    expect(await createCatalogEntryAction({ catalog: "workshops", name: "Taller", kind: "propio" })).toMatchObject({ ok: false })
    expect(await createCatalogEntryAction({ catalog: "workshops", name: "Taller", kind: "" })).toMatchObject({ ok: false })
    expect(await createCatalogEntryAction({ catalog: "workshops", name: "Taller", kind: "interno", worksiteId: "  " })).toMatchObject({ ok: false })
    expect(await createCatalogEntryAction({ catalog: "workshops", name: "Taller", kind: "interno", worksiteId: 7 as unknown as string })).toMatchObject({ ok: false })
    expect(service.createCatalogEntry).not.toHaveBeenCalled()
  })

  it("editar un taller pasa nombre, tipo y faena con el actor de la sesión y revalida", async () => {
    service.updateWorkshopEntry.mockResolvedValue({ ok: true, message: "«Taller Cholguán» actualizado.", data: { id: "w1", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-2" } })
    expect(await updateWorkshopAction({ id: "w1", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-2" })).toMatchObject({ ok: true })
    expect(service.updateWorkshopEntry).toHaveBeenCalledWith({ id: "w1", name: "Taller Cholguán", kind: "interno", worksiteId: "ws-2", actor: ACTOR })
    expect(revalidatePath).toHaveBeenCalledWith("/mantencion/catalogos")
  })

  it("editar sin tipo ni faena los deja sin definir (no cambian)", async () => {
    service.updateWorkshopEntry.mockResolvedValue({ ok: true, message: "No hubo cambios.", data: { id: "w1", name: "Salfa", kind: "externo", worksiteId: null } })
    await updateWorkshopAction({ id: "w1", name: "Salfa" })
    expect(service.updateWorkshopEntry).toHaveBeenCalledWith({ id: "w1", name: "Salfa", kind: undefined, worksiteId: undefined, actor: ACTOR })
  })

  it("el error del servicio (tipo con uso, nombre repetido) llega con su campo y no revalida", async () => {
    service.updateWorkshopEntry.mockResolvedValue({ ok: false, field: "kind", message: "El tipo no cambia: el taller ya tiene uso." })
    expect(await updateWorkshopAction({ id: "w1", name: "Salfa", kind: "interno" })).toEqual({ ok: false, field: "kind", message: "El tipo no cambia: el taller ya tiene uso." })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("editar exige el permiso y el alcance global, igual que las demás acciones", async () => {
    guard.mockResolvedValue({ session: null, error: DENIED })
    expect(await updateWorkshopAction({ id: "w1", name: "Salfa" })).toEqual(DENIED)
    guard.mockResolvedValue({ session: SCOPED, error: null })
    expect(await updateWorkshopAction({ id: "w1", name: "Salfa" })).toMatchObject({ ok: false, message: expect.stringContaining("comunes a todas las faenas") })
    expect(await createCatalogEntryAction({ catalog: "workshops", name: "Taller", kind: "interno", worksiteId: null })).toMatchObject({ ok: false, message: expect.stringContaining("comunes a todas las faenas") })
    expect(service.updateWorkshopEntry).not.toHaveBeenCalled()
    expect(service.createCatalogEntry).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("pide mant:equipment:manage con la ruta de la página, y rechaza un id vacío o un tipo inválido", async () => {
    await updateWorkshopAction({ id: "w1", name: "Salfa" })
    expect(guard).toHaveBeenCalledWith("mant:equipment:manage", "/mantencion/catalogos")
    expect(await updateWorkshopAction({ id: "  ", name: "Salfa" })).toMatchObject({ ok: false })
    expect(await updateWorkshopAction({ id: "w1", name: "Salfa", kind: "interior" })).toMatchObject({ ok: false })
    expect(await updateWorkshopAction({ id: "w1", name: "x".repeat(401) })).toMatchObject({ ok: false })
    // La primera llamada (válida) llegó al servicio; las tres inválidas no.
    expect(service.updateWorkshopEntry).toHaveBeenCalledTimes(1)
  })
})
