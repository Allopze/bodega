/**
 * El diálogo «Reportar trabajo» marca el archivo como obligatorio con la misma
 * regla del servidor, y la fila ajena dice quién la reporta.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const queries = vi.hoisted(() => ({ results: [] as unknown[][] }))

vi.mock("@/db", () => {
  const chain = () => {
    const query = {
      from: () => query,
      innerJoin: () => query,
      where: async () => queries.results.shift() ?? [],
    }
    return query
  }
  return { db: { select: chain } }
})

import { pdtpObligationRequiresFile } from "@/lib/services/pdtp/obligation-evidence-policy"
import { readPdtpReportContext } from "./report-context"

const row = (id: string, activityId: string, origin = "manual") => ({ obligation: { id, activityId, worksiteId: "ws-1", origin } })

beforeEach(() => { queries.results = [] })

describe("pdtpObligationRequiresFile", () => {
  it("exige archivo salvo que baste la declaración o venga de otro módulo", () => {
    expect(pdtpObligationRequiresFile("manual", "file_required")).toBe(true)
    expect(pdtpObligationRequiresFile("manual", "declaration_allowed")).toBe(false)
    expect(pdtpObligationRequiresFile("integration", "file_required")).toBe(false)
  })
})

describe("readPdtpReportContext", () => {
  it("marca los casos con archivo obligatorio y nombra al asignado antes que al cargo", async () => {
    queries.results = [
      [
        { id: "a-1", manualEvidencePolicy: "file_required", responsibleDisplay: "Jefe de faena" },
        { id: "a-2", manualEvidencePolicy: "declaration_allowed", responsibleDisplay: "Prevencionista" },
      ],
      [{ activityId: "a-1", worksiteId: "ws-1", name: "Ana Pérez" }],
    ]
    const rows = [row("o-1", "a-1"), row("o-2", "a-2")]
    await expect(readPdtpReportContext(rows, rows)).resolves.toEqual({
      fileRequiredObligationIds: ["o-1"],
      reporterByObligationId: { "o-1": "Ana Pérez", "o-2": "Prevencionista" },
    })
  })
})
