import { beforeEach, describe, expect, it, vi } from "vitest"

const mock = vi.hoisted(() => ({
  guard: vi.fn(), requirePermission: vi.fn(), can: vi.fn(), assign: vi.fn(), changes: vi.fn(), candidates: vi.fn(), editor: vi.fn(), revalidate: vi.fn(),
  detail: vi.fn(), requires: vi.fn(), note: vi.fn(),
}))
vi.mock("@/lib/auth/can", () => ({ guardPermission: mock.guard, requirePermission: mock.requirePermission, can: mock.can }))
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound") }, redirect: () => { throw new Error("redirect") } }))
vi.mock("@/lib/actions/action-error-result", () => ({ actionErrorResult: () => ({ ok: false, message: "Error" }) }))
vi.mock("@/lib/services/mantencion/schedule-assign", () => ({ assignEquipment: mock.assign, assignEquipmentChanges: mock.changes, listAssignCandidates: mock.candidates }))
// `schedule-editor.ts` importa `MAX_SCHEDULE_INTERVALS` de este mismo módulo: se conserva el resto de exportaciones.
vi.mock("@/lib/services/mantencion/schedules", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/mantencion/schedules")>()),
  loadScheduleEditor: mock.editor,
}))
vi.mock("@/components/mantencion/jefatura/pautas/schedule-editor", () => ({ ScheduleEditor: () => null }))
// Ediciones finas del editor (detalle, condición y nota por marca): sólo se observa lo que llega al servicio.
vi.mock("@/lib/services/mantencion/schedule-editor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/mantencion/schedule-editor")>()),
  setScheduleItemDetail: mock.detail, setScheduleItemRequires: mock.requires, setScheduleBrandRuleNote: mock.note,
}))

const { assignEquipmentAction, assignEquipmentChangesAction, setScheduleBrandRuleNoteAction, setScheduleItemDetailAction, setScheduleItemRequiresAction } = await import("./actions")
const { default: ScheduleEditorPage } = await import("./page")

/** Sesión de un usuario con los permisos y faenas dados (`worksiteIds`, sólo lo que lee `viewerFromSession`). */
const session = (permissions: string[], worksiteIds: string[], isGlobal = false) => ({
  user: { id: "u-enc", email: "enc@example.test", permissions, worksiteIds, isGlobal },
})

beforeEach(() => {
  vi.clearAllMocks()
  mock.assign.mockResolvedValue({ ok: true, message: "Sin cambios en la asignación.", data: { added: 0, moved: 0, removed: 0 } })
  mock.changes.mockResolvedValue({ ok: true, message: "Sin cambios en la asignación.", data: { added: 0, moved: 0, removed: 0 } })
  mock.detail.mockResolvedValue({ ok: true, data: { itemId: "it-1", detail: null } })
  mock.requires.mockResolvedValue({ ok: true, data: { itemId: "it-1", requires: [] } })
  mock.note.mockResolvedValue({ ok: true, data: { itemId: "it-1", brandId: "br-1", note: null } })
})

describe("assignEquipmentAction: el alcance por faena llega al servicio (EQ-4)", () => {
  it("un encargado sin alcance global asigna sólo con sus faenas, no con «todas»", async () => {
    mock.guard.mockResolvedValue({ session: session(["mant:schedules:manage", "mant:equipment:manage"], ["ws-bio"]), error: null })
    await assignEquipmentAction({ scheduleId: "sch-1", vehicleIds: ["v-1"] })
    expect(mock.assign).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-enc", scope: ["ws-bio"] }), { scheduleId: "sch-1", vehicleIds: ["v-1"] })
  })

  it("un usuario global asigna con alcance «todas»", async () => {
    mock.guard.mockResolvedValue({ session: session(["mant:schedules:manage", "mant:equipment:manage"], [], true), error: null })
    await assignEquipmentAction({ scheduleId: "sch-1", vehicleIds: ["v-1"] })
    expect(mock.assign).toHaveBeenCalledWith(expect.objectContaining({ scope: "all" }), expect.anything())
  })

  it("sin permiso de gestión de equipos, el alcance queda vacío y no se asigna a nadie fuera de él", async () => {
    mock.guard.mockResolvedValue({ session: session(["mant:schedules:manage"], ["ws-bio"]), error: null })
    await assignEquipmentAction({ scheduleId: "sch-1", vehicleIds: ["v-1"] })
    expect(mock.assign).toHaveBeenCalledWith(expect.objectContaining({ scope: [] }), expect.anything())
  })
})

describe("assignEquipmentChangesAction: sólo lo cambiado, con el alcance de quien guarda (UI-PAU-9)", () => {
  it("pasa los cambios y el alcance por faena al servicio, sin el conjunto completo", async () => {
    mock.guard.mockResolvedValue({ session: session(["mant:schedules:manage", "mant:equipment:manage"], ["ws-bio"]), error: null })
    await assignEquipmentChangesAction({
      scheduleId: "sch-1",
      added: [{ vehicleId: "v-1", fromScheduleId: null }, { vehicleId: "v-2", fromScheduleId: "sch-9" }],
      removed: ["v-3"],
    })
    expect(mock.changes).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u-enc", scope: ["ws-bio"] }),
      { scheduleId: "sch-1", added: [{ vehicleId: "v-1", fromScheduleId: null }, { vehicleId: "v-2", fromScheduleId: "sch-9" }], removed: ["v-3"] },
    )
    expect(mock.assign).not.toHaveBeenCalled()
  })

  it("sin permiso de gestión de pautas no llega al servicio", async () => {
    mock.guard.mockResolvedValue({ session: null, error: { ok: false, message: "Sin permiso" } })
    const result = await assignEquipmentChangesAction({ scheduleId: "sch-1", added: [], removed: [] })
    expect(result).toEqual({ ok: false, message: "Sin permiso" })
    expect(mock.changes).not.toHaveBeenCalled()
  })

  it("rechaza una entrada sin pauta anterior o con un id vacío antes de tocar nada", async () => {
    mock.guard.mockResolvedValue({ session: session(["mant:schedules:manage", "mant:equipment:manage"], [], true), error: null })
    const sinOrigen = await assignEquipmentChangesAction({ scheduleId: "sch-1", added: [{ vehicleId: "v-1" } as never], removed: [] })
    expect(sinOrigen.ok).toBe(false)
    const vacio = await assignEquipmentChangesAction({ scheduleId: "sch-1", added: [], removed: [""] })
    expect(vacio.ok).toBe(false)
    expect(mock.changes).not.toHaveBeenCalled()
  })
})

describe("ScheduleEditorPage: el alcance por faena llega a la lista y al editor (UI-PAU-2)", () => {
  beforeEach(() => {
    mock.editor.mockResolvedValue({ id: "sch-1", name: "Camiones", equipment: { total: 0, byWorksite: [] } })
    mock.candidates.mockResolvedValue({ schedule: { id: "sch-1", name: "Camiones", unit: "km" }, candidates: [] })
    mock.can.mockReturnValue(false)
  })

  it("un encargado de una faena pide el editor y la lista de asignación sólo con sus faenas", async () => {
    mock.requirePermission.mockResolvedValue(session(["mant:schedules:manage", "mant:equipment:manage"], ["ws-bio"]))
    await ScheduleEditorPage({ params: Promise.resolve({ id: "sch-1" }) })
    expect(mock.editor).toHaveBeenCalledWith("sch-1", ["ws-bio"])
    expect(mock.candidates).toHaveBeenCalledWith("sch-1", ["ws-bio"])
  })

  it("la jefatura global pide ambas con alcance «all»", async () => {
    mock.requirePermission.mockResolvedValue(session(["mant:schedules:manage", "mant:equipment:manage"], [], true))
    await ScheduleEditorPage({ params: Promise.resolve({ id: "sch-1" }) })
    expect(mock.editor).toHaveBeenCalledWith("sch-1", "all")
    expect(mock.candidates).toHaveBeenCalledWith("sch-1", "all")
  })

  it("sin permiso de gestión de equipos, el alcance es vacío: ni la lista ni el editor cuentan equipos ajenos", async () => {
    mock.requirePermission.mockResolvedValue(session(["mant:schedules:manage"], ["ws-bio"]))
    await ScheduleEditorPage({ params: Promise.resolve({ id: "sch-1" }) })
    expect(mock.editor).toHaveBeenCalledWith("sch-1", [])
    expect(mock.candidates).toHaveBeenCalledWith("sch-1", [])
  })
})

describe("ediciones finas del editor: sólo con mant:schedules:manage (matrices 2026-12)", () => {
  const editor = ["mant:schedules:manage"]

  it("el detalle del punto llega al servicio con quien guarda", async () => {
    mock.guard.mockResolvedValue({ session: session(editor, [], true), error: null })
    const result = await setScheduleItemDetailAction({ scheduleId: "sch-1", itemId: "it-1", detail: "Subchasis y bastidor del equipo" })
    expect(result).toEqual({ ok: true, data: { itemId: "it-1", detail: null } })
    expect(mock.detail).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-enc" }), { scheduleId: "sch-1", itemId: "it-1", detail: "Subchasis y bastidor del equipo" })
  })

  it("la condición acepta sólo características del catálogo; una desconocida no llega al servicio", async () => {
    mock.guard.mockResolvedValue({ session: session(editor, [], true), error: null })
    await setScheduleItemRequiresAction({ scheduleId: "sch-1", itemId: "it-1", requires: ["ampliroll", "pluma"] })
    expect(mock.requires).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-enc" }), { scheduleId: "sch-1", itemId: "it-1", requires: ["ampliroll", "pluma"] })
    mock.requires.mockClear()
    const result = await setScheduleItemRequiresAction({ scheduleId: "sch-1", itemId: "it-1", requires: ["ruedas_locas"] })
    expect(result.ok).toBe(false)
    expect(mock.requires).not.toHaveBeenCalled()
  })

  it("la nota por marca llega al servicio con el punto y la marca", async () => {
    mock.guard.mockResolvedValue({ session: session(editor, [], true), error: null })
    await setScheduleBrandRuleNoteAction({ scheduleId: "sch-1", itemId: "it-1", brandId: "br-1", note: "Aceite 15W-40 norma API CI-4" })
    expect(mock.note).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-enc" }), { scheduleId: "sch-1", itemId: "it-1", brandId: "br-1", note: "Aceite 15W-40 norma API CI-4" })
  })

  it("sin el permiso de gestión de pautas, ninguna de las tres llega al servicio", async () => {
    mock.guard.mockResolvedValue({ session: null, error: { ok: false, message: "Sin permiso" } })
    expect(await setScheduleItemDetailAction({ scheduleId: "sch-1", itemId: "it-1", detail: "x" })).toEqual({ ok: false, message: "Sin permiso" })
    expect(await setScheduleItemRequiresAction({ scheduleId: "sch-1", itemId: "it-1", requires: [] })).toEqual({ ok: false, message: "Sin permiso" })
    expect(await setScheduleBrandRuleNoteAction({ scheduleId: "sch-1", itemId: "it-1", brandId: "br-1", note: "x" })).toEqual({ ok: false, message: "Sin permiso" })
    expect(mock.detail).not.toHaveBeenCalled()
    expect(mock.requires).not.toHaveBeenCalled()
    expect(mock.note).not.toHaveBeenCalled()
  })
})
