import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * El formulario de equipo ya no crea faenas (auditoría 2026-11-13, M12): el nombre de una «faena nueva» que alguien
 * envíe a mano se descarta antes de llegar al servicio, y el servicio rechaza `__new__` (ver
 * `mantencion-equipment-pglite.test.ts`). «Editar mantención» sólo lleva pauta, lectura inicial y baja: la identidad
 * se edita en el padrón (crítica 2026-11-15, paso 4b).
 */

const guard = vi.hoisted(() => vi.fn())
const createEquipment = vi.hoisted(() => vi.fn())
const updateEquipmentPlan = vi.hoisted(() => vi.fn())
const lookupFleetCalce = vi.hoisted(() => vi.fn())
const incorporateFleetVehicles = vi.hoisted(() => vi.fn())

vi.mock("@/db", () => ({ db: {} }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(`redirect:${href}`) } }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: guard }))
vi.mock("@/lib/services/mantencion/access", () => ({ equipmentScope: () => "all", viewerFromSession: () => ({}) }))
vi.mock("@/lib/services/mantencion/equipment", () => ({ createEquipment, lookupFleetCalce, updateEquipmentPlan }))
vi.mock("@/lib/services/mantencion/equipment-import", () => ({ buildEquipmentTemplate: vi.fn(), commitEquipmentImport: vi.fn(), IMPORT_MAX_BYTES: 5_000_000, previewEquipmentImport: vi.fn() }))
vi.mock("@/lib/services/mantencion/export-equipment", () => ({ exportEquipment: vi.fn() }))
vi.mock("@/lib/services/mantencion/fleet-incorporation", () => ({ INCORPORATE_MAX_ROWS: 200, incorporateFleetVehicles }))

const { createEquipmentAction, fleetCalceAction, incorporateFleetAction, updateEquipmentPlanAction } = await import("./actions")

const SESSION = { user: { id: "u-jefe", email: "jefe@chome.test" } }

function form(entries: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  return data
}

describe("el alta y la edición de equipos no crean faenas", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION })
  })

  it("descarta el nombre de una faena nueva aunque venga en el formulario", async () => {
    createEquipment.mockResolvedValue({ ok: false, message: "x", fieldErrors: { worksiteId: "No puedes crear faenas nuevas desde un equipo" } })
    const state = await createEquipmentAction({ ok: false }, form({ code: "KA-1", plate: "ABCD-12", worksiteId: "__new__", newWorksiteName: "Faena Inventada" }))
    expect(createEquipment).toHaveBeenCalledTimes(1)
    expect(createEquipment.mock.calls[0]![1]).toMatchObject({ worksiteId: "__new__", newWorksiteName: "" })
    expect(state).toMatchObject({ ok: false, fieldErrors: { worksiteId: [expect.stringContaining("No puedes crear faenas nuevas")] } })
  })

  it("devuelve en la faena el rechazo del traslado de una incorporación", async () => {
    createEquipment.mockResolvedValue({ ok: false, message: "x", fieldErrors: { worksiteId: "Llegó a Santa Fe el 18-11: la fecha no puede ser anterior." } })
    const state = await createEquipmentAction({ ok: false }, form({ code: "KA-1", plate: "ABCD-12", worksiteId: "ws-2" }))
    expect(state).toMatchObject({ ok: false, fieldErrors: { worksiteId: [expect.stringContaining("Llegó a Santa Fe")] } })
  })
})

describe("la unidad de mantención del alta (2026-11-26)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION })
    createEquipment.mockResolvedValue({ ok: false, message: "x", fieldErrors: {} })
    incorporateFleetVehicles.mockResolvedValue({ incorporated: 0, rows: [] })
  })

  it("el formulario de «Nuevo equipo» lleva la unidad elegida al servicio, que la valida", async () => {
    await createEquipmentAction({ ok: false }, form({ code: "KA-1", unit: "h" }))
    expect(createEquipment.mock.calls[0]![1]).toMatchObject({ unit: "h" })
  })

  it("sin unidad viaja como nula (el servicio usa la del tipo) y un valor raro llega tal cual, para que el servidor lo rechace", async () => {
    await createEquipmentAction({ ok: false }, form({ code: "KA-1" }))
    expect(createEquipment.mock.calls[0]![1]).toMatchObject({ unit: null })
    await createEquipmentAction({ ok: false }, form({ code: "KA-2", unit: "millas" }))
    expect(createEquipment.mock.calls[1]![1]).toMatchObject({ unit: "millas" })
  })

  it("«Incorporar desde la flota» lleva la unidad de cada fila y deja nula la que viene vacía", async () => {
    const row = { brandId: "b1", scheduleId: null, initialReading: "", initialReadingDate: null }
    await incorporateFleetAction({ rows: [{ ...row, vehicleId: "v-1", unit: "h" }, { ...row, vehicleId: "v-2", unit: "" }, { ...row, vehicleId: "v-3" }] })
    const sent = incorporateFleetVehicles.mock.calls[0]![1] as Array<{ vehicleId: string; unit: string | null }>
    expect(sent.map((item) => [item.vehicleId, item.unit])).toEqual([["v-1", "h"], ["v-2", null], ["v-3", null]])
  })
})

describe("UI-EQ-1: «Nuevo equipo» sobre un vehículo que ya está en la flota", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION })
  })

  it("una incorporación vuelve a la ficha con ?incorporado=1, no con ?creado=1", async () => {
    createEquipment.mockResolvedValue({ ok: true, data: { vehicleId: "veh-1", incorporated: true }, message: "El vehículo ya estaba en la flota: se incorporó a la mantención." })
    await expect(createEquipmentAction({ ok: false }, form({ code: "KA-115", plate: "BCDF-12" })))
      .rejects.toThrow("redirect:/flota/veh-1/mantencion?incorporado=1")
  })

  it("un alta nueva sigue cayendo en ?creado=1", async () => {
    createEquipment.mockResolvedValue({ ok: true, data: { vehicleId: "veh-2", incorporated: false }, message: "Equipo creado." })
    await expect(createEquipmentAction({ ok: false }, form({ code: "KA-116", plate: "GHJK-34" })))
      .rejects.toThrow("redirect:/flota/veh-2/mantencion?creado=1")
  })

  it("un rechazo por diferencias con la flota vuelve con sus errores en cada campo, sin redirigir", async () => {
    const message = "KA-115 ya está en la flota con otros datos: no se incorporó ni se cambió nada."
    createEquipment.mockResolvedValue({ ok: false, message, fieldErrors: { worksiteId: "La faena de KA-115 es Cholguán. Para cambiar de faena usa «Trasladar equipos»." } })
    const state = await createEquipmentAction({ ok: false }, form({ code: "KA-115", plate: "BCDF-12", worksiteId: "ws-arauco" }))
    expect(state).toEqual({ ok: false, message, fieldErrors: { worksiteId: ["La faena de KA-115 es Cholguán. Para cambiar de faena usa «Trasladar equipos»."] } })
  })
})

describe("UI-EQ-1: la consulta de calce del formulario", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION })
  })

  it("pasa código, patente, listas, modelo y año al servicio, y devuelve lo que responde", async () => {
    lookupFleetCalce.mockResolvedValue({ kind: "none" })
    const input = { code: "KA-115", plate: "BCDF-12", noPlate: false, equipmentTypeId: "t-camion", worksiteId: "ws-cholguan", model: "FH 460", year: "2019" }
    expect(await fleetCalceAction(input)).toEqual({ kind: "none" })
    expect(lookupFleetCalce).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-jefe" }), { ...input, year: 2019 })
  })

  it("un año vacío o que no es de cuatro dígitos llega como «sin año», y el servicio no lo compara", async () => {
    lookupFleetCalce.mockResolvedValue({ kind: "none" })
    await fleetCalceAction({ code: "KA-115", plate: "", noPlate: false, equipmentTypeId: "", worksiteId: "", model: "", year: "" })
    await fleetCalceAction({ code: "KA-115", plate: "", noPlate: false, equipmentTypeId: "", worksiteId: "", model: "", year: "20x" })
    expect(lookupFleetCalce.mock.calls.map(([, input]) => (input as { year: number | null }).year)).toEqual([null, null])
  })

  it("sin el permiso no consulta la flota y responde «sin coincidencia»", async () => {
    guard.mockResolvedValue({ session: null, error: { ok: false, message: "No tienes permiso." } })
    expect(await fleetCalceAction({ code: "KA-115", plate: "", noPlate: false, equipmentTypeId: "", worksiteId: "", model: "", year: "" })).toEqual({ kind: "none" })
    expect(lookupFleetCalce).not.toHaveBeenCalled()
  })

  it("una entrada mal formada no llega al servicio", async () => {
    expect(await fleetCalceAction({ code: 42 } as never)).toEqual({ kind: "none" })
    expect(lookupFleetCalce).not.toHaveBeenCalled()
  })
})

describe("«Editar mantención»", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION })
    updateEquipmentPlan.mockResolvedValue({ ok: true, data: { changed: true }, message: "Cambios guardados en KA-1." })
  })

  it("sólo lleva pauta, lectura inicial y baja: lo que venga de la identidad no llega al servicio", async () => {
    await updateEquipmentPlanAction({ ok: false }, form({
      vehicleId: "veh-1", code: "KA-9", plate: "ZZZZ-99", brandId: "b-otra", worksiteId: "__new__",
      scheduleId: "s-1", initialReading: "40.312", initialReadingDate: "2026-11-01", status: "baja", retiredReason: "Vendido a tercero",
    }))
    expect(updateEquipmentPlan).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u-jefe" }),
      "veh-1",
      // Sin la sección de la preventiva declarada (`priorPreventiveForm`), ésta no viaja y no se toca.
      { scheduleId: "s-1", initialReading: 40_312, initialReadingDate: "2026-11-01", priorPreventive: undefined, expectedUpdatedAt: null },
      { active: false, retiredReason: "Vendido a tercero" },
    )
  })

  it("las características viajan completas sólo con su marca de sección; sin la marca no se tocan", async () => {
    const conMarca = form({ vehicleId: "veh-1", status: "activo", featuresForm: "1" })
    conMarca.append("features", "pluma")
    conMarca.append("features", "gas")
    await updateEquipmentPlanAction({ ok: false }, conMarca)
    expect(updateEquipmentPlan.mock.calls[0]![2].features).toEqual(["pluma", "gas"])

    // Sin la marca (formulario sin la sección) el valor no viaja: el servicio conserva lo guardado.
    await updateEquipmentPlanAction({ ok: false }, form({ vehicleId: "veh-1", status: "activo", features: "pluma" }))
    expect(updateEquipmentPlan.mock.calls[1]![2].features).toBeUndefined()
  })

  it("con la sección de la preventiva declarada, viaja con quién la declara, la fuente y la marca de tiempo", async () => {
    await updateEquipmentPlanAction({ ok: false }, form({
      vehicleId: "veh-1", status: "activo", scheduleId: "s-1", initialReading: "435.410", initialReadingDate: "2026-11-20",
      priorPreventiveForm: "1", priorPreventiveDate: "2026-08-20", priorPreventiveReading: "414.394", priorPreventiveInterval: "40000", priorPreventiveMilestone: "400000",
      priorPreventiveEvidence: "OT 35513", expectedUpdatedAt: "2026-11-21 21:49:51.123+00",
    }))
    expect(updateEquipmentPlan.mock.calls[0]![2]).toEqual({
      scheduleId: "s-1", initialReading: 435_410, initialReadingDate: "2026-11-20",
      priorPreventive: { date: "2026-08-20", reading: 414_394, intervalValue: 40_000, milestone: 400_000, evidence: "OT 35513", declaredBy: "u-jefe", source: "Editar mantención" },
      expectedUpdatedAt: "2026-11-21 21:49:51.123+00",
    })
  })

  it("sin pauta ni lectura viajan como nulos", async () => {
    await updateEquipmentPlanAction({ ok: false }, form({ vehicleId: "veh-1", status: "activo" }))
    expect(updateEquipmentPlan.mock.calls[0]![2]).toEqual({ scheduleId: null, initialReading: null, initialReadingDate: null, expectedUpdatedAt: null })
  })
})

describe("EQ-1: un error sin campo no lleva `fieldErrors`, para que el formulario muestre el mensaje", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    guard.mockResolvedValue({ session: SESSION })
  })

  it("«La ficha cambió mientras la editabas» (control de concurrencia) sale con `fieldErrors` indefinido", async () => {
    updateEquipmentPlan.mockResolvedValue({ ok: false, message: "La ficha cambió mientras la editabas. Recarga la página y vuelve a intentarlo.", fieldErrors: {} })
    const state = await updateEquipmentPlanAction({ ok: false }, form({ vehicleId: "veh-1", status: "activo" }))
    expect(state.ok).toBe(false)
    expect(state.message).toMatch(/La ficha cambió mientras la editabas/)
    expect(state.fieldErrors).toBeUndefined()
  })

  it("lo mismo en el alta: «faena que no administras» no queda tras un `{}`", async () => {
    createEquipment.mockResolvedValue({ ok: false, message: "No administras la faena de ese equipo.", fieldErrors: {} })
    const state = await createEquipmentAction({ ok: false }, form({ code: "KA-1", worksiteId: "ws-9" }))
    expect(state.fieldErrors).toBeUndefined()
    expect(state.message).toMatch(/No administras/)
  })

  it("con errores de campo se conservan, uno por llave", async () => {
    updateEquipmentPlan.mockResolvedValue({ ok: false, message: "x", fieldErrors: { initialReading: "Lectura inválida." } })
    const state = await updateEquipmentPlanAction({ ok: false }, form({ vehicleId: "veh-1", status: "activo" }))
    expect(state.fieldErrors).toEqual({ initialReading: ["Lectura inválida."] })
  })
})
