// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { RIOHS_SECTIONS } from "@/lib/prevention/riohs"
import { RiohsChecklist } from "./riohs-checklist"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("../actions/riohs", () => ({ setRiohsSectionsAction: vi.fn() }))
vi.mock("../actions/distribution", () => ({ assignSstDocumentToWorkforceAction: vi.fn() }))

afterEach(() => cleanup())

describe("RiohsChecklist", () => {
  it("el campo de página o capítulo tiene nombre accesible (Field)", () => {
    render(<RiohsChecklist documentId="d" currentVersionId={null} sections={[RIOHS_SECTIONS[0]!.id]} canManage canDistribute={false} />)
    expect(screen.getByLabelText("Página o capítulo del archivo")).toBeTruthy()
  })
})
