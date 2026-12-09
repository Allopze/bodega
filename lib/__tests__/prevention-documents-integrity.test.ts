import { beforeEach, describe, expect, it, vi } from "vitest"

const rows = vi.hoisted(() => [] as Array<Array<Record<string, unknown>>>)
let selectIndex = 0

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => {
      const current = rows[selectIndex] ?? []
      selectIndex += 1
      return {
        from: vi.fn(() => ({
          where: vi.fn(() => ({ limit: vi.fn(async () => current) })),
        })),
      }
    }),
  },
}))

import { getDocumentIntegrityFindings } from "@/lib/services/prevention-documents/integrity"

describe("document integrity inventory", () => {
  beforeEach(() => {
    rows.length = 0
    selectIndex = 0
  })

  it("lists inconsistent evidence without mutating historical state", async () => {
    rows.push(
      [
        {
          id: "sdoc-1", title: "Procedimiento crítico", status: "borrador",
          currentVersionId: "sdv-1", confidentiality: "publico_interno",
          worksiteId: "ws-1", requiresAcknowledgment: true,
        },
        {
          id: "sdoc-2", title: "Matriz legal", status: "vigente",
          currentVersionId: "sdv-missing", confidentiality: "publico_interno",
          worksiteId: "ws-1", requiresAcknowledgment: false,
        },
      ],
      [
        {
          id: "sdv-0", documentId: "sdoc-1", version: 0, status: "reemplazado",
          supersedesId: null, approvedBy: "approver", approvedAt: "2026-01-01T00:00:00Z",
        },
        {
          id: "sdv-1", documentId: "sdoc-1", version: 1, status: "vigente",
          supersedesId: null, approvedBy: null, approvedAt: null,
        },
        {
          id: "sdv-2", documentId: "sdoc-1", version: 2, status: "vigente",
          supersedesId: null, approvedBy: "approver", approvedAt: "2026-02-01T00:00:00Z",
        },
      ],
      [],
    )

    const findings = await getDocumentIntegrityFindings(
      { mode: "some", ids: ["ws-1"] },
      ["prevention:docs:publish"],
    )

    expect(findings.map((finding) => finding.code)).toEqual(expect.arrayContaining([
      "DRAFT_WITH_PUBLISHED_VERSION",
      "PUBLISHED_WITHOUT_APPROVER",
      "MULTIPLE_PUBLISHED_VERSIONS",
      "REPLACED_WITHOUT_SUCCESSOR",
      "ACK_WITHOUT_DISTRIBUTION",
      "CURRENT_VERSION_MISSING",
    ]))
    expect(findings.every((finding) => finding.evidenceUsable === false)).toBe(true)
  })

  it("una versión creada antes de exigir acuse queda en «alto»; la nueva sigue crítica", async () => {
    const doc = (id: string) => ({
      id, title: id, status: "vigente", currentVersionId: `v-${id}`, confidentiality: "publico_interno",
      worksiteId: "ws-1", requiresAcknowledgment: true,
    })
    const version = (id: string, createdAt: string) => ({
      id: `v-${id}`, documentId: id, version: 1, status: "vigente", supersedesId: null,
      approvedBy: "a", approvedAt: createdAt, approvalMode: "required", createdAt,
    })
    rows.push(
      [doc("old"), doc("new")],
      [version("old", "2026-06-01T00:00:00Z"), version("new", "2026-12-20T00:00:00Z")],
      [],
      [],
    )
    const findings = await getDocumentIntegrityFindings({ mode: "all", ids: [] }, ["prevention:docs:view"])
    const ack = findings.filter((finding) => finding.code === "ACK_WITHOUT_DISTRIBUTION")
    expect(ack.find((finding) => finding.documentId === "old")?.severity).toBe("alto")
    expect(ack.find((finding) => finding.documentId === "new")?.severity).toBe("critico")
  })
})
