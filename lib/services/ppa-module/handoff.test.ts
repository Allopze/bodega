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

  it("reinicio autorizado: avisa a quien declaró y a quien cierra, no a quien autorizó", async () => {
    await notifyPpaAuthorized(ppa, "actor")
    expect(notify).toHaveBeenCalledWith(["declara", "cierra"], expect.objectContaining({
      type: "ppa_authorized", dedupeKey: "ppa-authorized:ppa-1:v4",
    }))
  })
})
