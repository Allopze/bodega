import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  isPushConfigured: vi.fn(() => true),
  sendPush: vi.fn(async (_target: unknown, _message: unknown): Promise<string> => "sent"),
  listPushTargets: vi.fn(async (_ids: readonly string[]): Promise<unknown[]> => []),
  touchPushSubscriptions: vi.fn(async (_ids: readonly string[]) => undefined),
  error: vi.fn(),
}))

vi.mock("@/lib/push/webpush", () => ({ isPushConfigured: mocks.isPushConfigured, sendPush: mocks.sendPush }))
vi.mock("@/lib/services/push-subscriptions", () => ({
  listPushTargets: mocks.listPushTargets,
  touchPushSubscriptions: mocks.touchPushSubscriptions,
}))
vi.mock("@/lib/logger", () => ({ logger: { error: mocks.error, warn: vi.fn(), info: vi.fn() } }))

import { pushNotice } from "@/lib/push/dispatch"

const target = (id: string, userId: string) => ({ id, userId, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: "p", auth: "a", channel: "platform" })
const notice = { kind: "permit_stopped" as const, title: "Permiso de trabajo suspendido", body: "El trabajo debe detenerse.", entityHref: "/prevencion/permisos/p1", dedupeKey: "permit:suspended:p1:3" }

describe("envío del aviso al teléfono", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isPushConfigured.mockReturnValue(true)
    mocks.sendPush.mockResolvedValue("sent")
    mocks.listPushTargets.mockResolvedValue([])
  })

  it("sin claves no toca ni la base", async () => {
    mocks.isPushConfigured.mockReturnValue(false)
    await pushNotice(["u-1"], notice)
    expect(mocks.listPushTargets).not.toHaveBeenCalled()
    expect(mocks.sendPush).not.toHaveBeenCalled()
  })

  it("una clase que no está en la lista corta no se envía", async () => {
    await pushNotice(["u-1"], { ...notice, kind: "system_alert" as never })
    expect(mocks.listPushTargets).not.toHaveBeenCalled()
  })

  it("no envía sin destinatarios ni a quien no activó los avisos", async () => {
    await pushNotice([], notice)
    expect(mocks.listPushTargets).not.toHaveBeenCalled()
    await pushNotice(["u-1"], notice)
    expect(mocks.listPushTargets).toHaveBeenCalledWith(["u-1"])
    expect(mocks.sendPush).not.toHaveBeenCalled()
  })

  it("envía a cada teléfono, sin repetir destinatarios, y marca los entregados", async () => {
    mocks.listPushTargets.mockResolvedValue([target("s1", "u-1"), target("s2", "u-1"), target("s3", "u-2")])
    mocks.sendPush.mockImplementation(async (t) => ((t as { id: string }).id === "s2" ? "failed" : "sent"))
    await pushNotice(["u-1", "u-2", "u-1"], notice)
    expect(mocks.listPushTargets).toHaveBeenCalledWith(["u-1", "u-2"])
    expect(mocks.sendPush).toHaveBeenCalledTimes(3)
    // El permiso detenido viaja con texto fijo: el motivo (texto libre) no llega a la pantalla bloqueada.
    expect(mocks.sendPush.mock.calls[0]![1]).toMatchObject({
      kind: "permit_stopped", url: "/prevencion/permisos/p1", tag: "permit:suspended:p1:3", body: "El trabajo debe detenerse. Abre el aviso.",
    })
    expect(mocks.touchPushSubscriptions).toHaveBeenCalledWith(["s1", "s3"])
  })

  it("nunca lanza: una base caída queda en el log", async () => {
    mocks.listPushTargets.mockRejectedValueOnce(new Error("db caída"))
    await expect(pushNotice(["u-1"], notice)).resolves.toBeUndefined()
    expect(mocks.error).toHaveBeenCalledTimes(1)
  })
})
