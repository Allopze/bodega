// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

const queue = vi.hoisted(() => ({ online: false, pendingCount: 0 }))
vi.mock("@/lib/pwa/hooks", () => ({
  usePpaOfflineQueue: () => ({ online: queue.online, pendingCount: queue.pendingCount, syncing: false, triggerSync: vi.fn() }),
}))

import { OfflineBanner } from "./offline-banner"

afterEach(() => { cleanup(); queue.online = false; queue.pendingCount = 0 })

describe("OfflineBanner", () => {
  it("sin señal promete guardar y enviar el PPA", () => {
    render(<OfflineBanner />)
    expect(screen.getByRole("status")).toHaveTextContent("Sin conexión: tu PPA se guardará y enviará automáticamente.")
  })

  it("F99: sin señal y sin cómo guardar, no promete nada", () => {
    render(<OfflineBanner canSaveOffline={false} />)
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("con señal, los PPA pendientes se avisan aunque no pueda guardar uno nuevo", () => {
    queue.online = true
    queue.pendingCount = 2
    render(<OfflineBanner canSaveOffline={false} />)
    expect(screen.getByRole("status")).toHaveTextContent("2 PPAs pendientes de envío")
  })
})
