// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/app/(app)/prevencion/informacion-riesgos/actions", () => ({ recordRiskInformationAction: vi.fn() }))
vi.mock("@/components/prevention/signature-capture", () => ({
  SignatureCapture: ({ name, showPresenceNotice }: { name: string; showPresenceNotice?: boolean }) => (
    <div data-testid={`captura-${name}`} data-aviso={String(showPresenceNotice ?? true)} />
  ),
}))
// El diálogo se muestra abierto para poder inspeccionar el formulario.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogClose: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import { RiskInformationForm } from "./risk-information-form"
import type { RiskInfoContent } from "@/lib/prevention/risk-information"
import { SIGNATURE_PRESENCE_NOTICE } from "@/lib/prevention/signatures"

const content: RiskInfoContent = {
  version: 1,
  lugar: { worksiteName: "Faena A", address: null, positionName: "Operador" },
  riesgos: { linked: true, matrixVersion: 1, riskPositionName: "Operador", items: [], emergencyPlan: null },
  pts: [],
  sustancias: { delivered: false, notes: "", items: [] },
  checks: { lugar: false, riesgos: false, pts: false, sustancias: false },
}
const props = { workerId: "w-1", workerName: "Juana Pérez", content, informerName: "Prev", informerRole: "Prevencionista", workStartKnown: true, triggerLabel: "Registrar" }

afterEach(cleanup)

describe("RiskInformationForm: firma de la persona", () => {
  it("si ya firmó en el acta, no se le pide firmar de nuevo y se dice cuándo firmó", () => {
    render(<RiskInformationForm {...props} pendingRecordId="rir-1" actaSignedOn="2026-12-09T15:00:00.000Z" />)
    expect(screen.queryByTestId("captura-firmaTrabajador")).toBeNull()
    expect(screen.getByText(/Ya firmó en el acta de trabajador nuevo/)).toBeTruthy()
    expect(screen.getByTestId("captura-firmaInformante")).toBeTruthy()
  })

  it("sin firma en el acta (o «No pudo firmar») se sigue pidiendo", () => {
    render(<RiskInformationForm {...props} pendingRecordId="rir-1" actaSignedOn={null} />)
    expect(screen.getByTestId("captura-firmaTrabajador")).toBeTruthy()
  })

  it("el aviso de constancia de presencia sale una sola vez, no bajo cada firma", () => {
    render(<RiskInformationForm {...props} pendingRecordId="rir-1" actaSignedOn={null} />)
    expect(screen.getAllByText(SIGNATURE_PRESENCE_NOTICE)).toHaveLength(1)
    expect(screen.getByTestId("captura-firmaTrabajador").dataset.aviso).toBe("false")
    expect(screen.getByTestId("captura-firmaInformante").dataset.aviso).toBe("false")
  })
})
