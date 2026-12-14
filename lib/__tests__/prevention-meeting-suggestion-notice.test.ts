import { beforeEach, describe, expect, it, vi } from "vitest"

const createNotifications = vi.fn(async () => undefined)
vi.mock("@/db", () => ({ db: {} }))
vi.mock("@/lib/services/notifications", () => ({
  createNotifications,
  notifyAfterCommit: (thunk: () => unknown) => void thunk(),
}))
const resolveWorksiteOwners = vi.fn(async () => ["u-cphs"])
vi.mock("@/lib/services/notification-owners", () => ({ resolveWorksiteOwners }))

const { notifyMeetingSuggestion } = await import("@/lib/services/prevention-cphs-deliveries")
const input = { worksiteId: "w1", reason: "accidente_grave" as const }

describe("PV-9a notifyMeetingSuggestion", () => {
  beforeEach(() => vi.clearAllMocks())

  it("avisa a quien convoca el comité cuando la sugerencia se creó", async () => {
    notifyMeetingSuggestion({ suggestionId: "s1", committeeId: "c1", created: true }, input, "actor")
    await vi.waitFor(() => expect(createNotifications).toHaveBeenCalledTimes(1))
    expect(resolveWorksiteOwners).toHaveBeenCalledWith("cphs_manage", "w1", { exclude: ["actor"] })
    expect(createNotifications).toHaveBeenCalledWith(["u-cphs"], expect.objectContaining({
      entityHref: "/prevencion/cphs/c1", dedupeKey: "committee-meeting-suggestion:s1",
    }))
  })

  it("no avisa si la sugerencia ya existía o no hay comité", async () => {
    notifyMeetingSuggestion({ suggestionId: "s1", committeeId: "c1", created: false }, input)
    notifyMeetingSuggestion(null, input)
    await new Promise((r) => setTimeout(r, 10))
    expect(createNotifications).not.toHaveBeenCalled()
  })
})
