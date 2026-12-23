import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

vi.mock("server-only", () => ({}))

const describePdtpFactImputation = vi.hoisted(() => vi.fn())
const assertPermissionModuleEnabled = vi.hoisted(() => vi.fn())
vi.mock("@/lib/services/pdtp/instrument-links", () => ({
  describePdtpFactImputation,
  pdtpLinkActorFromSession: (session: Session) => ({
    userId: session.user.id,
    access: { scope: ["ws-1"], permissions: session.user.permissions },
  }),
}))
vi.mock("@/lib/services/module-toggles", () => ({ assertPermissionModuleEnabled }))

import { loadRunImputation } from "./run-imputation-data"

function sesion(permissions: string[]): Session {
  return { user: { id: "u-1", permissions }, expires: "2099-01-01" } as unknown as Session
}

const ACTIVIDAD = { activityId: "a-24", programId: "p-1", programYear: 2026, n: 24, title: "Inspeccionar equipos", href: null }
const BASE = { templateId: "tpl-1", worksiteId: "ws-1", executedAt: null, reviewedAt: null }

beforeEach(() => {
  describePdtpFactImputation.mockReset()
  describePdtpFactImputation.mockResolvedValue([ACTIVIDAD])
  assertPermissionModuleEnabled.mockReset()
  assertPermissionModuleEnabled.mockResolvedValue(undefined)
})

describe("loadRunImputation: «Se imputará a» calculado por la página", () => {
  it("en captura consulta sólo la ejecución, con la plantilla, la faena y la fecha de hoy (sin fecha)", async () => {
    const result = await loadRunImputation(sesion(["prevention:inspections:execute"]), { ...BASE, status: "in_progress" })
    expect(result).toEqual({ execute: [ACTIVIDAD], review: null })
    expect(describePdtpFactImputation).toHaveBeenCalledTimes(1)
    expect(describePdtpFactImputation).toHaveBeenCalledWith(
      { instrument: { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "execute" }, worksiteId: "ws-1" },
      { scope: ["ws-1"], permissions: ["prevention:inspections:execute"] },
    )
  })

  it("ejecutada: la ejecución con su fecha civil chilena y la revisión con la de hoy", async () => {
    await loadRunImputation(sesion(["prevention:pdtp:view"]), {
      ...BASE, status: "completed", executedAt: "2026-10-20T02:30:00.000Z",
    })
    // 23:30 del 19 en Chile: el hecho es del 19, no del 20 que dice UTC.
    expect(describePdtpFactImputation).toHaveBeenCalledWith(
      expect.objectContaining({ instrument: expect.objectContaining({ eventType: "execute" }), date: "2026-10-19" }),
      expect.anything(),
    )
    expect(describePdtpFactImputation).toHaveBeenCalledWith(
      { instrument: { sourceType: "inspeccion", sourceId: "tpl-1", eventType: "review" }, worksiteId: "ws-1" },
      expect.anything(),
    )
  })

  it("revisada: los dos hechos con su propia fecha", async () => {
    await loadRunImputation(sesion(["prevention:pdtp:view"]), {
      ...BASE, status: "reviewed", executedAt: "2026-10-19T15:00:00.000Z", reviewedAt: "2026-10-21T15:00:00.000Z",
    })
    expect(describePdtpFactImputation).toHaveBeenCalledWith(
      expect.objectContaining({ instrument: expect.objectContaining({ eventType: "review" }), date: "2026-10-21" }),
      expect.anything(),
    )
  })

  it("cancelada no consulta nada", async () => {
    await expect(loadRunImputation(sesion(["prevention:pdtp:view"]), { ...BASE, status: "cancelled" })).resolves.toBeNull()
    expect(describePdtpFactImputation).not.toHaveBeenCalled()
  })

  it("sin ver el programa ni ejecutar inspecciones, no consulta ni afirma nada", async () => {
    const result = await loadRunImputation(sesion(["prevention:inspections:view"]), { ...BASE, status: "in_progress" })
    expect(result).toEqual({ execute: null, review: null })
    expect(describePdtpFactImputation).not.toHaveBeenCalled()
  })

  it("con el módulo apagado o una consulta que falla, ese hecho queda sin decir (null), sin romper la ficha", async () => {
    assertPermissionModuleEnabled.mockRejectedValueOnce(new Error("módulo apagado"))
    await expect(loadRunImputation(sesion(["prevention:pdtp:view"]), { ...BASE, status: "in_progress" }))
      .resolves.toEqual({ execute: null, review: null })

    describePdtpFactImputation.mockRejectedValueOnce(new Error("sin base"))
    await expect(loadRunImputation(sesion(["prevention:pdtp:view"]), { ...BASE, status: "in_progress" }))
      .resolves.toEqual({ execute: null, review: null })
  })
})
