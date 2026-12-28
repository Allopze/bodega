// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { gesture, pageArrives, router, SlowRouter } from "@/lib/testing/slow-router"
import type { ControlImportPreview } from "@/lib/combustibles/control/imports/service"

vi.mock("next/navigation", async () => (await import("@/lib/testing/slow-router")).slowNavigation)
vi.mock("./actions", () => ({
  downloadImportTemplateAction: vi.fn(),
  previewControlImportAction: vi.fn(async () => ({
    ok: true,
    data: {
      kind: "telemetry", fileHash: "h", totalRows: 1, validRows: 1, toInsert: 1, toUpdate: 0, rejected: [], sampleHeaders: [], sample: [],
      periodFrom: null, periodTo: null, distinctVehicles: 1, totalLiters: 0, targetLabel: "visionlink", alreadyImported: null,
    } satisfies ControlImportPreview,
  })),
  confirmControlImportAction: vi.fn(async () => {
    router.replace("/lista")
    return { ok: true, data: { batchId: "b", inserted: 1, updated: 0, rejected: [], rejectedCount: 0 } }
  }),
}))

import { ImportWizard } from "./import-wizard"

const press = (name: string | RegExp) => gesture(() => fireEvent.click(screen.getAllByRole("button", { name })[0]!))

/** `pending` dura hasta que llega la página que la acción revalidó: «Cerrar» no respondía en esa espera (combustibles-control.spec.ts, 2026-12-28). */
it("«Cerrar» responde apenas termina la importación, aunque la página de fondo todavía se esté actualizando", async () => {
  const onOpenChange = vi.fn()
  render(<SlowRouter><ImportWizard kind="telemetry" media={[]} open onOpenChange={onOpenChange} /></SlowRouter>)
  const file = new File(["x"], "telemetria.xlsx")
  await gesture(() => fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file] } }))
  await press("Revisar archivo")
  await press(/Confirmar importación/)
  expect(screen.getByRole("dialog", { name: "Importación terminada" })).toBeInTheDocument()
  await press("Cerrar")
  expect(onOpenChange).toHaveBeenCalledWith(false)
  await pageArrives()
})
