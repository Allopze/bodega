import { beforeEach, describe, expect, it, vi } from "vitest"

const owners = vi.hoisted(() => vi.fn())
const notify = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/notification-owners", () => ({ resolveWorksiteOwners: owners }))
vi.mock("@/lib/services/notification-create", () => ({ notifyManyUser: notify }))

import { notifyPpaAuthorized, notifyPpaPendingReview } from "./handoff"

const ppa = { id: "ppa-1", worksiteId: "w1", version: 4, correctionDeclaredByUserId: "declara" } as never

beforeEach(() => {
  vi.resetAllMocks()
  owners.mockImplementation(async (rule: string) => rule === "ppa_verify" ? ["jefa"] : ["cierra", "actor"])
})

describe("avisos del PPA (PV-5)", () => {
  it("controles declarados: avisa a quien verifica, sin quien declaró, con llave por versión", async () => {
    await notifyPpaPendingReview(ppa, "declara")
    expect(owners).toHaveBeenCalledWith("ppa_verify", "w1", { exclude: ["declara"] })
    expect(notify).toHaveBeenCalledWith(["jefa"], expect.objectContaining({
      type: "ppa_pending_review", entityHref: "/prevencion/ppa/ppa-1", dedupeKey: "ppa-pending-review:ppa-1:v4",
    }))
  })

  it("reinicio autorizado: a quien cierra, y a quien declaró con su propio texto; no a quien autorizó", async () => {
    await notifyPpaAuthorized(ppa, "actor")
    expect(owners).toHaveBeenCalledWith("ppa_close", "w1", { exclude: ["actor"] })
    expect(notify).toHaveBeenCalledTimes(2)
    expect(notify).toHaveBeenNthCalledWith(1, ["cierra", "actor"], expect.objectContaining({
      type: "ppa_authorized", title: "PPA autorizado: falta cerrarlo", dedupeKey: "ppa-authorized:ppa-1:v4",
    }))
    expect(notify).toHaveBeenNthCalledWith(2, ["declara"], expect.objectContaining({
      type: "ppa_authorized", title: "PPA autorizado", dedupeKey: "ppa-authorized:ppa-1:v4",
    }))
  })

  it("quien declaró y también cierra recibe un solo aviso, el de cierre", async () => {
    owners.mockResolvedValue(["declara"])
    await notifyPpaAuthorized(ppa, "actor")
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith(["declara"], expect.objectContaining({ title: "PPA autorizado: falta cerrarlo" }))
  })

  it("si quien declaró es quien autorizó, no se le avisa", async () => {
    owners.mockResolvedValue([])
    await notifyPpaAuthorized(ppa, "declara")
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith([], expect.anything())
  })
})
