import { beforeEach, describe, expect, it, vi } from "vitest"

const mock = vi.hoisted(() => ({ guard: vi.fn(), assign: vi.fn(), revalidate: vi.fn() }))
vi.mock("@/lib/auth/can", () => ({ guardPermission: mock.guard }))
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }))
vi.mock("@/lib/actions/action-error-result", () => ({ actionErrorResult: () => ({ ok: false, message: "Error" }) }))
vi.mock("@/lib/services/mantencion/schedule-assign", () => ({ assignEquipment: mock.assign }))

const { assignEquipmentAction } = await import("./actions")

/** Sesión de un usuario con los permisos y faenas dados (`worksiteIds`, sólo lo que lee `viewerFromSession`). */
const session = (permissions: string[], worksiteIds: string[], isGlobal = false) => ({
  user: { id: "u-enc", email: "enc@example.test", permissions, worksiteIds, isGlobal },
})

beforeEach(() => {
  vi.clearAllMocks()
  mock.assign.mockResolvedValue({ ok: true, message: "Sin cambios en la asignación.", data: { added: 0, moved: 0, removed: 0 } })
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
