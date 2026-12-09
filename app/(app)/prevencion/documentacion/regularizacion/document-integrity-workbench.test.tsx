// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { DocumentIntegrityFinding } from "@/lib/services/prevention-documents-library"
import { DocumentIntegrityWorkbench } from "./document-integrity-workbench"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

vi.mock("../actions", () => ({
  regularizeSstDocumentIntegrityAction: vi.fn(),
  removeSstDocumentLinkAction: vi.fn(),
}))

afterEach(() => { cleanup(); vi.clearAllMocks() })

const FINDING: DocumentIntegrityFinding = {
  code: "ACK_WITHOUT_DISTRIBUTION",
  severity: "critico",
  documentId: "doc-1",
  documentTitle: "Procedimiento de trabajo en altura",
  versionId: "ver-1",
  linkId: null,
  detail: "El documento exige acuse, pero la versión vigente no tiene destinatarios nominados.",
  recommendedAction: "Definir y asignar el universo obligatorio antes de usar los acuses como evidencia.",
  evidenceUsable: false,
}

describe("DocumentIntegrityWorkbench", () => {
  it("muestra una etiqueta legible del hallazgo y no su código interno", () => {
    render(<DocumentIntegrityWorkbench findings={[FINDING]} />)

    expect(within(screen.getByRole("table")).getByText("Acuse sin destinatarios nominados")).toBeInTheDocument()
    expect(screen.queryByText("ACK_WITHOUT_DISTRIBUTION")).not.toBeInTheDocument()
  })

  it("en móvil cada hallazgo es una tarjeta con la acción requerida y el botón visibles (GOB-18)", () => {
    render(<DocumentIntegrityWorkbench findings={[FINDING]} />)

    const card = screen.getAllByRole("article")[0]!
    expect(within(card).getByText(FINDING.recommendedAction)).toBeInTheDocument()
    expect(within(card).getByRole("link", { name: "Abrir expediente" })).toBeInTheDocument()
  })
})
