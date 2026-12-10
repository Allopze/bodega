/**
 * `getWorkerPreventiveFile` le pasa a la lectura de salud CÓMO se audita: una consulta
 * de pantalla por omisión, `export` cuando la ficha sale en el Excel de «Exportar
 * carpeta». Si el camino se perdiera aquí, la exportación volvería a quedar anotada
 * como una lectura de restricciones.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getWorkerHealthHabilitation: vi.fn(),
  canHealth: true,
}))

vi.mock("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: async () => [{ id: "wk-1", firstName: "Ana", lastName: "Sol", rut: null, position: null, worksiteId: "ws-1", worksiteName: "Faena Uno" }],
          }),
        }),
      }),
    }),
  },
}))
vi.mock("@/lib/auth/can", () => ({
  // Sólo el permiso de salud: los demás bloques de la ficha ni se consultan.
  can: (_session: unknown, permission: string) => mocks.canHealth && permission === "prevention:health:view_restrictions",
}))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all", ids: [] }) }))
vi.mock("@/lib/services/prevention-health", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/prevention-health")>()),
  getWorkerHealthHabilitation: mocks.getWorkerHealthHabilitation,
}))
vi.mock("@/lib/services/driver-licenses", () => ({ getDriverRosterRow: vi.fn() }))
vi.mock("@/lib/services/prevention-epp", () => ({ listEppCoverageGaps: vi.fn() }))
vi.mock("@/lib/services/prevention-courses", () => ({ getWorkerTrainingStatus: vi.fn() }))
vi.mock("@/lib/services/prevention-signatures", () => ({ listSignaturesBySubject: vi.fn() }))
vi.mock("@/lib/services/prevention-risk-information", () => ({ listRiskInformationForWorker: vi.fn() }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { getWorkerPreventiveFile } from "@/lib/services/prevention-worker-folder"

const session = {
  expires: "2099-01-01",
  user: { id: "u-folder", email: "prevencion@example.test", permissions: ["prevention:health:view_restrictions"] },
} as never

const HEALTH = { records: [], surveillance: [] }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.canHealth = true
  mocks.getWorkerHealthHabilitation.mockResolvedValue(HEALTH)
})

describe("getWorkerPreventiveFile: acción de auditoría de la lectura de salud", () => {
  it("por omisión es una consulta de pantalla: no fija ninguna acción", async () => {
    const file = await getWorkerPreventiveFile(session, "wk-1")

    expect(file?.health).toEqual(HEALTH)
    expect(mocks.getWorkerHealthHabilitation).toHaveBeenCalledTimes(1)
    const [workerId, access, options] = mocks.getWorkerHealthHabilitation.mock.calls[0] as [string, { ctx: { userId: string } }, { auditAction?: string }]
    expect(workerId).toBe("wk-1")
    expect(access.ctx.userId).toBe("u-folder")
    expect(options.auditAction).toBeUndefined()
  })

  it("al exportar pasa «export», para que la auditoría sensible no la anote como lectura", async () => {
    await getWorkerPreventiveFile(session, "wk-1", { healthAuditAction: "export" })

    const [, , options] = mocks.getWorkerHealthHabilitation.mock.calls[0] as [string, unknown, { auditAction?: string }]
    expect(options.auditAction).toBe("export")
  })

  it("sin el permiso de salud no lee ni audita nada", async () => {
    mocks.canHealth = false

    const file = await getWorkerPreventiveFile(session, "wk-1", { healthAuditAction: "export" })

    expect(file?.health).toBeNull()
    expect(mocks.getWorkerHealthHabilitation).not.toHaveBeenCalled()
  })
})
