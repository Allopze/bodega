// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { Re20WorkspaceApi } from "../use-re20-workspace"

vi.mock("../quality-reviewers-action", () => ({ listRe20QualityReviewersAction: vi.fn(async () => ({ ok: false })) }))
vi.mock("./calidad/review-form", () => ({ QualityReviewForm: () => null }))
vi.mock("./calidad/review-history", () => ({ QualityReviewHistory: () => null }))

import { calidadStage } from "./calidad"

type Person = { id: string; name: string; canReviewQuality?: boolean }

/** El expediente de la jefa (F31): integra el equipo investigador y no tiene el permiso de revisar. */
function fakeWs(people: Person[], extra: Record<string, unknown> = {}) {
  return {
    incident: { id: "inc-1", status: "under_investigation" },
    currentUser: { id: "jefa", name: "Jefa de Prevención" },
    data: { team: [{ userId: "jefa", role: "Líder" }] },
    people,
    permissions: { canReview: false },
    qualityReviews: [],
    extras: {},
    remoteUpdatedByName: null,
    version: 3,
    task: () => ({ status: "completed" }),
    ...extra,
  } as unknown as Re20WorkspaceApi
}

const Component = calidadStage.Component

describe("etapa Calidad: quien no puede revisar sabe quién lo hace (F31, AR-7)", () => {
  it("le dice a la jefa que la revisa Jefatura, con los nombres, sin mandarla a pedírselo a sí misma", () => {
    const ws = fakeWs([
      { id: "jefa", name: "Jefa de Prevención", canReviewQuality: false },
      { id: "j1", name: "Ana Jefatura", canReviewQuality: true },
      { id: "j2", name: "Luis Jefatura", canReviewQuality: true },
    ])
    render(<Component ws={ws} stage={{} as never} />)
    expect(screen.getByText("La revisa Jefatura: Ana Jefatura, Luis Jefatura.")).toBeInTheDocument()
    expect(screen.queryByText(/Pídele la revisión a la Jefa/)).not.toBeInTheDocument()
  })

  it("sin nadie que pueda revisar, lo pide a Jefatura y no a la jefa del departamento", () => {
    render(<Component ws={fakeWs([{ id: "jefa", name: "Jefa de Prevención", canReviewQuality: false }])} stage={{} as never} />)
    expect(screen.getByText(/Pídele la revisión a Jefatura o a otra persona con permiso de revisión de calidad/)).toBeInTheDocument()
    expect(screen.queryByText(/Jefa del Dpto/)).not.toBeInTheDocument()
  })

  it("no cuenta como revisor a quien integra el equipo ni a quien guardó último", () => {
    const ws = fakeWs([
      { id: "jefa", name: "Jefa de Prevención", canReviewQuality: false },
      { id: "eq", name: "Integrante del equipo", canReviewQuality: true },
      { id: "ed", name: "Quien editó", canReviewQuality: true },
      { id: "j1", name: "Ana Jefatura", canReviewQuality: true },
    ], { data: { team: [{ userId: "jefa" }, { userId: "eq" }] }, remoteUpdatedByName: "Quien editó" })
    render(<Component ws={ws} stage={{} as never} />)
    expect(screen.getByText("La revisa Jefatura: Ana Jefatura.")).toBeInTheDocument()
  })
})
